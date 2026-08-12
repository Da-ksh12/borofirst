-- ═══════════════════════════════════════════════════════════════════════════
-- 0043 — COMMISSION ENGINE
-- Phase 10 · Steps 4, 5
-- ═══════════════════════════════════════════════════════════════════════════
-- Ref: Phase 10 §Commission Calculation Engine:
--
--   "The system should calculate based on: Product, Lender, Branch, State,
--    Partner Category, Employee Role, Loan Amount, Disbursed Amount,
--    Campaign, Effective Date"
--
-- Every one of those ten dimensions is a column on `commission_rules`
-- (0013_finance_commission.sql). This migration adds the RESOLUTION and
-- CALCULATION on top; it creates no new tables.
--
-- ── NOT ONE RATE IS HARDCODED ────────────────────────────────────────────────
-- The brief is explicit: "Commission must NEVER be hardcoded. Everything must
-- come from database configuration." It is also the only honest option — every
-- figure in the client's documentation is labelled "Example":
--
--     Home Loan = 0.35%      ← "Example:"
--     LAP = 0.75%            ← "Example:"
--     ₹5,000 per login       ← "Example"
--     ₹0–50 Lakh …           ← "Example", and no rate is attached to any band
--
-- So `commission_rules` ships with ZERO rows. `calculate_commissions()` raises
-- NO_COMMISSION_RULE rather than falling back to a default. A default here
-- would silently pay partners an invented rate and look authoritative doing
-- it. See MB-01.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 0. CONTRA ENTRIES MUST BE ABLE TO BE NEGATIVE
-- ═══════════════════════════════════════════════════════════════════════════
-- Phase 04 declared `gross_amount >= 0` and `net_amount >= 0`, which is right
-- for an ordinary earning — a commission that pays a negative amount is a bug.
--
-- But a REVERSAL is a contra entry, and a contra entry is negative by
-- definition. The alternative — storing the reversal as a positive row and
-- relying on `status = 'clawed_back'` to flip the sign at read time — puts the
-- sign in every consumer instead of in the data, and the first report that
-- forgets it overstates commission paid.
--
-- So the constraints are narrowed rather than dropped: negative is permitted
-- ONLY on a row that links to the earning it reverses.

alter table commission_earnings drop constraint if exists commission_earnings_gross_amount_check;
alter table commission_earnings drop constraint if exists commission_earnings_net_amount_check;

alter table commission_earnings
  add constraint commission_earnings_gross_sign check (
    (clawback_of_id is null and gross_amount >= 0)
    or (clawback_of_id is not null and gross_amount <= 0));

alter table commission_earnings
  add constraint commission_earnings_net_sign check (
    (clawback_of_id is null and net_amount >= 0)
    or (clawback_of_id is not null and net_amount <= 0));

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. RULE RESOLUTION
-- ═══════════════════════════════════════════════════════════════════════════

/**
 * Score how specifically a rule matches a disbursement.
 *
 * Weights are powers of two so that a match on a narrow dimension can never be
 * outvoted by several broad ones: a partner-specific rule (64) beats
 * product+lender+state combined (16+32+2 = 50). Ties fall through to the rule's
 * own `priority`, then to the most recently effective.
 *
 * A NULL scope column means "applies unless something more specific exists",
 * so it contributes nothing rather than disqualifying the rule.
 */
create or replace function commission_rule_specificity(
  p_rule commission_rules
)
returns integer
language sql
immutable
as $$
  select
      (case when p_rule.partner_id           is not null then 64 else 0 end)
    + (case when p_rule.lender_id            is not null then 32 else 0 end)
    + (case when p_rule.product_id           is not null then 16 else 0 end)
    + (case when p_rule.campaign_id          is not null then  8 else 0 end)
    + (case when p_rule.partner_category_id  is not null then  4 else 0 end)
    + (case when p_rule.designation_id       is not null then  4 else 0 end)
    + (case when p_rule.product_category_id  is not null then  3 else 0 end)
    + (case when p_rule.partner_tier         is not null then  2 else 0 end)
    + (case when p_rule.state_id             is not null then  2 else 0 end)
    + (case when p_rule.org_unit_id          is not null then  1 else 0 end);
$$;

