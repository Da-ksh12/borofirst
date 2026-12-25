-- Where a hiring request goes in each situation. Run on a local test copy with
-- the standard seeded users; everything is rolled back.
--   psql -d bf_qa -f database/tests/hiring_routing_test.sql
begin;

create or replace function pg_temp.act(p_email text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', (select auth_user_id::text from users where email = p_email), true);
end $$;

create or replace function pg_temp.ask(p_email text) returns uuid language plpgsql as $$
begin
  perform pg_temp.act(p_email);
  return hr_request_create((select id from org_units where name = 'Indore Branch'), 'rm', 1, 'new_business', null, 'full_time', '25000', 'Routing test', true);
end $$;

create or replace function pg_temp.at(p_id uuid) returns text language sql as $$ select status from hr_manpower_requests where id = p_id $$;

create or replace function pg_temp.check(p_what text, p_got text, p_want text) returns void language plpgsql as $$
begin
  raise notice '% | % → % (expected %)', case when p_got = p_want then 'PASS' else 'FAIL' end, p_what, p_got, p_want;
end $$;

do $$
declare a uuid; c uuid;
begin
  a := pg_temp.ask('branch.indore@borofirst.test');
  perform pg_temp.check('branch manager, RSM and NSM exist', pg_temp.at(a), 'under_rsm_review');

  perform pg_temp.act('rsm@borofirst.test');
  perform hr_request_decide(a, 'recommend', 'ok');
  perform pg_temp.check('RSM recommends, NSM exists', pg_temp.at(a), 'under_nsm_review');

  a := pg_temp.ask('superadmin@borofirst.test');
  perform pg_temp.check('Super Admin asks', pg_temp.at(a), 'pending_head_office');

  -- no RSM
  update users set status = 'inactive' where email = 'rsm@borofirst.test';
  a := pg_temp.ask('branch.indore@borofirst.test');
  perform pg_temp.check('no RSM, NSM exists', pg_temp.at(a), 'under_nsm_review');

  -- neither
  update users set status = 'inactive' where email = 'nsm@borofirst.test';
  a := pg_temp.ask('branch.indore@borofirst.test');
  perform pg_temp.check('no RSM and no NSM', pg_temp.at(a), 'pending_head_office');

  perform pg_temp.act('superadmin@borofirst.test');
  perform hr_request_decide(a, 'approve', 'ok', 1);
  perform pg_temp.check('Head Office approves in one step', pg_temp.at(a), 'approved');

  -- candidate selection follows the same rule
  c := hr_candidate_create(a, 'Routing Candidate', '9812300000', null, 'referral', '{}'::jsonb, '{}'::jsonb);
  update hr_candidates set status = 'shortlisted' where id = c;
  perform hr_selection_recommend(c, 'good fit');
  perform pg_temp.check('selection with no RSM or NSM', (select status from hr_candidates where id = c), 'selection_head_office');

  update users set status = 'active' where email in ('rsm@borofirst.test', 'nsm@borofirst.test');
  update hr_candidates set status = 'shortlisted' where id = c;
  perform pg_temp.act('branch.indore@borofirst.test');
  perform hr_selection_recommend(c, 'good fit');
  perform pg_temp.check('selection by branch manager with an RSM', (select status from hr_candidates where id = c), 'selection_rsm');

  -- RSM only: their recommendation goes straight to Head Office
  update users set status = 'inactive' where email = 'nsm@borofirst.test';
  a := pg_temp.ask('branch.indore@borofirst.test');
  perform pg_temp.act('rsm@borofirst.test');
  perform hr_request_decide(a, 'recommend', 'ok');
  perform pg_temp.check('RSM recommends, no NSM', pg_temp.at(a), 'pending_head_office');
end $$;

rollback;
