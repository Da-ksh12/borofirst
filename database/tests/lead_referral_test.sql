-- LEAD REFERRAL CONTROLS TEST (0080): consent mandatory for partners, duplicates flagged.
set client_min_messages = notice;
create or replace function t_as(p_email text) returns void language plpgsql as $$
declare v uuid; begin select auth_user_id into v from users where email = p_email;
  if v is null then raise exception 'no identity %', p_email; end if;
  perform set_config('request.jwt.claim.sub', v::text, true); end $$;

do $$
declare
  v_company uuid; v_auth uuid := gen_random_uuid(); v_auth2 uuid := gen_random_uuid(); v_u uuid; v_u2 uuid;
  v_role uuid; v_cat uuid; v_src uuid; v_p uuid; v_p2 uuid; v_l1 uuid; v_l2 uuid; v_n int; v_dup boolean; v_of uuid;
begin
  select id into v_company from companies where deleted_at is null order by created_at limit 1;
  select id into v_role from roles where company_id = v_company and code = 'partner';
  select id into v_cat from partner_categories order by code limit 1;
  select id into v_src from lead_sources order by sort_order limit 1;
  if v_src is null then
    insert into lead_sources (code, name, channel_group) values ('T_SRC','Test source','partner') returning id into v_src;
  end if;
  insert into auth.users (id, email, raw_user_meta_data) values (v_auth, 'lr.p1@t.test', '{}'::jsonb), (v_auth2, 'lr.p2@t.test', '{}'::jsonb);
  insert into users (auth_user_id, principal_type, full_name, email, phone, status) values (v_auth,'partner','P One','lr.p1@t.test','9890000001','active') returning id into v_u;
  insert into users (auth_user_id, principal_type, full_name, email, phone, status) values (v_auth2,'partner','P Two','lr.p2@t.test','9890000002','active') returning id into v_u2;
  insert into user_roles (user_id, role_id) values (v_u, v_role), (v_u2, v_role);
  insert into partners (user_id, company_id, category_id, partner_code, full_name, phone, status)
    values (v_u, v_company, v_cat, 'LRP1', 'P One', '9890000001', 'active') returning id into v_p;
  insert into partners (user_id, company_id, category_id, partner_code, full_name, phone, status)
    values (v_u2, v_company, v_cat, 'LRP2', 'P Two', '9890000002', 'active') returning id into v_p2;

  perform t_as('lr.p1@t.test');
  set local role authenticated;
  begin
    insert into leads (first_name, phone, lead_source_id) values ('Cust', '9871111111', v_src);
    reset role; raise exception 'FAIL a partner lead without consent was accepted';
  exception when others then
    reset role;
    if sqlerrm like 'FAIL%' then raise; end if;
    raise notice 'PASS  partner referral without customer consent is refused (%)', left(sqlerrm, 80);
  end;

  perform t_as('lr.p1@t.test');
  set local role authenticated;
  insert into leads (first_name, phone, lead_source_id, consent_confirmed) values ('Cust', '9871111111', v_src, true) returning id into v_l1;
  reset role;
  select is_duplicate into v_dup from leads where id = v_l1;
  if v_dup then raise exception 'FAIL first lead must not be a duplicate'; end if;
  if (select consent_confirmed_at from leads where id = v_l1) is null then raise exception 'FAIL consent timestamp missing'; end if;
  raise notice 'PASS  referral with consent accepted, consent time recorded, not a duplicate';

  -- a different partner submits the same customer
  perform t_as('lr.p2@t.test');
  set local role authenticated;
  insert into leads (first_name, phone, lead_source_id, consent_confirmed) values ('Cust Again', '9871111111', v_src, true) returning id into v_l2;
  reset role;
  select is_duplicate, duplicate_of_lead_id into v_dup, v_of from leads where id = v_l2;
  if not v_dup or v_of <> v_l1 then raise exception 'FAIL duplicate not flagged / not linked to the original lead'; end if;
  if (select partner_id from leads where id = v_l1) <> v_p then raise exception 'FAIL original lead lost its partner attribution'; end if;
  raise notice 'PASS  same customer from another partner is flagged and linked; original keeps attribution';

  -- p2 cannot read p1's lead
  perform t_as('lr.p2@t.test');
  set local role authenticated;
  select count(*) into v_n from leads where id = v_l1;
  reset role;
  if v_n <> 0 then raise exception 'FAIL partner can read another partner''s lead'; end if;
  raise notice 'PASS  partners still cannot read each other''s leads';
  raise notice 'LEAD REFERRAL TEST COMPLETE';
end $$;