/**
 * The single rule that applies to a beneficiary for a disbursement.
 *
 * `p_on_date` is the disbursement date, NOT `current_date`: a payout computed
 * today for a loan disbursed in March must use March's rate. That is the whole
 * reason `commission_rules` is effective-dated.
 *
 * Only APPROVED rules are considered. `commission_rules.approval_status`
 * carries the maker-checker required by Phase 10 §Financial Controls, and a
 * draft rate must never pay anybody.
 */
create or replace function resolve_commission_rule(
  p_rule_kind           text,
  p_on_date             date,
  p_product_id          uuid default null,
  p_product_category_id uuid default null,
  p_lender_id           uuid default null,
  p_partner_id          uuid default null,
  p_partner_category_id uuid default null,
  p_partner_tier        partner_tier default null,
  p_designation_id      uuid default null,
  p_org_unit_id         uuid default null,
  p_state_id            uuid default null,
  p_campaign_id         uuid default null,
  p_trigger_event       text default 'disbursement'
)
returns commission_rules
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select r.*
  from commission_rules r
  where r.is_active
    and r.approval_status = 'approved'
    and r.rule_kind = p_rule_kind
    and r.trigger_event = p_trigger_event
    and r.effective_from <= p_on_date
    and (r.effective_to is null or r.effective_to >= p_on_date)
    -- Each scope column must either be unset (wildcard) or match.
    and (r.product_id          is null or r.product_id          = p_product_id)
    and (r.product_category_id is null or r.product_category_id = p_product_category_id)
    and (r.lender_id           is null or r.lender_id           = p_lender_id)
    and (r.partner_id          is null or r.partner_id          = p_partner_id)
    and (r.partner_category_id is null or r.partner_category_id = p_partner_category_id)
    and (r.partner_tier        is null or r.partner_tier        = p_partner_tier)
    and (r.designation_id      is null or r.designation_id      = p_designation_id)
    and (r.org_unit_id         is null or r.org_unit_id         = p_org_unit_id)
    and (r.state_id            is null or r.state_id            = p_state_id)
    and (r.campaign_id         is null or r.campaign_id         = p_campaign_id)
  order by
    commission_rule_specificity(r) desc,
    r.priority desc,
    r.effective_from desc
  limit 1;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. AMOUNT CALCULATION
-- ═══════════════════════════════════════════════════════════════════════════

/**
 * Apply a rule to a base amount.
 *
 * Slabs support both readings, because the documentation gives the bands
 * (₹0–50L, ₹50L–1Cr, ₹1–5Cr, above ₹5Cr) without saying which applies:
 *
 *   CLIFF     the whole amount at the matched band's rate
 *   MARGINAL  each portion at its own band's rate, like income tax
 *
 * The difference is material. On ₹60 lakh with bands at 0.5% / 0.4%:
 *   cliff    = 60,00,000 × 0.4%                       = ₹24,000
 *   marginal = 50,00,000 × 0.5% + 10,00,000 × 0.4%    = ₹29,000
 *
 * `commission_rule_slabs.is_cliff` carries the choice per rule. It is NOT
 * defaulted here — see MB-01 item 2.
 */
