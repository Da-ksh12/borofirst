-- One-off: provision the system_admin test account.
--
-- No user held the `system_admin` role — not even a `public.users` row
-- existed for it. Every prior test, including all 35 Stabilization Sprint
-- logins, used `super_admin` (143 permissions) or a department role. This is
-- the actual "Admin, not Super Admin" persona the diagnostic calls for
-- (36 permissions), and it did not exist. Created here identically to the
-- other 35: same tables, same constraints, no shortcut.
\set ON_ERROR_STOP on
begin;

insert into users (id, principal_type, full_name, email, status, must_change_password)
values (gen_random_uuid(), 'employee', 'System Administrator', 'admin@borofirst.test', 'active', true)
returning id \gset u_

insert into employees (id, user_id, company_id, employee_code, department_id, designation_id, org_unit_id, employment_type, status, joined_on)
values (
  gen_random_uuid(), :'u_id', '6791a13f-3eec-4223-be4a-c6c0b6f613f5',
  'EMP-SYSADMIN', '1df76b14-0cdc-42e4-abb8-b66133e44903',
  '445f3523-b2a4-4cb3-8ba0-6ef4feb8a659', 'cdd8db40-61bb-4694-b4dd-167489136bd9',
  'permanent', 'confirmed', current_date
);

insert into user_roles (id, user_id, role_id, org_unit_id)
select gen_random_uuid(), :'u_id', r.id, 'cdd8db40-61bb-4694-b4dd-167489136bd9'
  from roles r where r.code = 'system_admin';

commit;

select u.id, u.email, r.code, count(rp.permission_id) as permission_count
  from users u
  join user_roles ur on ur.user_id = u.id
  join roles r on r.id = ur.role_id
  join role_permissions rp on rp.role_id = r.id
 where u.email = 'admin@borofirst.test'
 group by u.id, u.email, r.code;
