-- BOROFIRST: hiring requests go to whoever must review them. Safe to run again.

-- 0089 — A hiring request goes to whoever actually has to review it.
--
-- It used to go to "RSM review" every time, even with no RSM in the company.
-- Now:  RSM, if an active one covers the branch → else NSM, if one covers it
--       → else Head Office. A level is also skipped when the person asking is
--       already at or above it. The same applies to candidate selections.
-- Safe to run more than once.

create or replace function public.hr_has_reviewer(p_role text, p_org uuid, p_not_user uuid)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (
    select 1
      from users u
      join user_roles ur on ur.user_id = u.id
      join roles r on r.id = ur.role_id
      join employees e on e.user_id = u.id and e.deleted_at is null
      join org_unit_closure c on c.ancestor_id = e.org_unit_id and c.descendant_id = p_org
     where r.code = p_role and r.is_active and r.deleted_at is null
       and u.status = 'active' and u.deleted_at is null
       and ur.valid_from <= now() and (ur.valid_until is null or ur.valid_until > now())
       and u.id is distinct from p_not_user
  )
$$;

-- 0 = branch level, 1 = RSM, 2 = NSM or Head Office
create or replace function public.hr_user_level(p_user uuid)
returns int language sql stable security definer set search_path = pg_catalog, public as $$
  select coalesce(max(case
           when r.code in ('super_admin', 'nsm') then 2
           when exists (select 1 from role_permissions rp join permissions p on p.id = rp.permission_id
                         where rp.role_id = r.id and p.code = 'hr_recruit.approve') then 2
           when r.code = 'rsm' then 1
           else 0 end), 0)
    from user_roles ur join roles r on r.id = ur.role_id
   where ur.user_id = p_user and r.is_active and r.deleted_at is null
     and ur.valid_from <= now() and (ur.valid_until is null or ur.valid_until > now())
$$;

create or replace function public.hr_next_reviewer(p_after int, p_org uuid, p_requester uuid)
returns text language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  if p_after < 1 and hr_has_reviewer('rsm', p_org, p_requester) then return 'rsm'; end if;
  if p_after < 2 and hr_has_reviewer('nsm', p_org, p_requester) then return 'nsm'; end if;
  return 'head_office';
end $$;