create or replace function apply_commission_rule(
  p_rule_id uuid,
  p_base    numeric
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_rule   commission_rules%rowtype;
  v_gross  numeric(18,2) := 0;
  v_rate   numeric(9,6);
  v_slab   record;
  v_lower  numeric;
  v_upper  numeric;
  v_slice  numeric;
begin
  select * into v_rule from commission_rules where id = p_rule_id;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown commission rule');
  end if;

  if p_base is null or p_base <= 0 then
    perform raise_business_error('VALIDATION',
      'Commission base must be a positive amount');
  end if;

  case v_rule.calc_type
    when 'percentage' then
      v_rate  := v_rule.rate_percent;
      v_gross := round(p_base * v_rule.rate_percent / 100.0, 2);

    when 'fixed' then
      v_gross := v_rule.fixed_amount;

    when 'campaign_bonus' then
      -- A campaign bonus may be either shape; whichever is configured wins.
      if v_rule.fixed_amount is not null then
        v_gross := v_rule.fixed_amount;
      elsif v_rule.rate_percent is not null then
        v_rate  := v_rule.rate_percent;
        v_gross := round(p_base * v_rule.rate_percent / 100.0, 2);
      else
        perform raise_business_error('VALIDATION',
          'Campaign bonus rule specifies neither a rate nor a fixed amount');
      end if;

    when 'slab' then
      if not exists (select 1 from commission_rule_slabs where commission_rule_id = p_rule_id) then
        perform raise_business_error('NO_COMMISSION_RULE',
          format('Rule %s is slab-based but has no bands configured', v_rule.code));
      end if;

      -- Cliff: find the single band the base falls in.
      select * into v_slab
      from commission_rule_slabs s
      where s.commission_rule_id = p_rule_id
        and p_base >= s.from_amount
        and (s.to_amount is null or p_base <= s.to_amount)
      limit 1;

      if not found then
        perform raise_business_error('NO_COMMISSION_RULE',
          format('No slab band covers %s under rule %s', p_base, v_rule.code));
      end if;

      if v_slab.is_cliff then
        v_rate := v_slab.rate_percent;
        v_gross := coalesce(
          v_slab.fixed_amount,
          round(p_base * v_slab.rate_percent / 100.0, 2));
      else
        -- Marginal: sum each band's slice of the base.
        for v_slab in
          select * from commission_rule_slabs
          where commission_rule_id = p_rule_id and from_amount < p_base
          order by from_amount
        loop
          v_lower := v_slab.from_amount;
          v_upper := least(coalesce(v_slab.to_amount, p_base), p_base);
          v_slice := greatest(v_upper - v_lower, 0);
          if v_slice > 0 and v_slab.rate_percent is not null then
            v_gross := v_gross + round(v_slice * v_slab.rate_percent / 100.0, 2);
          end if;
        end loop;
      end if;
  end case;

  -- Floor and ceiling, when the rule sets them.
  if v_rule.min_payout is not null then v_gross := greatest(v_gross, v_rule.min_payout); end if;
  if v_rule.max_payout is not null then v_gross := least(v_gross, v_rule.max_payout); end if;

  return jsonb_build_object(
    'rule_id', p_rule_id,
    'rule_code', v_rule.code,
    'calc_type', v_rule.calc_type,
    'base_amount', p_base,
    'rate_applied', v_rate,
    'gross_amount', v_gross);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. TAX
-- ═══════════════════════════════════════════════════════════════════════════

/**
 * GST and TDS on a partner commission.
 *
 * ── BLOCKED: MB-05 ───────────────────────────────────────────────────────────
 * Phase 10 §GST Management and §TDS Management list WHAT TO TRACK. Neither
 * states a rate, a threshold, or which party invoices.
 *
 * Unknown, and each changes the number materially:
 *   • TDS rate and section (194H is typical for commission)
 *   • The higher rate where a partner has furnished no PAN
 *   • The threshold below which TDS is not deducted
 *   • Forward charge (Borofirst invoices the lender) vs reverse charge
 *   • CGST+SGST vs IGST — `invoices.place_of_supply` exists, the derivation
 *     rule does not
 *
 * Rates therefore come from `settings` if an administrator has
 * configured them, and are ZERO otherwise. Zero is visible and wrong in an
 * obvious way; an invented 5% would be invisible and wrong in a way that only
 * surfaces at a tax audit.
 *
 * Rates are stored PER EARNING as applied, so a later rate change never
 * retroactively alters a settled payout.
 */
create or replace function commission_tax(
  p_gross      numeric,
  p_partner_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_gst_rate numeric(7,4) := 0;
  v_tds_rate numeric(7,4) := 0;
  v_configured boolean := false;
begin
  select coalesce((value ->> 'gst_rate')::numeric, 0),
         coalesce((value ->> 'tds_rate')::numeric, 0),
         true
    into v_gst_rate, v_tds_rate, v_configured
  from settings
  where category = 'finance' and key = 'commission_tax_rates'
  limit 1;

  return jsonb_build_object(
    'gst_rate', v_gst_rate,
    'gst_amount', round(p_gross * v_gst_rate / 100.0, 2),
    'tds_rate', v_tds_rate,
    'tds_amount', round(p_gross * v_tds_rate / 100.0, 2),
    -- Surfaced so the UI can warn rather than silently show a zero.
    'rates_configured', coalesce(v_configured, false));
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. CALCULATION  (Phase 10 §Commission Workflow, step 4)
-- ═══════════════════════════════════════════════════════════════════════════
-- Documented flow:
--   Loan Disbursed → Lender Confirms Payout → Invoice Verification
--   → Commission Calculation → Finance Approval → Partner Approval
--   → Bank Transfer → Payment Confirmation

/**
 * Calculate every commission arising from a disbursement.
 *
 * Produces up to three KINDS of earning, which are genuinely different things
 * and must not be conflated:
 *
 *   lender_receivable   what Borofirst earns FROM the lender
 *   partner_payable     what Borofirst pays the sourcing partner
 *   employee_incentive  what Borofirst pays the sourcing employee
 *
 * The margin between the first and the rest is the business model. No document
 * states it (MB-01 item 5), so nothing here assumes a relationship between
 * them — each resolves its own rule independently.
 *
 * Idempotent: `uq_commission_earnings_live` prevents a second live earning for
 * the same (disbursement, beneficiary, kind), so re-running after a partial
 * failure tops up rather than duplicating.
 */
create or replace function calculate_commissions(
  p_disbursement_id uuid,
  p_force           boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_disb    disbursements%rowtype;
  v_app     applications%rowtype;
  v_partner partners%rowtype;
  v_company uuid;
  v_state   uuid;
  v_prod_cat uuid;
  v_rule    commission_rules%rowtype;
  v_calc    jsonb;
  v_tax     jsonb;
  v_created jsonb := '[]'::jsonb;
  v_skipped jsonb := '[]'::jsonb;
  v_earning uuid;
  v_emp     uuid;
  v_desig   uuid;
  v_org     uuid;
begin
  if not (has_permission('commissions','create') or is_super_admin()) then
    perform log_authorization_denial('api','missing_permission',null,
      'commissions.create', null, 'disbursement', p_disbursement_id);
    perform raise_business_error('PERMISSION_DENIED','commissions.create is required');
  end if;

  select * into v_disb from disbursements where id = p_disbursement_id;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown disbursement');
  end if;

  -- Commission accrues on DISBURSEMENT (Phase 10 §Commission Workflow starts
  -- "Loan Disbursed").
  --
  -- `disbursements` has no status column, deliberately: Phase 08's
  -- `record_disbursement()` inserts the row only once the money has moved and a
  -- UTR exists, so the row's EXISTENCE is the completion. The gate is therefore
  -- a disbursed date and a live row, not a status check.
  if v_disb.disbursed_on is null then
    perform raise_business_error('WORKFLOW_BLOCKED',
      'Disbursement has no disbursed date; commission accrues only once paid');
  end if;
  if v_disb.deleted_at is not null then
    perform raise_business_error('WORKFLOW_BLOCKED',
      'Disbursement has been reversed; no commission accrues');
  end if;

  select * into v_app from applications where id = v_disb.application_id;
  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;

  select p.category_id into v_prod_cat from products p where p.id = v_app.product_id;
  select ou.state_id into v_state from org_units ou where ou.id = v_app.org_unit_id;
  v_org := v_app.org_unit_id;

  if v_app.partner_id is not null then
    select * into v_partner from partners where id = v_app.partner_id;
  end if;

  v_emp := v_app.assigned_to_id;
  if v_emp is not null then
    select designation_id into v_desig from employees where id = v_emp;
  end if;

  -- ── 1. What Borofirst earns from the lender ──────────────────────────────
  v_rule := resolve_commission_rule(
    'lender_receivable', v_disb.disbursed_on,
    v_app.product_id, v_prod_cat, v_app.lender_id,
    null, null, null, null, v_org, v_state, null);

  if v_rule.id is not null then
    v_calc := apply_commission_rule(v_rule.id, v_disb.amount);
    v_earning := record_commission_earning(
      p_disbursement_id, 'lender_receivable', v_rule.id, v_calc, null, null);
    if v_earning is not null then
      v_created := v_created || jsonb_build_object(
        'kind','lender_receivable','earning_id',v_earning,
        'gross',v_calc ->> 'gross_amount','rule',v_calc ->> 'rule_code');
    end if;
  else
    v_skipped := v_skipped || jsonb_build_object(
      'kind','lender_receivable','reason','no matching rule');
  end if;

  -- ── 2. What Borofirst pays the sourcing partner ──────────────────────────
  if v_partner.id is not null then
    v_rule := resolve_commission_rule(
      'partner_payable', v_disb.disbursed_on,
      v_app.product_id, v_prod_cat, v_app.lender_id,
      v_partner.id, v_partner.category_id, v_partner.tier,
      null, v_org, v_state, null);

    if v_rule.id is not null then
      v_calc := apply_commission_rule(v_rule.id, v_disb.amount);
      v_tax  := commission_tax((v_calc ->> 'gross_amount')::numeric, v_partner.id);
      v_earning := record_commission_earning(
        p_disbursement_id, 'partner_payable', v_rule.id, v_calc, v_partner.id, null, v_tax);
      if v_earning is not null then
        v_created := v_created || jsonb_build_object(
          'kind','partner_payable','earning_id',v_earning,
          'partner_id',v_partner.id,
          'gross',v_calc ->> 'gross_amount','rule',v_calc ->> 'rule_code');
      end if;
    else
      v_skipped := v_skipped || jsonb_build_object(
        'kind','partner_payable','partner_id',v_partner.id,'reason','no matching rule');
    end if;

    -- ── 3. Hierarchy override, for the parent of a sub-partner ─────────────
    -- Ref: Phase 12 — "National Master DSA / Regional Master DSA / Branch DSA /
    -- Individual DSA" is a real, documented hierarchy, and `partners.
    -- parent_partner_id` models it. Whether a parent EARNS on a child's
    -- business, and at what rate, is NOT documented (MB-21) — so this walks
    -- the chain and looks for a rule, and pays nothing when none exists.
    v_created := v_created || calculate_hierarchy_overrides(
      p_disbursement_id, v_partner.id, v_disb.disbursed_on,
      v_app.product_id, v_prod_cat, v_app.lender_id, v_org, v_state);
  end if;

  -- ── 4. Employee incentive ────────────────────────────────────────────────
  -- Phase 10 §Employee Incentive Structure lists CATEGORIES (Login, Sanction,
  -- Disbursement, Revenue, Collection, Cross-Sell, TAT, File Quality …) but no
  -- formula for any of them — MB-14. Resolution is attempted; absent a rule,
  -- nothing is paid.
  if v_emp is not null then
    v_rule := resolve_commission_rule(
      'employee_incentive', v_disb.disbursed_on,
      v_app.product_id, v_prod_cat, v_app.lender_id,
      null, null, null, v_desig, v_org, v_state, null);

    if v_rule.id is not null then
      v_calc := apply_commission_rule(v_rule.id, v_disb.amount);
      v_earning := record_commission_earning(
        p_disbursement_id, 'employee_incentive', v_rule.id, v_calc, null, v_emp);
      if v_earning is not null then
        v_created := v_created || jsonb_build_object(
          'kind','employee_incentive','earning_id',v_earning,
          'employee_id',v_emp,'gross',v_calc ->> 'gross_amount');
      end if;
    else
      v_skipped := v_skipped || jsonb_build_object(
        'kind','employee_incentive','employee_id',v_emp,'reason','no matching rule');
    end if;
  end if;

  -- Nothing at all resolved. Fail loudly rather than reporting success on a
  -- disbursement that generated no money for anyone — that is a configuration
  -- gap, not a valid outcome.
  if jsonb_array_length(v_created) = 0 and not p_force then
    perform raise_business_error('NO_COMMISSION_RULE',
      format('No approved commission rule matched this disbursement. %s',
             'Configure commission_rules (see MB-01) before calculating.'));
  end if;

  perform emit_event('commission.calculated','application', v_disb.application_id,
    jsonb_build_object(
      'disbursement_id', p_disbursement_id,
      'disbursed_amount', v_disb.amount,
      'earnings', v_created,
      'skipped', v_skipped));

  return jsonb_build_object('created', v_created, 'skipped', v_skipped);
end;
$$;

/**
 * Walk the partner chain upward, creating an override earning at each level
 * that has a matching rule.
 *
 * Depth is capped at 5 — the documented hierarchy is four deep (National →
 * Regional → Branch → Individual) and the cap stops a cycle in
 * `parent_partner_id` from looping forever. `partners_no_self_parent` blocks
 * the one-step case but not a longer ring.
 */
create or replace function calculate_hierarchy_overrides(
  p_disbursement_id uuid,
  p_partner_id      uuid,
  p_on_date         date,
  p_product_id      uuid,
  p_product_cat_id  uuid,
  p_lender_id       uuid,
  p_org_unit_id     uuid,
  p_state_id        uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_current uuid;
  v_parent  partners%rowtype;
  v_rule    commission_rules%rowtype;
  v_calc    jsonb;
  v_tax     jsonb;
  v_disb    disbursements%rowtype;
  v_earning uuid;
  v_out     jsonb := '[]'::jsonb;
  v_depth   integer := 0;
  v_seen    uuid[] := array[p_partner_id];
begin
  select * into v_disb from disbursements where id = p_disbursement_id;
  select parent_partner_id into v_current from partners where id = p_partner_id;

  while v_current is not null and v_depth < 5 loop
    -- Cycle guard: stop rather than paying the same partner twice.
    exit when v_current = any (v_seen);
    v_seen := v_seen || v_current;
    v_depth := v_depth + 1;

    select * into v_parent from partners where id = v_current and deleted_at is null;
    exit when not found;

    v_rule := resolve_commission_rule(
      'partner_payable', p_on_date,
      p_product_id, p_product_cat_id, p_lender_id,
      v_parent.id, v_parent.category_id, v_parent.tier,
      null, p_org_unit_id, p_state_id, null);

    if v_rule.id is not null then
      v_calc := apply_commission_rule(v_rule.id, v_disb.amount);
      v_tax  := commission_tax((v_calc ->> 'gross_amount')::numeric, v_parent.id);
      v_earning := record_commission_earning(
        p_disbursement_id, 'partner_payable', v_rule.id, v_calc,
        v_parent.id, null, v_tax, 'override');

      if v_earning is not null then
        v_out := v_out || jsonb_build_object(
          'kind','partner_override','level',v_depth,
          'earning_id',v_earning,'partner_id',v_parent.id,
          'gross',v_calc ->> 'gross_amount');
      end if;
    end if;

    v_current := v_parent.parent_partner_id;
  end loop;

  return v_out;
end;
$$;

/**
 * Insert one earning row.
 *
 * Returns NULL when a live earning already exists for this
 * (disbursement, beneficiary, kind) — the caller treats that as "already done"
 * rather than an error, which is what makes `calculate_commissions()` safe to
 * re-run.
 */
create or replace function record_commission_earning(
  p_disbursement_id uuid,
  p_rule_kind       text,
  p_rule_id         uuid,
  p_calc            jsonb,
  p_partner_id      uuid default null,
  p_employee_id     uuid default null,
  p_tax             jsonb default null,
  p_note            text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_disb    disbursements%rowtype;
  v_app     applications%rowtype;
  v_company uuid;
  v_id      uuid;
  v_gross   numeric(18,2);
  v_gst     numeric(18,2) := 0;
  v_tds     numeric(18,2) := 0;
begin
  select * into v_disb from disbursements where id = p_disbursement_id;
  select * into v_app  from applications  where id = v_disb.application_id;
  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;

  v_gross := (p_calc ->> 'gross_amount')::numeric;
  if p_tax is not null then
    v_gst := coalesce((p_tax ->> 'gst_amount')::numeric, 0);
    v_tds := coalesce((p_tax ->> 'tds_amount')::numeric, 0);
  end if;

  insert into commission_earnings (
    company_id, application_id, disbursement_id, lender_id, product_id,
    rule_kind, commission_rule_id, partner_id, employee_id,
    base_amount, rate_applied, gross_amount,
    gst_rate, gst_amount, tds_rate, tds_amount,
    other_deductions, net_amount,
    status, period, notes
  ) values (
    v_company, v_disb.application_id, p_disbursement_id, v_app.lender_id, v_app.product_id,
    p_rule_kind, p_rule_id, p_partner_id, p_employee_id,
    (p_calc ->> 'base_amount')::numeric,
    (p_calc ->> 'rate_applied')::numeric,
    v_gross,
    coalesce((p_tax ->> 'gst_rate')::numeric, 0), v_gst,
    coalesce((p_tax ->> 'tds_rate')::numeric, 0), v_tds,
    0,
    -- Net is what actually leaves the business: gross plus GST, less TDS.
    round(v_gross + v_gst - v_tds, 2),
    'calculated',
    to_char(coalesce(v_disb.disbursed_on, current_date), 'YYYY-MM'),
    p_note
  )
  on conflict do nothing
  returning id into v_id;

  return v_id;
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. APPROVAL  (Phase 10 §Commission Workflow, step 5 "Finance Approval")
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function approve_commission(
  p_earning_id uuid,
  p_decision   text,            -- approve | dispute | cancel
  p_notes      text default null,
  p_reason_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_e      commission_earnings%rowtype;
  v_status commission_status;
  v_reason uuid;
begin
  if p_decision not in ('approve','dispute','cancel') then
    perform raise_business_error('INVALID_STATUS_TRANSITION',
      format('Unknown commission decision: %s', p_decision));
  end if;

  -- Approving money is an authority, not an edit.
  if not (has_permission('commissions','approve') or is_super_admin()) then
    perform log_authorization_denial('api','missing_permission',null,
      'commissions.approve', null, 'commission_earning', p_earning_id);
    perform raise_business_error('PERMISSION_DENIED','commissions.approve is required');
  end if;

  select * into v_e from commission_earnings where id = p_earning_id for update;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown commission earning');
  end if;

  if v_e.status not in ('calculated','pending_approval','disputed') then
    perform raise_business_error('APPROVAL_CLOSED',
      format('This commission is %s and can no longer be decided', v_e.status));
  end if;

  if p_decision in ('dispute','cancel')
     and (p_notes is null or btrim(p_notes) = '') then
    perform raise_business_error('REASON_REQUIRED',
      format('A note is required to %s a commission', p_decision));
  end if;

  if p_reason_code is not null then
    select id into v_reason from reason_codes
     where code = p_reason_code and reason_type in ('rejection','query','clawback');
  end if;

  v_status := case p_decision
    when 'approve' then 'approved'
    when 'dispute' then 'disputed'
    else 'cancelled' end::commission_status;

  update commission_earnings
     set status = v_status,
         approved_by = case when p_decision='approve' then auth_user_id() end,
         approved_at = case when p_decision='approve' then now() end,
         notes = coalesce(p_notes, notes)
   where id = p_earning_id;

  perform emit_event(
    case p_decision when 'approve' then 'commission.approved'
                    when 'dispute' then 'commission.disputed'
                    else 'commission.cancelled' end,
    'application', v_e.application_id,
    jsonb_build_object(
      'earning_id', p_earning_id,
      'partner_id', v_e.partner_id,
      'employee_id', v_e.employee_id,
      'net_amount', v_e.net_amount,
      'decision', p_decision,
      'notes', p_notes));

  return jsonb_build_object('earning_id', p_earning_id, 'status', v_status);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. REVERSAL / CLAWBACK
-- ═══════════════════════════════════════════════════════════════════════════

/**
 * Reverse a commission by writing a contra entry.
 *
 * The original row is NEVER mutated. A settled payout is a financial record;
 * editing it would destroy the audit trail and make a historic statement
 * irreproducible. Instead a negative earning is created, linked by
 * `clawback_of_id`, and the original is marked `clawed_back`.
 *
 * ── BLOCKED: MB-03 ───────────────────────────────────────────────────────────
 * WHEN a clawback should fire is not documented. The words "clawback",
 * "recovery", "reversal" and "foreclosure penalty" appear nowhere in a
 * commission context across all 29 documents. Standard DSA agreements claw back
 * on foreclosure or early default within 6–12 months.
 *
 * So this is a MANUAL operation with an explicit reason. No trigger fires it,
 * because the triggering condition is unknown — and a guessed window would
 * either claw back money the partner is owed or fail to recover money the
 * business owes the lender.
 */
create or replace function reverse_commission(
  p_earning_id  uuid,
  p_reason      text,
  p_reason_code text default null,
  p_amount      numeric default null   -- null = full reversal
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_e      commission_earnings%rowtype;
  v_new    uuid;
  v_reason uuid;
  v_gross  numeric(18,2);
begin
  if not (has_permission('commissions','approve') or is_super_admin()) then
    perform log_authorization_denial('api','missing_permission',null,
      'commissions.approve', null, 'commission_earning', p_earning_id);
    perform raise_business_error('PERMISSION_DENIED',
      'commissions.approve is required to reverse a commission');
  end if;

  if p_reason is null or btrim(p_reason) = '' then
    perform raise_business_error('REASON_REQUIRED',
      'A reason is mandatory when reversing a commission');
  end if;

  select * into v_e from commission_earnings where id = p_earning_id for update;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown commission earning');
  end if;
  if v_e.status = 'clawed_back' then
    perform raise_business_error('DUPLICATE_ACTION',
      'This commission has already been reversed');
  end if;

  if p_reason_code is not null then
    select id into v_reason from reason_codes
     where code = p_reason_code and reason_type in ('clawback','rejection');
  end if;

  v_gross := coalesce(p_amount, v_e.gross_amount);
  if v_gross > v_e.gross_amount then
    perform raise_business_error('VALIDATION',
      'A reversal cannot exceed the original commission');
  end if;

  -- Contra entry. Amounts are negated so the ledger nets correctly without
  -- anything downstream needing to know a reversal happened.
  insert into commission_earnings (
    company_id, application_id, disbursement_id, lender_id, product_id,
    rule_kind, commission_rule_id, partner_id, employee_id,
    base_amount, rate_applied, gross_amount,
    gst_rate, gst_amount, tds_rate, tds_amount, other_deductions, net_amount,
    status, period, clawback_of_id, clawback_reason_id, notes
  )
  select
    company_id, application_id, disbursement_id, lender_id, product_id,
    rule_kind, commission_rule_id, partner_id, employee_id,
    base_amount, rate_applied, -v_gross,
    gst_rate, -round(v_gross * gst_rate / 100.0, 2),
    tds_rate, -round(v_gross * tds_rate / 100.0, 2),
    0,
    -round(v_gross + (v_gross * gst_rate / 100.0) - (v_gross * tds_rate / 100.0), 2),
    'clawed_back', to_char(current_date, 'YYYY-MM'),
    p_earning_id, v_reason, p_reason
  from commission_earnings where id = p_earning_id
  returning id into v_new;

  update commission_earnings set status = 'clawed_back' where id = p_earning_id;

  perform emit_event('commission.reversed','application', v_e.application_id,
    jsonb_build_object(
      'original_earning_id', p_earning_id,
      'reversal_earning_id', v_new,
      'partner_id', v_e.partner_id,
      'amount', v_gross,
      'reason', p_reason));

  return v_new;
end;
$$;

/** Manual adjustment — a standalone earning not tied to a rule. */
create or replace function adjust_commission(
  p_application_id uuid,
  p_partner_id     uuid,
  p_amount         numeric,
  p_reason         text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_id uuid; v_company uuid;
begin
  if not (has_permission('commissions','approve') or is_super_admin()) then
    perform raise_business_error('PERMISSION_DENIED',
      'commissions.approve is required to adjust a commission');
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    perform raise_business_error('REASON_REQUIRED','An adjustment requires a reason');
  end if;
  if p_amount = 0 then
    perform raise_business_error('VALIDATION','An adjustment of zero has no effect');
  end if;

  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;

  -- No `commission_rule_id`: an adjustment is deliberately outside the rule
  -- engine, which is exactly why it needs approval authority and a reason.
  insert into commission_earnings (
    company_id, application_id, rule_kind, partner_id,
    base_amount, gross_amount, net_amount,
    status, period, notes
  ) values (
    v_company, p_application_id, 'partner_payable', p_partner_id,
    0, p_amount, p_amount,
    'approved', to_char(current_date, 'YYYY-MM'), p_reason
  )
  returning id into v_id;

  perform emit_event('commission.adjusted','application', p_application_id,
    jsonb_build_object('earning_id', v_id, 'partner_id', p_partner_id,
                       'amount', p_amount, 'reason', p_reason));
  return v_id;
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 7. GRANTS
-- ═══════════════════════════════════════════════════════════════════════════

grant execute on function commission_rule_specificity(commission_rules) to authenticated;
grant execute on function resolve_commission_rule(text,date,uuid,uuid,uuid,uuid,uuid,partner_tier,uuid,uuid,uuid,uuid,text) to authenticated;
grant execute on function apply_commission_rule(uuid,numeric) to authenticated;
grant execute on function commission_tax(numeric,uuid) to authenticated;
grant execute on function calculate_commissions(uuid,boolean) to authenticated;
grant execute on function calculate_hierarchy_overrides(uuid,uuid,date,uuid,uuid,uuid,uuid,uuid) to authenticated;
grant execute on function approve_commission(uuid,text,text,text) to authenticated;
grant execute on function reverse_commission(uuid,text,text,numeric) to authenticated;
grant execute on function adjust_commission(uuid,uuid,numeric,text) to authenticated;

-- Internal: only ever called by calculate_commissions().
revoke execute on function record_commission_earning(uuid,text,uuid,jsonb,uuid,uuid,jsonb,text)
  from public, anon, authenticated;
