-- ═══════════════════════════════════════════════════════════════════════════
-- 0019 — FUNCTIONS & TRIGGERS
-- ═══════════════════════════════════════════════════════════════════════════
-- All functions are SECURITY INVOKER unless a comment states otherwise, and
-- every one pins search_path — an unpinned search_path on a SECURITY DEFINER
-- function is a privilege-escalation vector.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. updated_at maintenance
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function app_set_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Attach to every table that has an updated_at column.
do $$
declare
  r record;
begin
  for r in
    select c.table_schema, c.table_name
    from information_schema.columns c
    join information_schema.tables t
      on t.table_schema = c.table_schema and t.table_name = c.table_name
    where c.column_name = 'updated_at'
      and c.table_schema in ('public','audit')
      and t.table_type = 'BASE TABLE'
  loop
    execute format(
      'create trigger trg_%s_updated_at before update on %I.%I
         for each row execute function app_set_updated_at()',
      r.table_name, r.table_schema, r.table_name);
  end loop;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. ORG UNIT CLOSURE maintenance
-- ═══════════════════════════════════════════════════════════════════════════
-- Rebuilds the subtree under a node. Called on insert and on parent change.

create or replace function org_unit_closure_rebuild()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'INSERT' or new.parent_id is distinct from old.parent_id then
    -- Remove existing ancestor links for this node and everything below it.
    delete from org_unit_closure
    where descendant_id in (
      select descendant_id from org_unit_closure where ancestor_id = new.id
    )
    and ancestor_id not in (
      select descendant_id from org_unit_closure where ancestor_id = new.id
    );

    -- Self-reference.
    insert into org_unit_closure (ancestor_id, descendant_id, depth)
    values (new.id, new.id, 0)
    on conflict do nothing;

    -- Link every ancestor of the new parent to this node and its descendants.
    if new.parent_id is not null then
      insert into org_unit_closure (ancestor_id, descendant_id, depth)
      select p.ancestor_id, c.descendant_id, p.depth + c.depth + 1
      from org_unit_closure p
      cross join org_unit_closure c
      where p.descendant_id = new.parent_id
        and c.ancestor_id = new.id
      on conflict (ancestor_id, descendant_id) do update
        set depth = excluded.depth;
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_org_units_closure
  after insert or update of parent_id on org_units
  for each row execute function org_unit_closure_rebuild();

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. EMPLOYEE HIERARCHY CLOSURE maintenance
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function employee_closure_rebuild()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'INSERT' or new.reporting_manager_id is distinct from old.reporting_manager_id then
    delete from employee_hierarchy_closure
    where subordinate_id in (
      select subordinate_id from employee_hierarchy_closure where manager_id = new.id
    )
    and manager_id not in (
      select subordinate_id from employee_hierarchy_closure where manager_id = new.id
    );

    insert into employee_hierarchy_closure (manager_id, subordinate_id, depth)
    values (new.id, new.id, 0)
    on conflict do nothing;

    if new.reporting_manager_id is not null then
      insert into employee_hierarchy_closure (manager_id, subordinate_id, depth)
      select m.manager_id, s.subordinate_id, m.depth + s.depth + 1
      from employee_hierarchy_closure m
      cross join employee_hierarchy_closure s
      where m.subordinate_id = new.reporting_manager_id
        and s.manager_id = new.id
      on conflict (manager_id, subordinate_id) do update
        set depth = excluded.depth;
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_employees_closure
  after insert or update of reporting_manager_id on employees
  for each row execute function employee_closure_rebuild();

-- Reject a reporting loop before it is written.
create or replace function employee_prevent_cycle()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.reporting_manager_id is not null and exists (
    select 1 from employee_hierarchy_closure
    where manager_id = new.id and subordinate_id = new.reporting_manager_id
  ) then
    raise exception
      'Reporting cycle: employee % cannot report to % (which is already below it)',
      new.id, new.reporting_manager_id
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger trg_employees_no_cycle
  before update of reporting_manager_id on employees
  for each row execute function employee_prevent_cycle();

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. PARTNER HIERARCHY CLOSURE maintenance
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function partner_closure_rebuild()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'INSERT' or new.parent_partner_id is distinct from old.parent_partner_id then
    delete from partner_hierarchy_closure
    where descendant_id in (
      select descendant_id from partner_hierarchy_closure where ancestor_id = new.id
    )
    and ancestor_id not in (
      select descendant_id from partner_hierarchy_closure where ancestor_id = new.id
    );

    insert into partner_hierarchy_closure (ancestor_id, descendant_id, depth)
    values (new.id, new.id, 0)
    on conflict do nothing;

    if new.parent_partner_id is not null then
      insert into partner_hierarchy_closure (ancestor_id, descendant_id, depth)
      select p.ancestor_id, c.descendant_id, p.depth + c.depth + 1
      from partner_hierarchy_closure p
      cross join partner_hierarchy_closure c
      where p.descendant_id = new.parent_partner_id
        and c.ancestor_id = new.id
      on conflict (ancestor_id, descendant_id) do update
        set depth = excluded.depth;
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_partners_closure
  after insert or update of parent_partner_id on partners
  for each row execute function partner_closure_rebuild();

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. APPLICATION STAGE TRANSITIONS
-- ═══════════════════════════════════════════════════════════════════════════
-- Writes stage history and maintains the denormalised milestone timestamps.
-- Application code must never set those timestamps directly.