-- Internal helpers: only the functions below call them.
revoke execute on function public.hr_has_reviewer(text, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.hr_user_level(uuid) from public, anon, authenticated;
revoke execute on function public.hr_next_reviewer(int, uuid, uuid) from public, anon, authenticated;

create or replace function public.hr_notify_request(p_status text, p_id uuid, p_text text)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if p_status = 'under_rsm_review' then
    perform onb_notify_role('rsm', 'Manpower request awaiting review', p_text, '/hr/recruitment', p_id);
  elsif p_status = 'under_nsm_review' then
    perform onb_notify_role('nsm', 'Manpower request awaiting review', p_text, '/hr/recruitment', p_id);
  elsif p_status = 'pending_head_office' then
    perform onb_notify_permission('hr_recruit', 'approve', 'Manpower request awaiting approval', p_text, '/hr/recruitment', p_id);
  end if;
end $$;
revoke execute on function public.hr_notify_request(text, uuid, text) from public, anon, authenticated;

create or replace function public.hr_request_create(
  p_org_unit uuid, p_role text, p_headcount int, p_reason text, p_joining date,
  p_employment_type text, p_compensation text, p_justification text, p_submit boolean default true
) returns uuid
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_user uuid := hr_require_actor();
  v_company uuid;
  v_id uuid;
  v_status text := 'draft';
begin
  if not (is_super_admin() or has_permission('hr_recruit', 'create')) then
    raise exception 'Only a branch manager can raise a manpower request' using errcode = '42501';
  end if;
  if not is_super_admin() and not hr_in_scope(p_org_unit) then
    raise exception 'You can only raise requests for your own branch' using errcode = '42501';
  end if;
  if p_org_unit is null then raise exception 'Choose the branch' using errcode = '22023'; end if;
  if coalesce(trim(p_justification), '') = '' then
    raise exception 'Give the business justification' using errcode = '22023';
  end if;
  select id into v_company from companies where deleted_at is null order by created_at limit 1;

  if p_submit then
    v_status := case hr_next_reviewer(hr_user_level(v_user), p_org_unit, v_user)
      when 'rsm' then 'under_rsm_review' when 'nsm' then 'under_nsm_review' else 'pending_head_office' end;
  end if;

  insert into hr_manpower_requests (
    company_id, request_code, org_unit_id, role_type, headcount, reason, proposed_joining_date,
    employment_type, proposed_compensation, justification, reporting_manager_user_id, requested_by, status
  ) values (
    v_company, onb_next_number('hr_manpower_request', 'MPR/' || to_char(now(), 'YYYY') || '/', 4, 0, to_char(now(), 'YYYY')),
    p_org_unit, p_role, p_headcount, p_reason, p_joining,
    coalesce(nullif(p_employment_type, ''), 'full_time'), p_compensation, p_justification, v_user, v_user, v_status
  ) returning id into v_id;

  perform hr_log('request', v_id, case when p_submit then 'submitted' else 'drafted' end, null, v_status, p_justification);
  perform hr_notify_request(v_status, v_id, 'A new ' || p_role || ' request is waiting.');
  return v_id;
end $$;

create or replace function public.hr_request_submit(p_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_user uuid := hr_require_actor(); r hr_manpower_requests; v_to text;
begin
  r := hr_load_request(p_id);
  if r.requested_by <> v_user and not is_super_admin() then
    raise exception 'Only the requester can submit this request' using errcode = '42501';
  end if;
  if r.status not in ('draft','returned') then
    raise exception 'This request has already been submitted' using errcode = '22023';
  end if;
  v_to := case hr_next_reviewer(hr_user_level(r.requested_by), r.org_unit_id, r.requested_by)
    when 'rsm' then 'under_rsm_review' when 'nsm' then 'under_nsm_review' else 'pending_head_office' end;
  update hr_manpower_requests set status = v_to, updated_at = now() where id = p_id;
  perform hr_log('request', p_id, 'submitted', r.status, v_to, null);
  perform hr_notify_request(v_to, p_id, 'A ' || r.role_type || ' request is waiting.');
end $$;

create or replace function public.hr_request_decide(
  p_id uuid, p_decision text, p_remarks text,
  p_headcount int default null, p_compensation text default null, p_expires date default null
) returns text
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_user uuid := hr_require_actor();
  r hr_manpower_requests;
  v_to text;
  v_ok boolean;
begin
  if p_decision not in ('recommend','approve','return','reject') then
    raise exception 'Invalid decision' using errcode = '22023';
  end if;
  if coalesce(trim(p_remarks), '') = '' then
    raise exception 'Remarks are required for every decision' using errcode = '22023';
  end if;
  r := hr_load_request(p_id);

  v_ok := case r.status
    when 'under_rsm_review' then is_super_admin() or (onb_has_role('rsm') and hr_in_scope(r.org_unit_id))
    when 'under_nsm_review' then is_super_admin() or (onb_has_role('nsm') and hr_in_scope(r.org_unit_id))
    when 'pending_head_office' then hr_is_approver()
    else false end;
  if not v_ok then
    raise exception 'You cannot decide this request at its current stage' using errcode = '42501';
  end if;

  if p_decision = 'approve' and r.status <> 'pending_head_office' then
    raise exception 'Only Head Office approves — recommend instead' using errcode = '42501';
  end if;
  if p_decision = 'recommend' and r.status = 'pending_head_office' then
    raise exception 'Head Office approves rather than recommends' using errcode = '22023';
  end if;

  if p_decision = 'return' then v_to := 'returned';
  elsif p_decision = 'reject' then v_to := 'rejected';
  elsif p_decision = 'recommend' then
    v_to := case when r.status = 'under_rsm_review' and hr_has_reviewer('nsm', r.org_unit_id, r.requested_by)
                 then 'under_nsm_review' else 'pending_head_office' end;
  else v_to := 'approved';
    if p_expires is not null and p_expires < current_date then
      raise exception 'The vacancy expiry date is in the past' using errcode = '22023';
    end if;
    if coalesce(p_headcount, r.headcount) < 1 or coalesce(p_headcount, r.headcount) > r.headcount then
      raise exception 'Approved headcount must be between 1 and the requested %', r.headcount using errcode = '22023';
    end if;
  end if;

  update hr_manpower_requests
     set status = v_to, last_remarks = p_remarks, updated_at = now(),
         approved_headcount = case when v_to = 'approved' then coalesce(p_headcount, r.headcount) else approved_headcount end,
         approved_compensation = case when v_to = 'approved' then coalesce(nullif(trim(p_compensation), ''), r.proposed_compensation) else approved_compensation end,
         vacancy_expires_on = case when v_to = 'approved' then coalesce(p_expires, current_date + 90) else vacancy_expires_on end,
         approved_by = case when v_to = 'approved' then v_user else approved_by end,
         approved_at = case when v_to = 'approved' then now() else approved_at end
   where id = p_id;

  perform hr_log('request', p_id, p_decision, r.status, v_to, p_remarks);
  perform onb_notify(r.requested_by, 'Manpower request ' || replace(v_to, '_', ' '), p_remarks, '/hr/recruitment', p_id);
  perform hr_notify_request(v_to, p_id, r.request_code);
  if v_to = 'approved' then
    perform onb_notify_permission('hr_recruit', 'edit', 'Recruitment authorised', r.request_code || ' — vacancy open', '/hr/recruitment', p_id);
  end if;
  return v_to;
end $$;

create or replace function public.hr_selection_recommend(p_id uuid, p_remarks text, p_compensation text default null)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare c hr_candidates; r hr_manpower_requests; v_user uuid := hr_require_actor(); v_to text;
begin
  c := hr_load_candidate(p_id);
  r := hr_load_request(c.request_id);
  if not (hr_is_hr() or (has_permission('hr_recruit', 'create') and hr_in_scope(r.org_unit_id))) then
    raise exception 'Only the branch manager can recommend a selection' using errcode = '42501';
  end if;
  if c.status <> 'shortlisted' then raise exception 'Only shortlisted candidates can be recommended' using errcode = '22023'; end if;
  if not hr_vacancy_open(c.request_id) then raise exception 'The vacancy is no longer open' using errcode = '22023'; end if;
  if coalesce(trim(p_remarks), '') = '' then raise exception 'Explain your recommendation' using errcode = '22023'; end if;
  update hr_candidates set proposed_compensation = coalesce(nullif(trim(p_compensation), ''), r.approved_compensation),
         recommended_by = v_user where id = p_id;
  v_to := case hr_next_reviewer(hr_user_level(v_user), r.org_unit_id, v_user)
    when 'rsm' then 'selection_rsm' when 'nsm' then 'selection_nsm' else 'selection_head_office' end;
  perform hr_cand_move(c, v_to, 'selection_recommended', p_remarks);
  if v_to = 'selection_head_office' then
    perform onb_notify_permission('hr_recruit', 'approve', 'Candidate selection awaiting approval', c.full_name || ' — ' || r.request_code, '/hr/recruitment', p_id);
  else
    perform onb_notify_role(replace(v_to, 'selection_', ''), 'Candidate selection awaiting review', c.full_name || ' — ' || r.request_code, '/hr/recruitment', p_id);
  end if;
end $$;

create or replace function public.hr_selection_decide(
  p_id uuid, p_decision text, p_remarks text,
  p_compensation text default null, p_joining date default null
) returns text language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  c hr_candidates; r hr_manpower_requests; v_to text; v_ok boolean; v_user uuid := hr_require_actor();
begin
  if p_decision not in ('recommend','approve','return','reject') then raise exception 'Invalid decision' using errcode = '22023'; end if;
  if coalesce(trim(p_remarks), '') = '' then raise exception 'Remarks are required' using errcode = '22023'; end if;
  c := hr_load_candidate(p_id);
  r := hr_load_request(c.request_id);

  v_ok := case c.status
    when 'selection_rsm' then is_super_admin() or (onb_has_role('rsm') and hr_in_scope(r.org_unit_id))
    when 'selection_nsm' then is_super_admin() or (onb_has_role('nsm') and hr_in_scope(r.org_unit_id))
    when 'selection_head_office' then hr_is_approver()
    else false end;
  if not v_ok then raise exception 'You cannot decide this selection at its current stage' using errcode = '42501'; end if;
  if p_decision = 'approve' and c.status <> 'selection_head_office' then
    raise exception 'Only Head Office confirms the selection — recommend instead' using errcode = '42501';
  end if;
  if p_decision = 'recommend' and c.status = 'selection_head_office' then
    raise exception 'Head Office approves rather than recommends' using errcode = '22023';
  end if;

  if p_decision = 'reject' then
    v_to := 'rejected';
    update hr_candidates set rejection_reason = p_remarks where id = p_id;
  elsif p_decision = 'return' then v_to := 'shortlisted';
  elsif p_decision = 'recommend' then
    v_to := case when c.status = 'selection_rsm' and hr_has_reviewer('nsm', r.org_unit_id, c.recommended_by)
                 then 'selection_nsm' else 'selection_head_office' end;
  else
    v_to := 'verification';
    if not hr_vacancy_open(c.request_id) then
      raise exception 'The vacancy is no longer open (expired or fully filled)' using errcode = '22023';
    end if;
    if coalesce(nullif(trim(p_compensation), ''), c.proposed_compensation, r.approved_compensation) is null then
      raise exception 'Confirm the approved compensation before the offer' using errcode = '22023';
    end if;
    update hr_candidates
       set approved_compensation = coalesce(nullif(trim(p_compensation), ''), c.proposed_compensation, r.approved_compensation),
           approved_joining_date = coalesce(p_joining, r.proposed_joining_date),
           selection_approved_by = v_user, selection_approved_at = now(),
           verification = '{}'::jsonb
     where id = p_id;
  end if;
  perform hr_cand_move(c, v_to, 'selection_' || p_decision, p_remarks);
  if v_to = 'selection_nsm' then
    perform onb_notify_role('nsm', 'Candidate selection awaiting review', c.full_name, '/hr/recruitment', p_id);
  elsif v_to = 'selection_head_office' then
    perform onb_notify_permission('hr_recruit', 'approve', 'Candidate selection awaiting approval', c.full_name, '/hr/recruitment', p_id);
  elsif v_to = 'verification' then
    perform onb_notify_permission('hr_recruit', 'edit', 'Selection approved — start verification', c.full_name, '/hr/recruitment', p_id);
  end if;
  return v_to;
end $$;

-- ── Anything already waiting for a reviewer who does not exist moves on ──────
with moved as (
  update hr_manpower_requests q
     set status = case when q.status = 'under_rsm_review' and hr_has_reviewer('nsm', q.org_unit_id, q.requested_by)
                       then 'under_nsm_review' else 'pending_head_office' end,
         updated_at = now()
   where (q.status = 'under_rsm_review' and not hr_has_reviewer('rsm', q.org_unit_id, q.requested_by))
      or (q.status = 'under_nsm_review' and not hr_has_reviewer('nsm', q.org_unit_id, q.requested_by))
  returning q.id, q.status
)
insert into hr_events (entity_type, entity_id, actor_name, action, to_status, remarks)
select 'request', id, 'System', 'rerouted', status, 'No reviewer at the earlier level' from moved;

with moved as (
  update hr_candidates c
     set status = case when c.status = 'selection_rsm' and hr_has_reviewer('nsm', q.org_unit_id, c.recommended_by)
                       then 'selection_nsm' else 'selection_head_office' end,
         updated_at = now()
    from hr_manpower_requests q
   where q.id = c.request_id
     and ((c.status = 'selection_rsm' and not hr_has_reviewer('rsm', q.org_unit_id, c.recommended_by))
       or (c.status = 'selection_nsm' and not hr_has_reviewer('nsm', q.org_unit_id, c.recommended_by)))
  returning c.id, c.status
)
insert into hr_events (entity_type, entity_id, actor_name, action, to_status, remarks)
select 'candidate', id, 'System', 'rerouted', status, 'No reviewer at the earlier level' from moved;

notify pgrst, 'reload schema';
