-- ═══════════════════════════════════════════════════════════════════════════
-- BUSINESS ENGINE TEST SUITE — Phase 06
--   psql -d <db> -v ON_ERROR_STOP=1 -f database/tests/engine_test.sql
-- Any failed assertion raises and aborts.
-- ═══════════════════════════════════════════════════════════════════════════

set client_min_messages = notice;

-- Link seeded users to auth identities so auth.uid() resolves.
do $$
declare u record; v_auth uuid;
begin
  for u in select id, email from users where email like '%@borofirst.test' and auth_user_id is null
  loop
    v_auth := gen_random_uuid();
    insert into auth.users (id, email) values (v_auth, u.email) on conflict do nothing;
    update users set auth_user_id = v_auth where id = u.id;
  end loop;
end
$$;

create or replace function t_as(p_email text) returns void language plpgsql as $$
declare v uuid;
begin
  select auth_user_id into v from users where email = p_email;
  perform set_config('request.jwt.claim.sub', v::text, true);
  perform set_config('app.current_user_id',
    (select id::text from users where email = p_email), true);
end;
$$;

-- A stable entity id to hang engine tests off, so we never touch a real module.
create table if not exists _engine_test_fixture (
  id uuid primary key default gen_random_uuid(),
  label text
);

-- ═══════════════════════════════════════════════════════════════════════════
-- E1 — emit_event writes the outbox and fans out to subscriptions
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_ent uuid; v_ev uuid; n_ev int; n_del int;
begin
  perform t_as('rm1@borofirst.test');
  insert into _engine_test_fixture (label) values ('E1') returning id into v_ent;

  v_ev := emit_event('lead.created', 'lead', v_ent,
                     jsonb_build_object('source', 'Website'));

  select count(*) into n_ev  from domain_events where event_id = v_ev;
  select count(*) into n_del from event_deliveries
   where domain_event_id = (select id from domain_events where event_id = v_ev);

  if n_ev <> 1 then raise exception 'FAIL E1: event not written'; end if;
  if n_del < 1 then raise exception 'FAIL E1: no deliveries fanned out'; end if;

  -- Actor and org context must be captured automatically.
  if not exists (select 1 from domain_events
                 where event_id = v_ev and actor_user_id is not null) then
    raise exception 'FAIL E1: actor not captured';
  end if;

  raise notice 'PASS E1  emit_event: 1 event, % deliveries, actor captured', n_del;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- E2 — Idempotency key prevents duplicate events
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_ent uuid; a uuid; b uuid; n int;
begin
  perform t_as('rm1@borofirst.test');
  insert into _engine_test_fixture (label) values ('E2') returning id into v_ent;

  a := emit_event('lead.created','lead',v_ent,'{}'::jsonb,null,null,null,null,null,'idem-key-1');
  b := emit_event('lead.created','lead',v_ent,'{}'::jsonb,null,null,null,null,null,'idem-key-1');

  if a <> b then raise exception 'FAIL E2: idempotency key produced two events'; end if;

  select count(*) into n from domain_events
   where event_code='lead.created' and idempotency_key='idem-key-1';
  if n <> 1 then raise exception 'FAIL E2: % rows for one idempotency key', n; end if;

  raise notice 'PASS E2  idempotency key collapses retries to one event';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- E3 — Unknown event type fails loudly