-- Split deliberately in two:
--   BEFORE — derives status_group and milestone stamps, which requires
--            modifying NEW and therefore must run before the write.
--   AFTER  — writes application_stage_history, which requires the applications
--            row to already exist or the FK fails on INSERT.
create or replace function application_stage_derive()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'UPDATE' and new.stage is not distinct from old.stage then
    return new;
  end if;

  -- Keep the coarse grouping in sync with the fine-grained stage.
  new.status_group := case new.stage
    when 'draft' then 'lead'
    when 'customer_registered' then 'lead'
    when 'documents_pending' then 'processing'
    when 'documents_received' then 'processing'
    when 'credit_review' then 'processing'
    when 'credit_approved' then 'processing'
    when 'operations_review' then 'processing'
    when 'legal_review' then 'processing'
    when 'technical_review' then 'processing'
    when 'login_ready' then 'processing'
    when 'logged_in' then 'lender'
    when 'query_raised' then 'lender'
    when 'query_resolved' then 'lender'
    when 'under_lender_credit' then 'lender'
    when 'sanctioned' then 'lender'
    when 'sanction_accepted' then 'disbursement'
    when 'documentation_pending' then 'disbursement'
    when 'documentation_complete' then 'disbursement'
    when 'disbursement_initiated' then 'disbursement'
    when 'partially_disbursed' then 'disbursement'
    when 'fully_disbursed' then 'disbursement'
    when 'commission_processed' then 'closure'
    when 'customer_handover' then 'closure'
    when 'closed' then 'closure'
    else 'terminated'
  end;

  -- Milestone stamps: set once, never overwritten on re-entry.
  if new.stage = 'credit_approved'  and new.credit_approved_at is null then
    new.credit_approved_at := now();
  end if;
  if new.stage = 'logged_in'        and new.logged_in_at is null then
    new.logged_in_at := now();
  end if;
  if new.stage = 'sanctioned'       and new.sanctioned_at is null then
    new.sanctioned_at := now();
  end if;
  if new.stage = 'fully_disbursed'  and new.fully_disbursed_at is null then
    new.fully_disbursed_at := now();
  end if;
  if new.stage = 'rejected'         and new.rejected_at is null then
    new.rejected_at := now();
  end if;
  if new.stage = 'closed'           and new.closed_at is null then
    new.closed_at := now();
  end if;

  return new;
end;
$$;

create trigger trg_applications_stage_derive
  before insert or update of stage on applications
  for each row execute function application_stage_derive();

create or replace function application_stage_history_write()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := nullif(current_setting('app.current_user_id', true), '')::uuid;
  v_last  timestamptz;
begin
  if tg_op = 'UPDATE' and new.stage is not distinct from old.stage then
    return null;
  end if;

  -- Time spent in the stage being left.
  select max(entered_at) into v_last
  from application_stage_history where application_id = new.id;

  insert into application_stage_history (
    application_id, from_stage, to_stage,
    from_department_id, to_department_id,
    changed_by, entered_at, duration_seconds
  ) values (
    new.id,
    case when tg_op = 'UPDATE' then old.stage else null end,
    new.stage,
    case when tg_op = 'UPDATE' then old.current_department_id else null end,
    new.current_department_id,
    coalesce(v_actor, new.updated_by, new.created_by),
    now(),
    case when v_last is not null
         then greatest(0, extract(epoch from (now() - v_last))::integer)
         else null end
  );

  return null;
end;
$$;

create trigger trg_applications_stage_history
  after insert or update of stage on applications
  for each row execute function application_stage_history_write();

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. DISBURSEMENT ROLL-UP
-- ═══════════════════════════════════════════════════════════════════════════
-- applications.disbursed_amount is derived, never written by callers.

create or replace function disbursement_rollup()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_app uuid := coalesce(new.application_id, old.application_id);
  v_total numeric(18,2);
