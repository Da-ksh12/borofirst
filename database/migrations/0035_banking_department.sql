-- ═══════════════════════════════════════════════════════════════════════════
-- 0035 — BANKING DEPARTMENT ENGINE & LENDER MANAGEMENT
-- Phase 08 · Steps 3, 4
-- ═══════════════════════════════════════════════════════════════════════════
-- Ref: Phase 7 "Banking Department & Lender Relationship Management"
--
-- Models the boundary between Borofirst and the lender. `bank_logins` tracks
-- what the LENDER is doing with the file; `applications.stage` tracks what
-- BOROFIRST is doing with it. They advance together but are not the same thing:
-- a file can be "logged in" for us while the lender has it at "legal review".
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. SUBMIT TO LENDER  (Ref: Phase 7 "Bank Login Workflow")
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function submit_to_lender(
  p_application_id  uuid,
  p_lender_id       uuid,
  p_login_reference text default null,
  p_submitted_amount numeric default null,
  p_submitted_tenure_months integer default null,
  p_notes           text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_app     applications%rowtype;
  v_inst    uuid;
  v_login   uuid;
  v_lp      uuid;
  v_tat     smallint;
  v_company uuid;
begin
  if not has_permission('banking','edit') then
    perform log_authorization_denial('api','missing_permission',null,'banking.edit',
                                     null,'application',p_application_id);
    perform raise_business_error('PERMISSION_DENIED','banking.edit is required');
  end if;

  select * into v_app from applications where id=p_application_id and deleted_at is null;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown application');
  end if;

  -- Phase 7: a file must be login-ready before submission. The workflow stage
  -- IS the readiness gate — there is no second checklist to drift out of sync.
  if v_app.stage <> 'login_ready' then
    perform raise_business_error('WORKFLOW_BLOCKED',
      format('Application is at "%s"; it must be login_ready before submission',
             v_app.stage));
  end if;

  select id into v_inst from workflow_instances
   where entity_type='application' and entity_id=p_application_id and status='active';
  if v_inst is null then
    perform raise_business_error('WORKFLOW_NOT_CONFIGURED','No active workflow instance');
  end if;

  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;

  -- Lender-specific TAT drives the target sanction date (Phase 7 TAT table).
  select lp.id, lp.login_to_sanction_tat_days into v_lp, v_tat
  from lender_products lp
  where lp.lender_id = p_lender_id and lp.product_id = v_app.product_id
    and lp.is_active
  order by lp.effective_from desc
  limit 1;

  insert into bank_logins (
    application_id, lender_id, lender_product_id,
    login_reference, logged_in_by, logged_in_at, status,
    submitted_amount, submitted_tenure_months,
    target_sanction_at, notes, created_by
  ) values (
    p_application_id, p_lender_id, v_lp,
    p_login_reference, auth_employee_id(), now(), 'logged_in',
    coalesce(p_submitted_amount, v_app.requested_amount),
    coalesce(p_submitted_tenure_months, v_app.requested_tenure_months),
    case when v_tat is not null
         then add_working_days(now(), v_tat, v_company) end,
    p_notes,
    coalesce(nullif(current_setting('app.current_user_id',true),'')::uuid, auth_user_id())
  )
  returning id into v_login;

  insert into bank_login_stage_history (bank_login_id, from_status, to_status, changed_by, remarks)
  values (v_login, null, 'logged_in',
          coalesce(nullif(current_setting('app.current_user_id',true),'')::uuid, auth_user_id()),
          coalesce(p_notes, 'Submitted to lender'));

  -- Keep the selected lender on the application in step.
  update applications
     set lender_id = p_lender_id, lender_product_id = v_lp
   where id = p_application_id;

  perform advance_workflow(v_inst, 'logged_in', 'forward', p_notes);

  perform emit_event('application.logged_in','application',p_application_id,
    jsonb_build_object(
      'bank_login_id', v_login,
      'lender_id', p_lender_id,
      'lender_name', (select name from lenders where id=p_lender_id),
      'login_reference', p_login_reference,
      'target_sanction_at', (select target_sanction_at from bank_logins where id=v_login)));

  return v_login;
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. LENDER-SIDE STAGE TRACKING  (Ref: Phase 7 "Bank Processing Stages")
-- ═══════════════════════════════════════════════════════════════════════════
-- Login → Initial Scrutiny → Credit Assessment → Legal → Technical →
-- Approval Committee → Sanction. These belong to the LENDER; we record what
-- they tell us.

create or replace function record_bank_stage(
  p_bank_login_id uuid,
  p_status        bank_login_status,
  p_remarks       text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_login  bank_logins%rowtype;
  v_actor  uuid := coalesce(
             nullif(current_setting('app.current_user_id',true),'')::uuid,
             auth_user_id());
  v_last   timestamptz;
  v_inst   uuid;
begin
  if not has_permission('banking','edit') then
    perform raise_business_error('PERMISSION_DENIED','banking.edit is required');
  end if;

  select * into v_login from bank_logins where id=p_bank_login_id and deleted_at is null
  for update;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown bank login');
  end if;
  if v_login.status = p_status then
    return;   -- idempotent: re-recording the same status is a no-op
  end if;

  select max(occurred_at) into v_last
  from bank_login_stage_history where bank_login_id = p_bank_login_id;

  update bank_logins set status = p_status where id = p_bank_login_id;

  insert into bank_login_stage_history (
    bank_login_id, from_status, to_status, changed_by, remarks, duration_seconds
  ) values (
    p_bank_login_id, v_login.status, p_status, v_actor, p_remarks,
    case when v_last is not null
         then extract(epoch from (now() - v_last))::integer end
  );

  -- Mirror the lender's credit stage on our workflow so queues stay accurate.
  if p_status = 'under_credit' then
    select id into v_inst from workflow_instances
     where entity_type='application' and entity_id=v_login.application_id and status='active';
    if v_inst is not null then
      begin
        perform advance_workflow(v_inst, 'under_lender_credit', 'forward', p_remarks);
      exception when others then
        -- Already past this point; the lender status is still recorded.
        null;
      end;
    end if;
  end if;

  perform emit_event('application.bank_stage_changed','application',v_login.application_id,
    jsonb_build_object(
      'bank_login_id', p_bank_login_id,
      'from_status', v_login.status,
      'to_status', p_status,
      'remarks', p_remarks));
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. SANCTION  (Ref: Phase 7 "Sanction Process")
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function record_sanction(
  p_bank_login_id     uuid,
  p_sanctioned_amount numeric,
  p_tenure_months     integer,
  p_interest_rate     numeric,
  p_sanctioned_on     date default current_date,
  p_valid_until       date default null,
  p_sanction_reference text default null,
  p_processing_fee    numeric default null,
  p_rate_type         text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_login bank_logins%rowtype;
  v_sanc  uuid;
  v_inst  uuid;
  v_emi   numeric;
begin
  if not has_permission('banking','approve') then
    perform log_authorization_denial('api','missing_permission',null,'banking.approve');
    perform raise_business_error('PERMISSION_DENIED','banking.approve is required');
  end if;

  select * into v_login from bank_logins where id=p_bank_login_id and deleted_at is null;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown bank login');
  end if;

  v_emi := compute_emi(p_sanctioned_amount, p_interest_rate, p_tenure_months);

  insert into sanctions (
    application_id, bank_login_id, lender_id, sanction_reference,
    sanctioned_amount, sanctioned_tenure_months, interest_rate, rate_type,
    emi_amount, processing_fee, sanctioned_on, valid_until, created_by
  ) values (
    v_login.application_id, p_bank_login_id, v_login.lender_id, p_sanction_reference,
    p_sanctioned_amount, p_tenure_months, p_interest_rate, p_rate_type,
    v_emi, p_processing_fee, p_sanctioned_on, p_valid_until,
    coalesce(nullif(current_setting('app.current_user_id',true),'')::uuid, auth_user_id())
  )
  returning id into v_sanc;

  perform record_bank_stage(p_bank_login_id, 'sanctioned', 'Sanction received');

  update applications
     set approved_amount = p_sanctioned_amount,
         approved_tenure_months = p_tenure_months,
         interest_rate = p_interest_rate
   where id = v_login.application_id;

  select id into v_inst from workflow_instances
   where entity_type='application' and entity_id=v_login.application_id and status='active';
  if v_inst is not null then
    perform advance_workflow(v_inst, 'sanctioned', 'forward',
      format('Sanctioned %s by %s', p_sanctioned_amount,
             (select name from lenders where id=v_login.lender_id)));
  end if;

  perform emit_event('application.sanctioned','application',v_login.application_id,
    jsonb_build_object(
      'sanction_id', v_sanc,
      'sanctioned_amount', p_sanctioned_amount,
      'interest_rate', p_interest_rate,
      'tenure_months', p_tenure_months,
      'emi_amount', v_emi,
      'lender_name', (select name from lenders where id=v_login.lender_id),
      'valid_until', p_valid_until));

  return v_sanc;
end;
$$;

create or replace function accept_sanction(p_sanction_id uuid, p_notes text default null)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_sanc sanctions%rowtype; v_inst uuid;
begin
  select * into v_sanc from sanctions where id=p_sanction_id and deleted_at is null;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown sanction');
  end if;

  if v_sanc.valid_until is not null and v_sanc.valid_until < current_date then
    perform raise_business_error('WORKFLOW_BLOCKED',
      format('Sanction expired on %s', v_sanc.valid_until));
  end if;

  update sanctions
     set accepted_by_customer = true, accepted_at = now()
   where id = p_sanction_id;

  select id into v_inst from workflow_instances
   where entity_type='application' and entity_id=v_sanc.application_id and status='active';
  if v_inst is not null then
    perform advance_workflow(v_inst, 'sanction_accepted', 'forward', p_notes);
  end if;

  perform emit_event('application.sanction_accepted','application',v_sanc.application_id,
    jsonb_build_object('sanction_id', p_sanction_id, 'notes', p_notes));
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. DISBURSEMENT  (Ref: Phase 7 "Disbursement Process")
-- ═══════════════════════════════════════════════════════════════════════════
-- Tranche-aware: construction and builder cases disburse in stages.

create or replace function record_disbursement(
  p_sanction_id     uuid,
  p_amount          numeric,
  p_disbursed_on    date default current_date,
  p_utr_reference   text default null,
  p_disbursement_type disbursement_type default 'full',
  p_beneficiary_name text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_sanc    sanctions%rowtype;
  v_disb    uuid;
  v_tranche smallint;
  v_total   numeric;
  v_inst    uuid;
  v_stage   text;
begin
  if not has_permission('banking','edit') then
    perform raise_business_error('PERMISSION_DENIED','banking.edit is required');
  end if;

  select * into v_sanc from sanctions where id=p_sanction_id and deleted_at is null;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown sanction');
  end if;
  if not v_sanc.accepted_by_customer then
    perform raise_business_error('WORKFLOW_BLOCKED',
      'Sanction must be accepted by the customer before disbursement');
  end if;

  select coalesce(max(tranche_number),0)+1 into v_tranche
  from disbursements where sanction_id = p_sanction_id and deleted_at is null;

  select coalesce(sum(amount),0) into v_total
  from disbursements where sanction_id = p_sanction_id and deleted_at is null;

  if v_total + p_amount > v_sanc.sanctioned_amount then
    perform raise_business_error('VALIDATION',
      format('Disbursing %s would exceed the sanctioned amount %s (already %s)',
             p_amount, v_sanc.sanctioned_amount, v_total));
  end if;

  insert into disbursements (
    application_id, sanction_id, lender_id, disbursement_type, tranche_number,
    amount, disbursed_on, utr_reference, beneficiary_name, created_by
  ) values (
    v_sanc.application_id, p_sanction_id, v_sanc.lender_id,
    p_disbursement_type, v_tranche, p_amount, p_disbursed_on,
    p_utr_reference, p_beneficiary_name,
    coalesce(nullif(current_setting('app.current_user_id',true),'')::uuid, auth_user_id())
  )
  returning id into v_disb;

  -- applications.disbursed_amount is maintained by the Phase 06 roll-up trigger.
  select id into v_inst from workflow_instances
   where entity_type='application' and entity_id=v_sanc.application_id and status='active';

  if v_inst is not null then
    v_stage := case
      when v_total + p_amount >= v_sanc.sanctioned_amount then 'fully_disbursed'
      else 'partially_disbursed' end;

    -- disbursement_initiated must be entered before either terminal disbursal
    -- stage; tolerate already being past it.
    begin
      perform advance_workflow(v_inst, 'disbursement_initiated', 'forward', null);
    exception when others then null;
    end;

    perform advance_workflow(v_inst, v_stage, 'forward',
      format('Tranche %s: %s', v_tranche, p_amount));
  end if;

  perform emit_event('application.disbursed','application',v_sanc.application_id,
    jsonb_build_object(
      'disbursement_id', v_disb,
      'amount', p_amount,
      'tranche', v_tranche,
      'cumulative', v_total + p_amount,
      'sanctioned_amount', v_sanc.sanctioned_amount,
      'utr_reference', p_utr_reference));

  return v_disb;
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. BANKING QUEUE  (Ref: Phase 08 Step 3)
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function banking_queue(
  p_scope text default 'pending_submission',
  p_limit integer default 50
)
returns table (
  application_id     uuid,
  application_number text,
  customer_name      text,
  lender_name        text,
  requested_amount   numeric,
  sanctioned_amount  numeric,
  disbursed_amount   numeric,
  stage              application_stage,
  bank_status        bank_login_status,
  login_reference    text,
  target_sanction_at timestamptz,
  is_overdue         boolean,
  open_queries       bigint,
  created_at         timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    a.id, a.application_number,
    trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')),
    l.name, a.requested_amount, s.sanctioned_amount, a.disbursed_amount,
    a.stage, bl.status, bl.login_reference, bl.target_sanction_at,
    (bl.target_sanction_at is not null and bl.target_sanction_at < now()
     and bl.status not in ('sanctioned','rejected','withdrawn','expired')),
    (select count(*) from application_queries q
      where q.application_id = a.id and q.status in ('open','assigned','escalated')),
    a.created_at
  from applications a
  join customers c on c.id = a.customer_id
  left join bank_logins bl on bl.application_id = a.id and bl.deleted_at is null
  left join lenders l on l.id = coalesce(bl.lender_id, a.lender_id)
  left join sanctions s on s.bank_login_id = bl.id and s.deleted_at is null
  where a.deleted_at is null
    and case p_scope
      when 'pending_submission' then a.stage = 'login_ready'
      when 'submitted'          then bl.status in ('logged_in','initial_scrutiny','under_credit',
                                                   'legal_review','technical_review','approval_committee')
      when 'query_raised'       then a.stage = 'query_raised'
        or exists (select 1 from application_queries q
                   where q.application_id=a.id and q.source='lender'
                     and q.status in ('open','assigned','escalated'))
      when 'sanctioned'         then bl.status = 'sanctioned' and a.stage in ('sanctioned','sanction_accepted')
      when 'rejected'           then bl.status = 'rejected'
      when 'disbursed'          then a.stage in ('partially_disbursed','fully_disbursed')
      when 'completed'          then a.stage in ('commission_processed','customer_handover','closed')
      when 'mine'               then exists (
                                     select 1 from assignments asg
                                     where asg.entity_type='application' and asg.entity_id=a.id
                                       and asg.released_at is null
                                       and asg.assigned_to_employee_id = auth_employee_id())
      else true
    end
  order by
    (bl.target_sanction_at is not null and bl.target_sanction_at < now()) desc,
    bl.target_sanction_at nulls last,
    a.created_at
  limit greatest(1, least(p_limit, 200));
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. BANKING DASHBOARD  (Ref: Phase 08 Step 13)
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function banking_dashboard(
  p_from timestamptz default date_trunc('month', now()),
  p_to   timestamptz default now()
)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'pending_submission', (select count(*) from applications
                            where stage='login_ready' and deleted_at is null),
    'submitted',          (select count(*) from bank_logins
                            where status in ('logged_in','initial_scrutiny','under_credit',
                                             'legal_review','technical_review','approval_committee')
                              and deleted_at is null),
    'open_queries',       (select count(*) from application_queries
                            where source='lender' and status in ('open','assigned','escalated')),
    'sanctioned',         (select count(*) from sanctions
                            where sanctioned_on between p_from::date and p_to::date
                              and deleted_at is null),
    'rejected',           (select count(*) from bank_logins
                            where status='rejected' and rejected_at between p_from and p_to),
    'disbursed_count',    (select count(*) from disbursements
                            where disbursed_on between p_from::date and p_to::date
                              and deleted_at is null),
    'disbursed_amount',   (select coalesce(sum(amount),0) from disbursements
                            where disbursed_on between p_from::date and p_to::date
                              and deleted_at is null),
    'overdue_at_lender',  (select count(*) from bank_logins
                            where target_sanction_at < now()
                              and status not in ('sanctioned','rejected','withdrawn','expired')
                              and deleted_at is null),
    'avg_login_to_sanction_days', (select round(avg(
                            extract(epoch from (s.created_at - bl.logged_in_at)) / 86400.0), 2)
                            from sanctions s join bank_logins bl on bl.id = s.bank_login_id
                            where s.sanctioned_on between p_from::date and p_to::date),
    'by_lender',          coalesce((
                            select jsonb_agg(jsonb_build_object(
                              'lender', l.name,
                              'submitted', x.submitted,
                              'sanctioned', x.sanctioned,
                              'sanction_ratio', case when x.submitted = 0 then null
                                else round(100.0 * x.sanctioned / x.submitted, 2) end))
                            from (select bl.lender_id,
                                         count(*) submitted,
                                         count(*) filter (where bl.status='sanctioned') sanctioned
                                  from bank_logins bl
                                  where bl.logged_in_at between p_from and p_to
                                    and bl.deleted_at is null
                                  group by bl.lender_id) x
                            join lenders l on l.id = x.lender_id), '[]'::jsonb)
  );
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 7. LENDER MANAGEMENT  (Ref: Phase 08 Step 4; Phase 7 "Lender Master")
-- ═══════════════════════════════════════════════════════════════════════════
-- The tables were built in Phase 04. These are the read helpers the Banking
-- screens need. NO lender is seeded — no source document names one (MB-12).

create or replace view v_lender_catalogue as
select
  l.id                as lender_id,
  l.code,
  l.name,
  l.lender_type,
  l.is_empanelled,
  l.empanelled_on,
  l.agreement_valid_till,
  l.login_portal_url,
  l.default_payout_cycle_days,
  (select count(*) from lender_products lp
    where lp.lender_id = l.id and lp.is_active)          as active_products,
  (select count(*) from lender_coverage lc
    where lc.lender_id = l.id and lc.is_serviceable)     as coverage_rows,
  (select count(*) from lender_contacts lco
    where lco.lender_id = l.id and lco.is_active
      and lco.deleted_at is null)                        as contacts,
  l.is_active
from lenders l
where l.deleted_at is null;

comment on view v_lender_catalogue is
  'Bank / NBFC / HFC master for the Banking screens. Empty until lenders are '
  'onboarded — no source document names a single empanelled lender (MB-12).';

-- Which lenders can take this product, in this city, at this amount.
create or replace function eligible_lenders_for(
  p_product_id uuid,
  p_amount     numeric default null,
  p_city_id    uuid default null,
  p_state_id   uuid default null
)
returns table (
  lender_id        uuid,
  lender_name      text,
  lender_type      lender_type,
  min_amount       numeric,
  max_amount       numeric,
  max_ltv_percent  numeric,
  max_foir_percent numeric,
  min_cibil_score  integer,
  interest_rate_min numeric,
  processing_fee_percent numeric,
  login_to_sanction_tat_days smallint,
  serviceable      boolean
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    l.id, l.name, l.lender_type,
    lp.min_amount, lp.max_amount,
    lp.max_ltv_percent, lp.max_foir_percent, lp.min_cibil_score,
    lp.interest_rate_min, lp.processing_fee_percent,
    lp.login_to_sanction_tat_days,
    coalesce((
      select bool_or(lc.is_serviceable) from lender_coverage lc
      where lc.lender_id = l.id
        and (lc.city_id = p_city_id or lc.state_id = p_state_id)
    ), true)   -- no coverage rows configured = assume serviceable
  from lender_products lp
  join lenders l on l.id = lp.lender_id
  where lp.product_id = p_product_id
    and lp.is_active
    and l.is_empanelled and l.is_active and l.deleted_at is null
    and (lp.effective_to is null or lp.effective_to >= current_date)
    and lp.effective_from <= current_date
    and (p_amount is null
         or ((lp.min_amount is null or p_amount >= lp.min_amount)
         and (lp.max_amount is null or p_amount <= lp.max_amount)))
  order by lp.interest_rate_min nulls last, l.name;
$$;

-- Lender scorecard (Ref: Phase 7 "Lender Performance Metrics").
create or replace function lender_performance(
  p_from date default (current_date - 90),
  p_to   date default current_date
)
returns table (
  lender_id          uuid,
  lender_name        text,
  logins             bigint,
  sanctioned         bigint,
  rejected           bigint,
  disbursed          bigint,
  sanction_ratio     numeric,
  disbursement_ratio numeric,
  avg_sanction_days  numeric,
  avg_queries_per_file numeric
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    l.id, l.name,
    count(bl.id),
    count(*) filter (where bl.status='sanctioned'),
    count(*) filter (where bl.status='rejected'),
    (select count(*) from disbursements d
      where d.lender_id = l.id and d.disbursed_on between p_from and p_to
        and d.deleted_at is null),
    case when count(bl.id)=0 then null
      else round(100.0 * count(*) filter (where bl.status='sanctioned') / count(bl.id), 2) end,
    case when count(*) filter (where bl.status='sanctioned') = 0 then null
      else round(100.0 * (select count(distinct d.application_id) from disbursements d
                          where d.lender_id = l.id and d.deleted_at is null)
                 / count(*) filter (where bl.status='sanctioned'), 2) end,
    round(avg(extract(epoch from (s.created_at - bl.logged_in_at)) / 86400.0)
          filter (where s.id is not null), 2),
    round(avg((select count(*) from application_queries q
               where q.application_id = bl.application_id and q.source='lender')), 2)
  from lenders l
  left join bank_logins bl
    on bl.lender_id = l.id
   and bl.logged_in_at::date between p_from and p_to
   and bl.deleted_at is null
  left join sanctions s on s.bank_login_id = bl.id and s.deleted_at is null
  where l.deleted_at is null and l.is_empanelled
  group by l.id, l.name
  order by count(bl.id) desc;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 8. SANCTION EXPIRY SWEEP  (Ref: Phase 7 "Sanction expiry alerts")
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function sweep_sanction_expiry()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare r record; v_count integer := 0;
begin
  for r in
    select s.*, a.application_number
    from sanctions s
    join applications a on a.id = s.application_id
    where s.deleted_at is null
      and not s.is_expired
      and s.valid_until is not null
      and s.valid_until < current_date
      and not s.accepted_by_customer
  loop
    update sanctions set is_expired = true where id = r.id;

    perform emit_event('application.sanction_expired','application',r.application_id,
      jsonb_build_object(
        'sanction_id', r.id,
        'application_number', r.application_number,
        'valid_until', r.valid_until,
        'sanctioned_amount', r.sanctioned_amount));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

insert into scheduled_jobs (code, name, description, cron_expression, handler, is_enabled)
values ('sweep_sanction_expiry','Expire unaccepted sanctions',
        'Marks sanctions past validity and emits an expiry event.',
        '0 2 * * *','sql:sweep_sanction_expiry', true)
on conflict (code) do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 9. GRANTS
-- ═══════════════════════════════════════════════════════════════════════════

grant execute on function submit_to_lender(uuid,uuid,text,numeric,integer,text) to authenticated;
grant execute on function record_bank_stage(uuid,bank_login_status,text) to authenticated;
grant execute on function record_sanction(uuid,numeric,integer,numeric,date,date,text,numeric,text) to authenticated;
grant execute on function accept_sanction(uuid,text) to authenticated;
grant execute on function record_disbursement(uuid,numeric,date,text,disbursement_type,text) to authenticated;
grant execute on function banking_queue(text,integer) to authenticated;
grant execute on function banking_dashboard(timestamptz,timestamptz) to authenticated;
grant execute on function eligible_lenders_for(uuid,numeric,uuid,uuid) to authenticated;
grant execute on function lender_performance(date,date) to authenticated;
grant select on v_lender_catalogue to authenticated;

revoke execute on function sweep_sanction_expiry() from public, anon, authenticated;
