-- Adds only the three roles that customer sign-up and channel-partner
-- onboarding look up by code. Safe to run more than once.
begin;
do $$
declare v_company uuid;
begin
  select id into v_company from companies where deleted_at is null order by created_at limit 1;

  insert into roles (company_id, code, name, description, principal_type, scope_level, is_system)
  select v_company, v.code, v.name, v.description, v.principal_type, v.scope_level, v.is_system
    from (values
      ('customer', 'Customer', 'Customer portal access', 'customer'::principal_type, 'self', false),
      ('partner', 'Partner', 'DSA/channel partner portal access', 'partner'::principal_type, 'self', false),
      ('partner_applicant', 'Partner Applicant', 'Person whose partner application is in progress', 'partner'::principal_type, 'self', true)
    ) as v(code, name, description, principal_type, scope_level, is_system)
   where not exists (select 1 from roles r where r.company_id = v_company and r.code = v.code and r.deleted_at is null);

  insert into role_permissions (role_id, permission_id)
  select r.id, p.id
    from (values
      ('customer', 'applications.view'), ('customer', 'dashboard.view'), ('customer', 'documents.create'),
      ('customer', 'documents.view'), ('customer', 'kyc.view'), ('customer', 'leads.create'),
      ('customer', 'leads.edit'), ('customer', 'tickets.create'), ('customer', 'tickets.view'),
      ('partner', 'applications.view'), ('partner', 'commissions.view'), ('partner', 'customers.create'),
      ('partner', 'customers.view'), ('partner', 'dashboard.view'), ('partner', 'documents.create'),
      ('partner', 'documents.view'), ('partner', 'leads.create'), ('partner', 'leads.view'),
      ('partner', 'payouts.view'), ('partner', 'reports.view'), ('partner', 'tickets.create'), ('partner', 'tickets.view'),
      ('partner_applicant', 'dashboard.view'), ('partner_applicant', 'tickets.create'), ('partner_applicant', 'tickets.view')
    ) as m(role_code, perm_code)
    join roles r on r.company_id = v_company and r.code = m.role_code and r.deleted_at is null
    join permissions p on p.code = m.perm_code
  on conflict (role_id, permission_id) do nothing;
end $$;
commit;
select r.code, count(rp.permission_id) as permissions
  from roles r left join role_permissions rp on rp.role_id = r.id
 where r.deleted_at is null group by r.code order by r.code;