begin
  select coalesce(sum(amount), 0) into v_total
  from disbursements
  where application_id = v_app and deleted_at is null;

  update applications
     set disbursed_amount  = v_total,
         first_disbursed_at = coalesce(first_disbursed_at,
                                       (select min(disbursed_on)::timestamptz
                                          from disbursements
                                         where application_id = v_app and deleted_at is null))
   where id = v_app;

  return coalesce(new, old);
end;
$$;

create trigger trg_disbursements_rollup
  after insert or update or delete on disbursements
  for each row execute function disbursement_rollup();

-- ═══════════════════════════════════════════════════════════════════════════
-- 7. DOUBLE-ENTRY BALANCE ENFORCEMENT
-- ═══════════════════════════════════════════════════════════════════════════
-- A journal must balance before it can be posted. Deferred to statement end so
-- lines can be inserted in any order within the transaction.

create or replace function journal_must_balance()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  r record;
begin
  for r in
    select je.id, je.entry_number,
           coalesce(sum(jl.amount) filter (where jl.entry_type = 'debit'), 0)  as dr,
           coalesce(sum(jl.amount) filter (where jl.entry_type = 'credit'), 0) as cr
    from journal_entries je
    left join journal_lines jl on jl.journal_entry_id = je.id
    where je.is_posted
    group by je.id, je.entry_number
    having coalesce(sum(jl.amount) filter (where jl.entry_type = 'debit'), 0)
        <> coalesce(sum(jl.amount) filter (where jl.entry_type = 'credit'), 0)
  loop
    raise exception
      'Journal % does not balance: debits %, credits %', r.entry_number, r.dr, r.cr
      using errcode = '23514';
  end loop;
  return null;
end;
$$;

create constraint trigger trg_journal_balance
  after insert or update on journal_entries
  deferrable initially deferred
  for each row execute function journal_must_balance();

create constraint trigger trg_journal_lines_balance
  after insert or update or delete on journal_lines
  deferrable initially deferred
  for each row execute function journal_must_balance();

-- ═══════════════════════════════════════════════════════════════════════════
-- 8. MAKER–CHECKER (segregation of duties)
-- Ref: Phase 10 §Financial Controls — "Maker-Checker approval process"
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function payout_enforce_maker_checker()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.status = 'approved'
     and new.approved_by is not null
     and new.prepared_by is not null
     and new.approved_by = new.prepared_by then
    raise exception
      'Segregation of duties: payout % cannot be approved by its preparer (%)',
      new.payout_number, new.approved_by
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger trg_payouts_maker_checker
  before insert or update on payouts
  for each row execute function payout_enforce_maker_checker();

-- ═══════════════════════════════════════════════════════════════════════════
-- 9. FIELD-LEVEL AUDIT
-- ═══════════════════════════════════════════════════════════════════════════
-- SECURITY DEFINER so that a user who may UPDATE a business row can never
-- suppress the resulting audit record (they have no INSERT right on
-- audit.record_changes).

create or replace function audit_record_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, audit
as $$
declare
  v_actor uuid := nullif(current_setting('app.current_user_id', true), '')::uuid;
  v_old   jsonb;
  v_new   jsonb;
  v_diff  jsonb := '{}'::jsonb;
  v_id    uuid;
  v_key   jsonb;
  k       text;
begin
  if tg_op = 'INSERT' then
    v_new := to_jsonb(new);
    -- Not every audited table has a surrogate `id`: role_permissions and the
    -- closure tables use composite primary keys. Derive the identifier
    -- defensively and fall back to a JSON key.
    v_id  := nullif(v_new ->> 'id', '')::uuid;
    v_key := case when v_id is null then v_new else null end;
    insert into audit.record_changes (table_name, record_id, record_key, operation,
                                      new_values, actor_user_id)
    values (tg_table_name, v_id, v_key, 'insert', v_new, v_actor);
    return new;

  elsif tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    v_id  := nullif(v_new ->> 'id', '')::uuid;
    v_key := case when v_id is null then v_new else null end;

    -- Record only genuinely changed columns; updated_at alone is not a change.
    for k in select jsonb_object_keys(v_new) loop
      if k <> 'updated_at' and (v_old -> k) is distinct from (v_new -> k) then
        v_diff := v_diff || jsonb_build_object(
          k, jsonb_build_object('old', v_old -> k, 'new', v_new -> k));
      end if;
    end loop;

    if v_diff = '{}'::jsonb then
      return new;
    end if;

    insert into audit.record_changes (
      table_name, record_id, record_key, operation,
      changed_fields, old_values, new_values, actor_user_id)
    values (tg_table_name, v_id, v_key,
            case when (v_old ->> 'deleted_at') is null and (v_new ->> 'deleted_at') is not null
                 then 'delete'::audit_operation
                 when (v_old ->> 'deleted_at') is not null and (v_new ->> 'deleted_at') is null
                 then 'restore'::audit_operation
                 else 'update'::audit_operation end,
            v_diff, v_old, v_new, v_actor);
    return new;

  else
    v_old := to_jsonb(old);
    v_id  := nullif(v_old ->> 'id', '')::uuid;
    v_key := case when v_id is null then v_old else null end;
    insert into audit.record_changes (table_name, record_id, record_key, operation,
                                      old_values, actor_user_id)
    values (tg_table_name, v_id, v_key, 'delete', v_old, v_actor);
    return old;
  end if;
