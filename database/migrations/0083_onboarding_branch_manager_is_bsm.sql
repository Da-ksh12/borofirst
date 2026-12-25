-- ═══════════════════════════════════════════════════════════════════════════
-- 0083 — partner onboarding: a Branch Manager IS the BSM reviewer
-- ═══════════════════════════════════════════════════════════════════════════
-- Found while checking the NSM/RSM/BSM routing against the real role data:
-- channel-partner applications are routed to the BSM for the first review
-- (BSM → RSM → NSM → Head Office), but onb_has_role('bsm') matched only the
-- role code 'bsm' ("Business Sales Manager") — a catalog role nobody holds.
-- Every real branch-level manager holds 'branch_manager' ("Branch Sales
-- Manager"), the same organisational position (see 0076 for the identical fix
-- in resolve_sales_hierarchy). Result: no branch manager could see or review a
-- channel-partner application waiting at BSM level, so those applications could
-- only be moved by an Admin reassigning them by hand.
--
-- 'bsm' now matches either code, in both the permission check and the
-- notification fan-out. Other levels (rsm / nsm / zsm) are unchanged.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function onb_has_role(p_code text)
returns boolean
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
      from users u
      join user_roles ur on ur.user_id = u.id
      join roles r on r.id = ur.role_id
     where u.auth_user_id = auth.uid()
       and u.deleted_at is null and u.status = 'active'
       and (r.code = p_code or (p_code = 'bsm' and r.code = 'branch_manager'))
       and r.is_active and r.deleted_at is null
       and ur.valid_from <= now()
       and (ur.valid_until is null or ur.valid_until > now())
  );
$$;

create or replace function onb_notify_role(
  p_role text, p_title text, p_body text, p_url text, p_entity uuid
) returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  r record;
begin
  for r in
    select distinct u.id
      from users u
      join user_roles ur on ur.user_id = u.id
      join roles ro on ro.id = ur.role_id
     where u.deleted_at is null and u.status = 'active'
       and (ro.code = p_role or (p_role = 'bsm' and ro.code = 'branch_manager'))
  loop
    perform onb_notify(r.id, p_title, p_body, p_url, p_entity);
  end loop;
end;
$$;