-- ═══════════════════════════════════════════════════════════════════════════
do $$
begin
  perform t_as('rm1@borofirst.test');
  begin
    perform emit_event('nonsense.happened', 'lead', gen_random_uuid());
    raise exception 'FAIL E3: unregistered event type was accepted';
  exception when no_data_found then
    raise notice 'PASS E3  unregistered event type rejected';
  end;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- E4 — Timeline written synchronously, template rendered
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_ent uuid; v_title text; n int;
begin
  perform t_as('rm1@borofirst.test');
  insert into _engine_test_fixture (label) values ('E4') returning id into v_ent;

  perform emit_event('lead.created','lead',v_ent,
                     jsonb_build_object('source','Partner Referral'));

  select count(*) into n from timeline_entries
   where entity_type='lead' and entity_id=v_ent;
  if n <> 1 then raise exception 'FAIL E4: expected 1 timeline entry, got %', n; end if;

  select title into v_title from timeline_entries
   where entity_type='lead' and entity_id=v_ent;
  if v_title <> 'Lead created from Partner Referral' then
    raise exception 'FAIL E4: template not rendered, got "%"', v_title;
  end if;

  -- Actor denormalised so the timeline renders without joins.
  if not exists (select 1 from timeline_entries
                 where entity_id=v_ent and actor_name is not null) then
    raise exception 'FAIL E4: actor_name not denormalised';
  end if;

  -- An event flagged writes_timeline=false must NOT create an entry.
  perform emit_event('iam.user_login','user',v_ent);
  select count(*) into n from timeline_entries where entity_id=v_ent;
  if n <> 1 then raise exception 'FAIL E4: non-timeline event created an entry'; end if;

  raise notice 'PASS E4  timeline written synchronously; template rendered; opt-out honoured';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- E5 — Workflow start and advance
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_ent uuid; v_inst uuid; v_res jsonb; v_state jsonb;
begin
  perform t_as('superadmin@borofirst.test');
  insert into _engine_test_fixture (label) values ('E5') returning id into v_ent;

  v_inst := start_workflow('application', v_ent, 'ENGINE_REFERENCE');
  if v_inst is null then raise exception 'FAIL E5: no instance returned'; end if;

  v_state := current_workflow_state('application', v_ent);
  if v_state ->> 'stage_code' <> 'intake' then
    raise exception 'FAIL E5: expected intake, got %', v_state ->> 'stage_code';
  end if;

  -- An SLA clock must have opened for the initial stage.
  if not exists (select 1 from sla_trackers
                 where entity_id = v_ent and completed_at is null) then
    raise exception 'FAIL E5: no SLA tracker opened';
  end if;

  v_res := advance_workflow(v_inst, 'review_a', 'forward', 'Moving on');
  if not (v_res ->> 'advanced')::boolean then
    raise exception 'FAIL E5: advance reported not advanced';
  end if;

  v_state := current_workflow_state('application', v_ent);
  if v_state ->> 'stage_code' <> 'review_a' then
    raise exception 'FAIL E5: expected review_a, got %', v_state ->> 'stage_code';
  end if;

  -- History must record both movements.
  if (select count(*) from workflow_history where workflow_instance_id = v_inst) < 2 then
    raise exception 'FAIL E5: workflow history incomplete';
  end if;

  raise notice 'PASS E5  workflow start -> advance, SLA opened, history recorded';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- E6 — Undeclared transition is refused
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_ent uuid; v_inst uuid;
begin
  perform t_as('superadmin@borofirst.test');
  insert into _engine_test_fixture (label) values ('E6') returning id into v_ent;
  v_inst := start_workflow('application', v_ent, 'ENGINE_REFERENCE');

  -- intake -> complete is not declared; only intake -> review_a/review_b is.
  begin
    perform advance_workflow(v_inst, 'complete', 'forward');
    raise exception 'FAIL E6: undeclared transition was allowed';
  exception when others then
    if sqlstate = 'P0001' and sqlerrm like 'FAIL E6%' then raise; end if;
    raise notice 'PASS E6  undeclared transition refused (state machine holds)';
  end;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- E7 — Parallel group waits for every sibling
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_ent uuid; v_inst uuid; v_res jsonb; v_state jsonb;
begin
  perform t_as('superadmin@borofirst.test');
  insert into _engine_test_fixture (label) values ('E7') returning id into v_ent;
  v_inst := start_workflow('application', v_ent, 'ENGINE_REFERENCE');

  perform advance_workflow(v_inst, 'review_a', 'forward');

  -- review_a is in parallel group dual_review with review_b, so completing A
  -- alone must NOT move the instance to complete.
  v_res := advance_workflow(v_inst, 'complete', 'forward', 'A done');

  if (v_res ->> 'advanced')::boolean then
    raise exception 'FAIL E7: parallel group advanced with one sibling outstanding';
  end if;
  if v_res ->> 'reason' <> 'awaiting_parallel_siblings' then
    raise exception 'FAIL E7: unexpected reason %', v_res ->> 'reason';
  end if;

  v_state := current_workflow_state('application', v_ent);
  if v_state ->> 'stage_code' <> 'review_a' then
    raise exception 'FAIL E7: stage moved despite incomplete parallel group';
  end if;

  raise notice 'PASS E7  parallel group holds until all siblings report done';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- E8 — Rollback is privileged and target-validated
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_ent uuid; v_inst uuid;
begin
  perform t_as('superadmin@borofirst.test');
  insert into _engine_test_fixture (label) values ('E8') returning id into v_ent;
  v_inst := start_workflow('application', v_ent, 'ENGINE_REFERENCE');
  perform advance_workflow(v_inst, 'review_a', 'forward');

  -- Reason is mandatory.
  begin
    perform rollback_workflow(v_inst, 'intake', null);
    raise exception 'FAIL E8: rollback without a reason was accepted';
  exception when check_violation then null;
  end;

  -- Cannot roll back to a stage never occupied.
  begin
    perform rollback_workflow(v_inst, 'review_b', 'testing');
    raise exception 'FAIL E8: rollback to an unvisited stage was accepted';
  exception when others then
    if sqlerrm like 'FAIL E8%' then raise; end if;
  end;

  -- Valid rollback by a privileged user.
  perform rollback_workflow(v_inst, 'intake', 'Corrected a mis-routed file');
  if (current_workflow_state('application', v_ent) ->> 'stage_code') <> 'intake' then
    raise exception 'FAIL E8: rollback did not move the instance';
  end if;

  -- An unprivileged user must be refused.
  perform t_as('telecaller@borofirst.test');
  begin
    perform rollback_workflow(v_inst, 'intake', 'should fail');
    raise exception 'FAIL E8: unprivileged rollback was allowed';
  exception when insufficient_privilege then
    raise notice 'PASS E8  rollback: reason required, target validated, privilege enforced';
  end;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- E9 — Status engine validates transitions
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_ent uuid; v_res jsonb;
begin
  perform t_as('rm1@borofirst.test');
  insert into _engine_test_fixture (label) values ('E9') returning id into v_ent;

  -- Legal move.
  v_res := validate_status_change('lead', 'new', 'assigned');
  if not (v_res ->> 'allowed')::boolean then
    raise exception 'FAIL E9: new->assigned rejected';
  end if;

  -- Illegal move.
  v_res := validate_status_change('lead', 'new', 'disbursed');
  if (v_res ->> 'allowed')::boolean then
    raise exception 'FAIL E9: new->disbursed was allowed';
  end if;
  if v_res ->> 'error_code' <> 'INVALID_STATUS_TRANSITION' then
    raise exception 'FAIL E9: wrong error code %', v_res ->> 'error_code';
  end if;

  -- Reason enforcement.
  v_res := validate_status_change('lead', 'contacted', 'lost');
  if (v_res ->> 'allowed')::boolean then
    raise exception 'FAIL E9: lost without a reason was allowed';
  end if;
  v_res := validate_status_change('lead', 'contacted', 'lost', '{}'::jsonb, 'Not interested');
  if not (v_res ->> 'allowed')::boolean then
    raise exception 'FAIL E9: lost WITH a reason was rejected';
  end if;

  -- change_status writes history.
  perform change_status('lead','lead',v_ent,'new','assigned',null,null,'{}'::jsonb,'lead.assigned');
  if not exists (select 1 from status_history
                 where entity_id = v_ent and to_status = 'assigned') then
    raise exception 'FAIL E9: status history not written';
  end if;

  raise notice 'PASS E9  status engine: legal/illegal/reason-required all enforced';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- E10 — Assignment: one active owner, history preserved
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_ent uuid; v_rm1 uuid; v_rm2 uuid; a1 uuid; a2 uuid; n int;
begin
  perform t_as('superadmin@borofirst.test');
  insert into _engine_test_fixture (label) values ('E10') returning id into v_ent;

  select e.id into v_rm1 from employees e join users u on u.id=e.user_id
   where u.email='rm1@borofirst.test';
  select e.id into v_rm2 from employees e join users u on u.id=e.user_id
   where u.email='rm2@borofirst.test';

  a1 := assign_entity('lead', v_ent, v_rm1);
  a2 := assign_entity('lead', v_ent, v_rm2, null, null, 'reassignment', 'Territory change');

  select count(*) into n from assignments
   where entity_type='lead' and entity_id=v_ent and released_at is null;
  if n <> 1 then raise exception 'FAIL E10: % active assignments (expected 1)', n; end if;

  select count(*) into n from assignments where entity_type='lead' and entity_id=v_ent;
  if n <> 2 then raise exception 'FAIL E10: history lost, % rows', n; end if;

  if not exists (select 1 from assignments
                 where id = a2 and assigned_from_employee_id = v_rm1) then
    raise exception 'FAIL E10: reassignment did not record the previous owner';
  end if;

  -- Re-assigning to the same person is a no-op, not a new row.
  if assign_entity('lead', v_ent, v_rm2) <> a2 then
    raise exception 'FAIL E10: idempotent reassignment created a new row';
  end if;

  raise notice 'PASS E10 assignment: single active owner, full history, idempotent';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- E11 — Tasks: create, assign, complete, ownership enforced
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_ent uuid; v_task uuid; v_rm1 uuid;
begin
  perform t_as('superadmin@borofirst.test');
  insert into _engine_test_fixture (label) values ('E11') returning id into v_ent;

  select e.id into v_rm1 from employees e join users u on u.id=e.user_id
   where u.email='rm1@borofirst.test';

  v_task := create_task('Collect PAN card', 'collect_document',
                        'Customer must supply PAN', 'lead', v_ent, v_rm1);

  if not exists (select 1 from assignments
                 where entity_type='task' and entity_id=v_task
                   and assigned_to_employee_id=v_rm1 and released_at is null) then
    raise exception 'FAIL E11: task not assigned via the assignment engine';
  end if;

  -- SLA-derived due date from the task type (48 working hours).
  if (select due_at from tasks where id=v_task) is null then
    raise exception 'FAIL E11: due date not derived from task type SLA';
  end if;

  -- Someone unrelated must not be able to complete it.
  perform t_as('telecaller@borofirst.test');
  begin
    perform complete_task(v_task, 'sneaky');
    raise exception 'FAIL E11: non-assignee completed the task';
  exception when insufficient_privilege then null;
  end;

  -- The assignee can.
  perform t_as('rm1@borofirst.test');
  perform complete_task(v_task, 'Collected');

  if (select status from tasks where id=v_task) <> 'completed' then
    raise exception 'FAIL E11: task not marked completed';
  end if;
  if exists (select 1 from assignments
             where entity_type='task' and entity_id=v_task and released_at is null) then
    raise exception 'FAIL E11: assignment not released on completion';
  end if;

  raise notice 'PASS E11 tasks: created, SLA due date, ownership enforced, assignment released';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- E12 — Approval: sequential multi-level, self-approval blocked
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_company uuid; v_ent uuid; v_req uuid; v_res jsonb;
  v_role_cm uuid; v_role_hc uuid;