end;
$$;

-- Attach field-level auditing to the tables where "who changed what" is a
-- compliance question, not merely a convenience.
do $$
declare
  t text;
  audited text[] := array[
    'users','employees','user_roles','role_permissions',
    'customers','customer_kyc','partners','partner_kyc','partner_bank_accounts',
    'applications','credit_assessments','policy_deviations',
    'legal_reviews','technical_reviews',
    'bank_logins','sanctions','disbursements',
    'commission_rules','commission_earnings','payouts','invoices','lender_receipts',
    'salary_structures','approval_matrix','settings','integrations',
    'eligibility_rules','products','lender_products','documents','watchlists'
  ];
begin
  foreach t in array audited loop
    execute format(
      'create trigger trg_%s_audit after insert or update or delete on %I
         for each row execute function audit_record_change()', t, t);
  end loop;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 10. NUMBER SERIES ALLOCATION
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function next_business_number(
  p_company_id     uuid,
  p_series_type    text,
  p_financial_year text default null,
  p_org_unit_id    uuid default null
)
returns text
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_row number_series%rowtype;
begin
  -- Row lock serialises concurrent allocation without a global sequence.
  select * into v_row
  from number_series
  where company_id = p_company_id
    and series_type = p_series_type
    and coalesce(financial_year, '') = coalesce(p_financial_year, '')
    and coalesce(org_unit_id, '00000000-0000-0000-0000-000000000000'::uuid)
      = coalesce(p_org_unit_id, '00000000-0000-0000-0000-000000000000'::uuid)
    and is_active
  for update;

  if not found then
    raise exception 'No active number series for type % (company %)', p_series_type, p_company_id
      using errcode = 'P0002';
  end if;

  update number_series
     set current_value = current_value + 1
   where id = v_row.id
  returning current_value into v_row.current_value;

  return v_row.prefix
       || lpad(v_row.current_value::text, v_row.padding, '0')
       || v_row.suffix;
end;
$$;

comment on function next_business_number is
  'Allocates the next lead/application/invoice/payout number. Uses SELECT FOR '
  'UPDATE rather than a sequence so numbering can reset per financial year and '
  'stays transactional (a rolled-back transaction does not burn a number).';

-- ═══════════════════════════════════════════════════════════════════════════
-- 11. WORKING-DAY SLA ARITHMETIC
-- ═══════════════════════════════════════════════════════════════════════════
-- Every documented SLA is in WORKING days/hours, so calendar arithmetic would
-- overstate breaches across weekends and public holidays.

create or replace function add_working_days(
  p_from       timestamptz,
  p_days       integer,
  p_company_id uuid,
  p_state_id   uuid default null
)
returns timestamptz
language plpgsql
stable
set search_path = pg_catalog, public
as $$
declare
  v_cursor date := p_from::date;
  v_added  integer := 0;
begin
  while v_added < p_days loop
    v_cursor := v_cursor + 1;
    -- Skip weekends (Saturday = 6, Sunday = 0) and configured holidays.
    if extract(dow from v_cursor) not in (0, 6)
       and not exists (
         select 1 from holidays h
         where h.company_id = p_company_id
           and h.holiday_date = v_cursor
           and not h.is_optional
           and (h.state_id is null or h.state_id = p_state_id)
       )
    then
      v_added := v_added + 1;
    end if;
  end loop;

  return v_cursor::timestamptz + (p_from::time)::interval;
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 12. SOFT-DELETE GUARD
-- ═══════════════════════════════════════════════════════════════════════════
-- Prevents a soft-deleted parent leaving live children behind, for the
-- relationships where that would silently corrupt reporting.

create or replace function prevent_delete_with_open_applications()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    if exists (
      select 1 from applications a
      where a.customer_id = new.id
        and a.deleted_at is null
        and a.status_group not in ('closure','terminated')
    ) then
      raise exception
        'Cannot delete customer % — it has open applications', new.id
        using errcode = '23503';
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_customers_soft_delete_guard
  before update of deleted_at on customers
  for each row execute function prevent_delete_with_open_applications();
