create or replace function t_new_application(
  p_label     text,
  p_amount    numeric default 5000000,
  p_secured   boolean default false,
  p_property_value numeric default null
)
returns uuid
language plpgsql
as $$
declare
  v_company uuid; v_branch uuid; v_cust uuid; v_prod uuid; v_cat uuid; v_app uuid;
  v_rm uuid;
begin
  select id into v_company from companies where deleted_at is null order by created_at limit 1;
  select id into v_branch  from org_units where code='BR-IND';
  select id into v_cust    from customers order by created_at limit 1;
  select e.id into v_rm from employees e join users u on u.id=e.user_id
   where u.email='rm1@borofirst.test';

  insert into product_categories (code, name, is_secured, requires_property)
  values (case when p_secured then 'T_SEC' else 'T_UNSEC' end,
          case when p_secured then 'Test Secured' else 'Test Unsecured' end,
          p_secured, p_secured)
  on conflict (code) do nothing;
  select id into v_cat from product_categories
   where code = case when p_secured then 'T_SEC' else 'T_UNSEC' end;

  -- products.code is guarded by a PARTIAL unique index
  -- (where deleted_at is null), which ON CONFLICT (code) cannot target
  -- without repeating the predicate. An existence check is clearer.
  -- products_approval_consistency requires approver AND timestamp whenever
  -- is_approved is true, so all three are supplied together.
  insert into products (category_id, code, name, requires_legal_review,
                        requires_technical_review, requires_property,
                        is_approved, approved_by, approved_at)
  select v_cat, case when p_secured then 'T-SEC-01' else 'T-UNSEC-01' end,
         case when p_secured then 'Test Secured Loan' else 'Test Unsecured Loan' end,
         p_secured, p_secured, p_secured,
         true,
         (select id from users where email='superadmin@borofirst.test'),
         now()
  where not exists (
    select 1 from products
    where code = case when p_secured then 'T-SEC-01' else 'T-UNSEC-01' end
      and deleted_at is null);
  select id into v_prod from products
   where code = case when p_secured then 'T-SEC-01' else 'T-UNSEC-01' end;

  update products p set workflow_definition_id = (
      select id from workflow_definitions where code='LOAN_APPLICATION' and is_current limit 1)
   where p.id = v_prod and p.workflow_definition_id is null;

  insert into applications (
    company_id, application_number, customer_id, product_id,
    requested_amount, property_value, requested_tenure_months,
    org_unit_id, assigned_to_id, stage
  ) values (
    v_company, 'T-' || p_label || '-' || substr(gen_random_uuid()::text, 1, 6),
    v_cust, v_prod, p_amount, p_property_value, 240,
    v_branch, v_rm, 'draft'
  )
  returning id into v_app;

  return v_app;
end;
$$;

-- Drive an application to a target stage through the workflow.
create or replace function t_drive_to(p_app uuid, p_target text)
returns void
language plpgsql
as $$
declare
  v_inst uuid;
  v_path text[];
  s text;
begin
  select id into v_inst from workflow_instances
   where entity_type='application' and entity_id=p_app and status='active';

  v_path := case p_target
    when 'credit_review' then array['customer_registered','documents_pending',
                                    'documents_received','credit_review']
    when 'login_ready'   then array['customer_registered','documents_pending',
                                    'documents_received','credit_review',
                                    'credit_approved','operations_review','login_ready']
    else array[]::text[] end;

  foreach s in array v_path loop
    perform advance_workflow(v_inst, s, 'forward', 'test drive');
  end loop;
end;
$$;


-- QA seed: two applications waiting for bank login, and one lender to submit them to
do $$
declare v uuid; a1 uuid; a2 uuid;
begin
  select auth_user_id into v from users where email = 'superadmin@borofirst.test';
  perform set_config('request.jwt.claim.sub', v::text, true);
  perform set_config('app.current_user_id', (select id::text from users where email = 'superadmin@borofirst.test'), true);
  a1 := t_new_application('QA1', 4500000);
  perform start_application_workflow(a1);
  perform t_drive_to(a1, 'login_ready');
  a2 := t_new_application('QA2', 2500000);
  perform start_application_workflow(a2);
  perform t_drive_to(a2, 'login_ready');
  if not exists (select 1 from lenders where code = 'QAHDFC') then
    insert into lenders (code, name, legal_name, lender_type, is_empanelled, empanelled_on, agreement_valid_till)
    values ('QAHDFC', 'HDFC Bank (QA)', 'HDFC Bank Limited', 'bank', true, current_date, current_date + 800);
  end if;
  raise notice 'seeded % and %', a1, a2;
end $$;
select application_number, stage from applications order by created_at;