begin
  perform t_as('superadmin@borofirst.test');
  select id into v_company from companies where deleted_at is null order by created_at limit 1;
  insert into _engine_test_fixture (label) values ('E12') returning id into v_ent;

  select id into v_role_cm from roles where code='credit_manager';
  select id into v_role_hc from roles where code='head_credit';

  -- Two-level ladder for a test activity.
  insert into approval_matrix (company_id, activity, level, min_amount, max_amount, role_id)
  values (v_company, 'credit_decision', 1, 0, 10000000, v_role_cm),
         (v_company, 'credit_decision', 2, 0, 10000000, v_role_hc)
  on conflict do nothing;

  -- Requested by an RM so neither approver is the requester.
  perform t_as('rm1@borofirst.test');
  v_req := request_approval('credit_decision','application',v_ent,5000000,'sequential','TEST-APP');

  if (select total_steps from approval_requests where id=v_req) <> 2 then
    raise exception 'FAIL E12: expected 2 steps';
  end if;

  -- Only step 1 is open in sequential mode.
  if (select count(*) from approval_steps
      where approval_request_id=v_req and is_active) <> 1 then
    raise exception 'FAIL E12: more than one step active in sequential mode';
  end if;

  -- The requester may not approve their own request.
  begin
    perform decide_approval(v_req, 'approved', 'self');
    raise exception 'FAIL E12: self-approval was allowed';
  exception when insufficient_privilege then null;
  end;

  -- Level 1.
  perform t_as('credit.mgr@borofirst.test');
  v_res := decide_approval(v_req, 'approved', 'Level 1 ok');
  if (v_res ->> 'final')::boolean then
    raise exception 'FAIL E12: request finalised after level 1';
  end if;

  -- Level 2 completes it.
  perform t_as('head.credit@borofirst.test');
  v_res := decide_approval(v_req, 'approved', 'Level 2 ok');
  if not (v_res ->> 'final')::boolean then
    raise exception 'FAIL E12: request not finalised after level 2';
  end if;
  if (select status from approval_requests where id=v_req) <> 'approved' then
    raise exception 'FAIL E12: request status not approved';
  end if;
  if (select count(*) from approval_decisions where approval_request_id=v_req) <> 2 then
    raise exception 'FAIL E12: decision trail incomplete';
  end if;

  raise notice 'PASS E12 approval: sequential 2-level, self-approval blocked, trail complete';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- E13 — Approval with no configured authority fails loudly
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_ent uuid;
begin
  perform t_as('rm1@borofirst.test');
  insert into _engine_test_fixture (label) values ('E13') returning id into v_ent;

  begin
    perform request_approval('workflow_change','application',v_ent,999999999,'single');
    raise exception 'FAIL E13: approval auto-created with no configured authority';
  exception when no_data_found then
    raise notice 'PASS E13 unconfigured approval authority fails loudly (never auto-approves)';
  end;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- E14 — Comment visibility
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_ent uuid; n int;
begin
  perform t_as('rm1@borofirst.test');
  insert into _engine_test_fixture (label) values ('E14') returning id into v_ent;

  perform post_comment('application', v_ent, 'Internal credit note', 'internal');
  perform post_comment('application', v_ent, 'Please upload your PAN', 'customer');

  -- Staff see both.
  select count(*) into n from get_comments('application', v_ent);
  if n <> 2 then raise exception 'FAIL E14: staff saw % comments (expected 2)', n; end if;

  -- Customer sees only the customer-visible one.
  perform t_as('customer@borofirst.test');
  select count(*) into n from get_comments('application', v_ent);
  if n <> 1 then raise exception 'FAIL E14: customer saw % comments (expected 1)', n; end if;

  if exists (select 1 from get_comments('application', v_ent)
             where visibility = 'internal') then
    raise exception 'FAIL E14: internal note leaked to a customer';
  end if;

  raise notice 'PASS E14 comment visibility: internal notes never reach the customer';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- E15 — Worker: claim, complete, retry with back-off, dead-letter
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_ent uuid; v_ev uuid; v_del bigint; r record; n int;
begin
  perform t_as('rm1@borofirst.test');
  insert into _engine_test_fixture (label) values ('E15') returning id into v_ent;
  v_ev := emit_event('lead.created','lead',v_ent,'{"source":"Test"}'::jsonb);

  -- Claim.
  select delivery_id into v_del from claim_event_deliveries('worker-1', 10) limit 1;
  if v_del is null then raise exception 'FAIL E15: nothing claimed'; end if;

  if (select status from event_deliveries where id=v_del) <> 'running' then
    raise exception 'FAIL E15: claimed delivery not marked running';
  end if;

  -- A second worker must not re-claim a running row.
  select count(*) into n from claim_event_deliveries('worker-2', 10)
   where delivery_id = v_del;
  if n <> 0 then raise exception 'FAIL E15: two workers claimed the same delivery'; end if;

  -- Failure schedules a retry.
  perform complete_event_delivery(v_del, false, null, 'TEST', 'simulated failure');
  select * into r from event_deliveries where id=v_del;
  if r.status <> 'failed' then raise exception 'FAIL E15: not marked failed'; end if;
  if r.next_attempt_at <= now() then
    raise exception 'FAIL E15: retry not backed off';
  end if;

  -- Exhaust the attempts -> dead letter.
  update event_deliveries set attempt_number = max_attempts, next_attempt_at = now()
   where id = v_del;
  perform complete_event_delivery(v_del, false, null, 'TEST', 'final failure');
  if (select status from event_deliveries where id=v_del) <> 'dead' then
    raise exception 'FAIL E15: exhausted delivery not dead-lettered';
  end if;

  -- Replay puts it back in the queue.
  perform replay_event_delivery(v_del);
  if (select status from event_deliveries where id=v_del) <> 'pending' then
    raise exception 'FAIL E15: replay did not requeue';
  end if;

  raise notice 'PASS E15 worker: exclusive claim, back-off retry, dead-letter, replay';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- E16 — Stale worker leases are reclaimed
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_ent uuid; v_del bigint; n int;
begin
  perform t_as('rm1@borofirst.test');
  insert into _engine_test_fixture (label) values ('E16') returning id into v_ent;
  perform emit_event('lead.created','lead',v_ent);

  select delivery_id into v_del from claim_event_deliveries('worker-dead', 1) limit 1;
  update event_deliveries set locked_at = now() - interval '30 minutes' where id = v_del;

  n := reclaim_stale_deliveries(10);
  if n < 1 then raise exception 'FAIL E16: stale delivery not reclaimed'; end if;
  if (select status from event_deliveries where id=v_del) <> 'failed' then
    raise exception 'FAIL E16: reclaimed row not requeued';
  end if;

  raise notice 'PASS E16 stale worker lease reclaimed (% row(s))', n;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- E17 — Business error registry
-- ═══════════════════════════════════════════════════════════════════════════
do $$
begin
  begin
    perform raise_business_error('PERMISSION_DENIED', 'test detail');
    raise exception 'FAIL E17: raise_business_error did not raise';
  exception when insufficient_privilege then null;
  end;

  begin
    perform raise_business_error('NO_SUCH_CODE_AT_ALL');
    raise exception 'FAIL E17: unregistered code was accepted';
  exception when no_data_found then null;
  end;

  if (select count(*) from business_error_codes) < 15 then
    raise exception 'FAIL E17: error registry looks incomplete';
  end if;

  raise notice 'PASS E17 business error registry: codes raise correctly, unknown codes rejected';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- E18 — SLA breach sweep emits events
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_ent uuid; v_inst uuid; n int; n_ev int;
begin
  perform t_as('superadmin@borofirst.test');
  insert into _engine_test_fixture (label) values ('E18') returning id into v_ent;
  v_inst := start_workflow('application', v_ent, 'ENGINE_REFERENCE');

  -- Force the SLA into the past.
  update sla_trackers set target_at = now() - interval '2 hours', warn_at = now() - interval '3 hours'
   where entity_id = v_ent and completed_at is null;

  n := sweep_sla_breaches();
  if n < 1 then raise exception 'FAIL E18: breach not detected'; end if;

  if (select status from sla_trackers where entity_id=v_ent and completed_at is null) <> 'breached' then
    raise exception 'FAIL E18: tracker not marked breached';
  end if;

  select count(*) into n_ev from domain_events
   where event_code='workflow.sla_breached' and entity_id=v_ent;
  if n_ev < 1 then raise exception 'FAIL E18: no breach event emitted'; end if;

  raise notice 'PASS E18 SLA sweep: breach detected, marked and emitted';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- E19 — Document lifecycle emits events and timeline
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_company uuid; v_cat uuid; v_dtype uuid; v_cust uuid; v_doc uuid; n int;
begin
  perform t_as('superadmin@borofirst.test');
  select id into v_company from companies where deleted_at is null order by created_at limit 1;
  select id into v_cust from customers limit 1;

  insert into document_categories (code, name) values ('TEST_CAT','Test category')
  on conflict (code) do nothing;
  select id into v_cat from document_categories where code='TEST_CAT';

  insert into document_types (category_id, code, name) values (v_cat,'TEST_DOC','Test document')
  on conflict (code) do nothing;
  select id into v_dtype from document_types where code='TEST_DOC';

  insert into documents (
    company_id, document_type_id, customer_id, title,
    bucket, object_path, file_name, mime_type, file_size_bytes, status
  ) values (
    v_company, v_dtype, v_cust, 'Test PAN',
    'customer-documents', format('%s/test/%s.pdf', v_cust, gen_random_uuid()),
    'pan.pdf', 'application/pdf', 12345, 'uploaded'
  ) returning id into v_doc;

  select count(*) into n from domain_events
   where entity_type='document' and entity_id=v_doc and event_code='document.uploaded';
  if n <> 1 then raise exception 'FAIL E19: upload event not emitted'; end if;

  update documents set status='approved' where id=v_doc;
  select count(*) into n from domain_events
   where entity_id=v_doc and event_code='document.verified';
  if n <> 1 then raise exception 'FAIL E19: verify event not emitted'; end if;

  select count(*) into n from timeline_entries where entity_id=v_doc;
  if n < 2 then raise exception 'FAIL E19: document timeline incomplete (% entries)', n; end if;

  raise notice 'PASS E19 document lifecycle: upload + verify emitted, timeline built';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- E20 — Every seeded event type is coherent
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare bad text[];
begin
  -- A timeline-writing type must have a template, or the entry renders blank.
  select array_agg(code) into bad
  from event_types
  where writes_timeline and (timeline_template is null or btrim(timeline_template) = '');
  if bad is not null then
    raise exception 'FAIL E20: timeline events without a template: %', bad;
  end if;

  -- Every notification rule must target at least one recipient source.
  -- A rule with none is not an error the database can catch — it simply
  -- produces zero notifications, silently. This assertion is the only thing
  -- that catches it.
  select array_agg(code) into bad
  from notification_rules
  where is_active
    and not notify_actor and not notify_assignee and not notify_assignee_manager
    and not notify_entity_customer and not notify_entity_partner
    and not notify_pending_approvers and not notify_requester
    and notify_department_id is null and notify_role_codes is null
    and notify_user_ids is null and notify_payload_path is null;
  if bad is not null then
    raise exception 'FAIL E20: notification rules with no recipients: %', bad;
  end if;

  raise notice 'PASS E20 engine configuration is coherent';
end
$$;

-- ── Cleanup ────────────────────────────────────────────────────────────────
drop table if exists _engine_test_fixture cascade;

\echo ''
\echo '════════════════════════════════════════════════════'
\echo ' ENGINE TEST SUITE COMPLETE - all assertions passed'
\echo '════════════════════════════════════════════════════'
