-- ═══════════════════════════════════════════════════════════════════════════
-- 0032 — ENGINE SEED
-- Phase 06 · registers the event catalogue, subscriptions, status transitions,
-- notification rules and task types.
-- ═══════════════════════════════════════════════════════════════════════════
-- This is CONFIGURATION, not module implementation. Registering that
-- 'application.credit_approved' exists is not implementing Credit — it is
-- declaring the vocabulary the Credit module will later emit into.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. EVENT TYPE CATALOGUE
-- ═══════════════════════════════════════════════════════════════════════════

insert into event_types (
  code, name, domain, entity_type,
  writes_timeline, timeline_template, timeline_icon, timeline_severity,
  is_broadcast
) values
  -- ── Lead ────────────────────────────────────────────────────────────────
  ('lead.created',        'Lead created',        'lead','lead', true,  'Lead created from {source}',            'Target',      'info',    true),
  ('lead.assigned',       'Lead assigned',       'lead','lead', true,  'Assigned to {assignee_name}',           'UserCheck',   'info',    true),
  ('lead.reassigned',     'Lead reassigned',     'lead','lead', true,  'Reassigned to {assignee_name}',         'Repeat',      'warning', true),
  ('lead.contacted',      'Lead contacted',      'lead','lead', true,  'First contact made',                    'PhoneCall',   'info',    false),
  ('lead.qualified',      'Lead qualified',      'lead','lead', true,  'Qualified as {grade}',                  'BadgeCheck',  'success', false),
  ('lead.converted',      'Lead converted',      'lead','lead', true,  'Converted to customer',                 'ArrowRight',  'success', true),
  ('lead.lost',           'Lead lost',           'lead','lead', true,  'Lost: {reason}',                        'XCircle',     'warning', true),

  -- ── Customer / Partner ──────────────────────────────────────────────────
  ('customer.registered', 'Customer registered', 'customer','customer', true, 'Customer registered',            'UserPlus',    'success', true),
  ('customer.kyc_submitted','KYC submitted',     'customer','customer', true, 'KYC submitted for review',       'FileCheck',   'info',    false),
  ('customer.kyc_approved', 'KYC approved',      'customer','customer', true, 'KYC approved',                   'BadgeCheck',  'success', true),
  ('customer.kyc_rejected', 'KYC rejected',      'customer','customer', true, 'KYC rejected: {reason}',         'XCircle',     'error',   true),
  ('partner.registered',  'Partner registered',  'partner','partner',   true, 'Partner registered',             'Handshake',   'info',    true),
  ('partner.activated',   'Partner activated',   'partner','partner',   true, 'Partner activated',              'CheckCircle', 'success', true),
  ('partner.suspended',   'Partner suspended',   'partner','partner',   true, 'Suspended: {reason}',            'Ban',         'error',   true),

  -- ── Documents ───────────────────────────────────────────────────────────
  ('document.uploaded',   'Document uploaded',   'document','document', true, '{document_type} uploaded',       'Upload',      'info',    true),
  ('document.replaced',   'Document replaced',   'document','document', true, '{document_type} replaced (v{version})','History','warning',false),
  ('document.verified',   'Document verified',   'document','document', true, '{document_type} verified',       'ShieldCheck', 'success', true),
  ('document.rejected',   'Document rejected',   'document','document', true, '{document_type} rejected: {rejection_notes}','XCircle','error',true),
  ('document.expired',    'Document expired',    'document','document', true, '{document_type} expired',        'Clock',       'warning', false),
  ('document.archived',   'Document archived',   'document','document', false, null,                            null,          null,      false),
  ('document.superseded', 'Document superseded', 'document','document', false, null,                            null,          null,      false),
  ('document.deleted',    'Document deleted',    'document','document', true, '{document_type} deleted',        'Trash2',      'warning', false),

  -- ── Application lifecycle ───────────────────────────────────────────────
  ('application.created',    'Application created',    'application','application', true, 'Application created',           'FilePlus',  'info',    true),
  ('application.submitted',  'Application submitted',  'application','application', true, 'Submitted for processing',      'Send',      'info',    true),
  ('application.credit_approved','Credit approved',    'credit','application',      true, 'Credit approved ({risk_grade})','ShieldCheck','success',true),
  ('application.credit_rejected','Credit rejected',    'credit','application',      true, 'Credit declined: {reason}',     'XCircle',   'error',   true),
  ('application.legal_approved','Legal cleared',       'legal','application',       true, 'Legal cleared ({risk_grade})',  'Scale',     'success', true),
  ('application.legal_rejected','Legal rejected',      'legal','application',       true, 'Legal rejected: {reason}',      'XCircle',   'error',   true),
  ('application.technical_approved','Technical cleared','technical','application',  true, 'Technical cleared',             'Ruler',     'success', true),
  ('application.technical_rejected','Technical rejected','technical','application', true, 'Technical rejected: {reason}',  'XCircle',   'error',   true),
  ('application.logged_in',  'Logged to lender',       'banking','application',     true, 'Logged in to {lender_name}',    'Building2', 'info',    true),
  ('application.query_raised','Query raised',          'banking','application',     true, 'Query raised: {subject}',       'HelpCircle','warning', true),
  ('application.query_resolved','Query resolved',      'banking','application',     true, 'Query resolved',               'CheckCircle','success',true),
  ('application.sanctioned', 'Sanctioned',             'banking','application',     true, 'Sanctioned {sanctioned_amount}','Award',     'success', true),
  ('application.rejected',   'Application rejected',   'application','application',  true, 'Rejected: {reason}',            'XCircle',   'error',   true),
  ('application.disbursed',  'Disbursed',              'banking','application',      true, 'Disbursed {amount}',            'Banknote',  'success', true),
  ('application.closed',     'Case closed',            'application','application',  true, 'Case closed',                   'Archive',   'info',    true),

  -- ── Finance ─────────────────────────────────────────────────────────────
  ('commission.generated','Commission generated','finance','commission_earning', true, 'Commission {net_amount} accrued','Coins','info', true),
  ('commission.approved', 'Commission approved', 'finance','commission_earning', true, 'Commission approved',           'CheckCircle','success',true),
  ('payout.created',      'Payout created',      'finance','payout',             true, 'Payout {net_amount} prepared',   'Wallet',    'info',    true),
  ('payout.approved',     'Payout approved',     'finance','payout',             true, 'Payout approved',               'CheckCircle','success',true),
  ('payout.completed',    'Payout completed',    'finance','payout',             true, 'Paid {net_amount}',             'BadgeCheck','success', true),

  -- ── Workflow ────────────────────────────────────────────────────────────
  ('workflow.started',    'Workflow started',    'workflow','workflow_instance', true, 'Process started at {stage_code}','Play',   'info',    false),
  ('workflow.advanced',   'Workflow advanced',   'workflow','workflow_instance', true, 'Moved {from_stage} to {to_stage}','ArrowRight','info', true),
  ('workflow.returned',   'Returned for correction','workflow','workflow_instance',true,'Returned to {to_stage}: {notes}','Undo2','warning',  true),
  ('workflow.rejected',   'Workflow rejected',   'workflow','workflow_instance', true, 'Rejected at {from_stage}',       'XCircle','error',   true),
  ('workflow.completed',  'Workflow completed',  'workflow','workflow_instance', true, 'Process completed',             'CheckCircle','success',true),
  ('workflow.cancelled',  'Workflow cancelled',  'workflow','workflow_instance', true, 'Cancelled: {reason}',           'Ban',    'warning', true),
  ('workflow.rolled_back','Workflow rolled back','workflow','workflow_instance', true, 'Rolled back to {to_stage}: {reason}','RotateCcw','warning',true),
  ('workflow.sla_breached','SLA breached',       'workflow','workflow_instance', true, 'SLA breached by {breach_minutes} min','AlarmClock','error',true),

  -- ── Approval ────────────────────────────────────────────────────────────
  ('approval.requested',  'Approval requested',  'approval','approval_request', true, 'Approval requested: {activity}','ClipboardCheck','info', true),
  ('approval.step_advanced','Approval step done','approval','approval_request', true, 'Level {completed_step} approved','ChevronRight','info', true),
  ('approval.granted',    'Approval granted',    'approval','approval_request', true, 'Approved: {activity}',          'CheckCircle','success',true),
  ('approval.rejected',   'Approval rejected',   'approval','approval_request', true, 'Rejected: {comments}',          'XCircle',   'error',  true),
  ('approval.returned',   'Returned for correction','approval','approval_request',true,'Returned: {comments}',         'Undo2',     'warning',true),

  -- ── Task / Assignment / Comment ─────────────────────────────────────────
  ('task.created',        'Task created',        'task','task', true, 'Task: {title}',                    'CheckSquare','info',   true),
  ('task.completed',      'Task completed',      'task','task', true, 'Task completed: {title}',          'CheckCircle','success',true),
  ('task.escalated',      'Task escalated',      'task','task', true, 'Escalated (level {escalation_level})','TrendingUp','warning',true),
  ('task.reminder_due',   'Task reminder',       'task','task', false, null,                               null,        null,     true),
  ('assignment.created',  'Assigned',            'assignment','assignment', true, 'Assigned',              'UserCheck', 'info',   true),
  ('assignment.changed',  'Reassigned',          'assignment','assignment', true, 'Reassigned',            'Repeat',    'warning',true),
  ('comment.posted',      'Comment posted',      'comment','comment', true, '{author_name}: {excerpt}',    'MessageSquare','info',true),

  -- ── IAM / System ────────────────────────────────────────────────────────
  ('iam.user_login',      'User signed in',      'iam','user', false, null, null, null, false),
  ('iam.user_logout',     'User signed out',     'iam','user', false, null, null, null, false),
  ('iam.role_changed',    'Role changed',        'iam','user', true,  'Role changed',        'Shield',  'warning', false),
  ('iam.permission_changed','Permission changed','iam','role', true,  'Permissions changed', 'Key',     'warning', false),
  ('notification.sent',   'Notification sent',   'notification','notification', false, null, null, null, false)
on conflict (code) do update
  set name = excluded.name,
      writes_timeline = excluded.writes_timeline,
      timeline_template = excluded.timeline_template,
      timeline_icon = excluded.timeline_icon,
      timeline_severity = excluded.timeline_severity,
      is_broadcast = excluded.is_broadcast;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. NOTIFICATION RULES
-- ═══════════════════════════════════════════════════════════════════════════
-- Declarative recipient resolution. Adding "also tell the branch manager" is
-- an UPDATE, not a deployment.

insert into notification_rules (
  code, name, event_pattern,
  notify_assignee, notify_assignee_manager, notify_entity_customer,
  notify_entity_partner, notify_payload_path, notify_role_codes,
  notify_pending_approvers, notify_requester,
  channels, priority
) values
  ('assigned_to_me', 'Notify assignee on assignment',
   'assignment.*', true, false, false, false, null, null,
   false, false, '{in_app}', 'medium'),

  ('task_assigned', 'Notify assignee on new task',
   'task.created', true, false, false, false, null, null,
   false, false, '{in_app}', 'medium'),

  ('task_escalated', 'Notify manager on task escalation',
   'task.escalated', false, false, false, false, 'escalated_to_employee_id', null,
   false, false, '{in_app,email}', 'high'),

  ('sla_breach', 'Notify owner and manager on SLA breach',
   'workflow.sla_breached', true, true, false, false, 'owner_employee_id', null,
   false, false, '{in_app,email}', 'urgent'),

  ('approval_requested', 'Notify approvers',
   'approval.requested', false, false, false, false, null, null,
   true, false, '{in_app}', 'high'),

  ('approval_decided', 'Notify requester on decision',
   'approval.granted', false, false, false, false, null, null,
   false, true, '{in_app}', 'high'),

  ('approval_rejected', 'Notify requester on rejection',
   'approval.rejected', false, false, false, false, null, null,
   false, true, '{in_app,email}', 'high'),

  ('document_rejected', 'Notify on document rejection',
   'document.rejected', true, false, true, true, null, null,
   false, false, '{in_app}', 'high'),

  ('workflow_returned', 'Notify assignee when work is returned',
   'workflow.returned', true, false, false, false, null, null,
   false, false, '{in_app}', 'high'),

  ('comment_mention', 'Notify mentioned users',
   'comment.posted', false, false, false, false, 'mentioned_user_ids', null,
   false, false, '{in_app}', 'medium')
on conflict (code) do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. EVENT SUBSCRIPTIONS
-- ═══════════════════════════════════════════════════════════════════════════
-- The timeline is written synchronously by trigger (see 0027), so it needs no
-- subscription. These are the asynchronous side-effects.

insert into event_subscriptions (
  code, name, event_pattern, handler_type, handler_ref, handler_config,
  priority, is_blocking, max_attempts
) values
  ('notify_dispatch', 'Dispatch notifications',
   '*', 'notification', 'dispatch_notification', '{}'::jsonb,
   100, false, 3),

  ('realtime_broadcast', 'Broadcast to subscribed clients',
   '*', 'realtime_broadcast', 'broadcast', '{}'::jsonb,
   200, false, 1),

  -- Placeholder for the outbound integrations that replace Make.com. The
  -- handler is inert until an integration row is configured (Phase 07+).
  ('outbound_webhooks', 'Outbound webhooks',
   '*', 'webhook', 'outbound', '{"requires_integration": true}'::jsonb,
   300, false, 3)
on conflict (code) do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. STATUS TRANSITIONS
-- ═══════════════════════════════════════════════════════════════════════════
-- The legal moves for each status domain. Values match the Phase 04 enums.

-- ── Lead (Ref: Phase 4 Lead Status Master) ────────────────────────────────
insert into status_transitions (status_domain, from_status, to_status, requires_reason, is_terminal, sort_order)
values
  ('lead', null,                 'new',                false, false, 10),
  ('lead', 'new',                'assigned',           false, false, 20),
  ('lead', 'assigned',           'contacted',          false, false, 30),
  ('lead', 'contacted',          'follow_up',          false, false, 40),
  ('lead', 'contacted',          'interested',         false, false, 41),
  ('lead', 'follow_up',          'interested',         false, false, 50),
  ('lead', 'follow_up',          'lost',               true,  true,  51),
  ('lead', 'interested',         'documents_pending',  false, false, 60),
  ('lead', 'documents_pending',  'documents_received', false, false, 70),
  ('lead', 'documents_received', 'credit_review',      false, false, 80),
  ('lead', 'credit_review',      'login_ready',        false, false, 90),
  ('lead', 'login_ready',        'logged_in',          false, false, 100),
  ('lead', 'logged_in',          'sanctioned',         false, false, 110),
  ('lead', 'sanctioned',         'disbursed',          false, false, 120),
  ('lead', 'disbursed',          'closed',             false, true,  130),
  ('lead', 'contacted',          'lost',               true,  true,  200),
  ('lead', 'interested',         'lost',               true,  true,  201),
  ('lead', 'credit_review',      'rejected',           true,  true,  210),
  ('lead', 'logged_in',          'rejected',           true,  true,  211)
on conflict do nothing;

-- ── Document (Ref: Phase 15 DMS) ──────────────────────────────────────────
insert into status_transitions (status_domain, from_status, to_status, requires_reason, is_terminal, sort_order, action_label)
values
  ('document', null,          'requested',   false, false, 10, 'Request'),
  ('document', 'requested',   'uploaded',    false, false, 20, 'Upload'),
  ('document', 'uploaded',    'under_review',false, false, 30, 'Start review'),
  ('document', 'under_review','approved',    false, false, 40, 'Approve'),
  ('document', 'under_review','rejected',    true,  false, 41, 'Reject'),
  ('document', 'uploaded',    'approved',    false, false, 42, 'Approve'),
  ('document', 'uploaded',    'rejected',    true,  false, 43, 'Reject'),
  ('document', 'rejected',    'uploaded',    false, false, 50, 'Re-upload'),
  ('document', 'approved',    'expired',     false, false, 60, null),
  ('document', 'approved',    'superseded',  false, true,  61, null),
  ('document', 'expired',     'uploaded',    false, false, 70, 'Re-upload'),
  ('document', 'approved',    'archived',    false, true,  80, 'Archive')
on conflict do nothing;

-- ── KYC ───────────────────────────────────────────────────────────────────
insert into status_transitions (status_domain, from_status, to_status, requires_reason, is_terminal, sort_order)
values
  ('kyc', null,           'not_started',  false, false, 10),
  ('kyc', 'not_started',  'in_progress',  false, false, 20),
  ('kyc', 'in_progress',  'submitted',    false, false, 30),
  ('kyc', 'submitted',    'under_review', false, false, 40),
  ('kyc', 'under_review', 'approved',     false, false, 50),
  ('kyc', 'under_review', 'rejected',     true,  false, 51),
  ('kyc', 'rejected',     'in_progress',  false, false, 60),
  ('kyc', 'approved',     'expired',      false, false, 70),
  ('kyc', 'expired',      'in_progress',  false, false, 80)
on conflict do nothing;

-- ── Task ──────────────────────────────────────────────────────────────────
insert into status_transitions (status_domain, from_status, to_status, requires_reason, is_terminal, sort_order)
values
  ('task', null,          'open',        false, false, 10),
  ('task', 'open',        'in_progress', false, false, 20),
  ('task', 'in_progress', 'blocked',     true,  false, 30),
  ('task', 'blocked',     'in_progress', false, false, 40),
  ('task', 'in_progress', 'completed',   false, true,  50),
  ('task', 'open',        'completed',   false, true,  51),
  ('task', 'open',        'cancelled',   true,  true,  60),
  ('task', 'in_progress', 'cancelled',   true,  true,  61)
on conflict do nothing;

-- ── Payout (Ref: Phase 10) ────────────────────────────────────────────────
insert into status_transitions (status_domain, from_status, to_status, requires_reason, is_terminal, sort_order)
values
  ('payout', null,               'draft',            false, false, 10),
  ('payout', 'draft',            'pending_approval', false, false, 20),
  ('payout', 'pending_approval', 'approved',         false, false, 30),
  ('payout', 'pending_approval', 'draft',            true,  false, 31),
  ('payout', 'approved',         'processing',       false, false, 40),
  ('payout', 'processing',       'completed',        false, true,  50),
  ('payout', 'processing',       'failed',           true,  false, 51),
  ('payout', 'failed',           'processing',       false, false, 60),
  ('payout', 'draft',            'cancelled',        true,  true,  70),
  ('payout', 'pending_approval', 'on_hold',          true,  false, 80),
  ('payout', 'on_hold',          'pending_approval', false, false, 81)
on conflict do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. TASK TYPES
-- ═══════════════════════════════════════════════════════════════════════════
-- Generic types the engine itself creates. Department-specific types are added
-- by their own phases.

insert into task_types (code, name, description, default_priority, default_sla_hours, is_system)
values
  ('review_document',  'Review document',    'Verify an uploaded document.',            'medium', 4,  true),
  ('resolve_query',    'Resolve query',      'Respond to a raised query.',              'high',   24, true),
  ('collect_document', 'Collect document',   'Obtain a missing document.',              'medium', 48, true),
  ('follow_up',        'Follow up',          'Scheduled follow-up contact.',            'medium', 24, true),
  ('approval_pending', 'Approval pending',   'A decision is awaited.',                  'high',   24, true),
  ('correction',       'Correction required','Rework returned by a later stage.',       'high',   24, true),
  ('generic',          'Task',               'Ad-hoc task.',                            'medium', null, false)
on conflict (code) do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. NOTIFICATION TEMPLATES
-- ═══════════════════════════════════════════════════════════════════════════

do $$
declare v_company uuid;
begin
  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;
  if v_company is null then return; end if;

  insert into notification_templates (
    company_id, code, name, event_key, channel, subject_template, body_template, is_mandatory
  ) values
    (v_company, 'task_assigned_inapp', 'Task assigned', 'task.created', 'in_app',
     'New task: {title}', 'You have been assigned "{title}".', false),
    (v_company, 'sla_breach_inapp', 'SLA breached', 'workflow.sla_breached', 'in_app',
     'SLA breached', 'A case has exceeded its SLA by {breach_minutes} minutes.', true),
    (v_company, 'approval_requested_inapp', 'Approval requested', 'approval.requested', 'in_app',
     'Approval needed: {activity}', 'An approval is awaiting your decision.', false),
    (v_company, 'approval_granted_inapp', 'Approved', 'approval.granted', 'in_app',
     'Approved: {activity}', 'Your request has been approved.', false),
    (v_company, 'approval_rejected_inapp', 'Rejected', 'approval.rejected', 'in_app',
     'Rejected: {activity}', 'Your request was rejected. {comments}', false),
    (v_company, 'document_rejected_inapp', 'Document rejected', 'document.rejected', 'in_app',
     'Document rejected', '{document_type} was rejected. {rejection_notes}', false),
    (v_company, 'workflow_returned_inapp', 'Returned for correction', 'workflow.returned', 'in_app',
     'Returned for correction', 'A case was returned to {to_stage}. {notes}', false)
  on conflict (company_id, event_key, channel, language) do nothing;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 7. REFERENCE WORKFLOW  (engine self-test fixture)
-- ═══════════════════════════════════════════════════════════════════════════
-- A deliberately minimal three-stage workflow with one parallel group, used by
-- the engine test suite to prove start / advance / parallel / reject / rollback
-- without depending on any business module.
--
-- The real LOS workflow is seeded by its own phase — this is a fixture.

do $$
declare
  v_company uuid;
  v_def     uuid;
  v_s1 uuid; v_s2a uuid; v_s2b uuid; v_s3 uuid; v_srej uuid;
begin
  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;
  if v_company is null then return; end if;

  insert into workflow_definitions (
    company_id, code, name, description, entity_type, version, is_current,
    approval_status, approved_at, is_active
  ) values (
    v_company, 'ENGINE_REFERENCE', 'Engine reference workflow',
    'Fixture proving start/advance/parallel/reject/rollback. Not a business process.',
    'application', 1, true, 'approved', now(), true
  )
  on conflict (company_id, code, version) do nothing;

  select id into v_def from workflow_definitions
  where company_id = v_company and code = 'ENGINE_REFERENCE' and version = 1;
  if v_def is null then return; end if;

  insert into workflow_stages (workflow_definition_id, code, name, sequence,
                               is_initial, is_terminal, is_parallel, parallel_group, sla_hours)
  values
    (v_def, 'intake',    'Intake',           1, true,  false, false, null, 4),
    (v_def, 'review_a',  'Review A',         2, false, false, true,  'dual_review', 8),
    (v_def, 'review_b',  'Review B',         3, false, false, true,  'dual_review', 8),
    (v_def, 'complete',  'Complete',         4, false, true,  false, null, null),
    (v_def, 'rejected',  'Rejected',         5, false, true,  false, null, null)
  on conflict (workflow_definition_id, code) do nothing;

  select id into v_s1   from workflow_stages where workflow_definition_id=v_def and code='intake';
  select id into v_s2a  from workflow_stages where workflow_definition_id=v_def and code='review_a';
  select id into v_s2b  from workflow_stages where workflow_definition_id=v_def and code='review_b';
  select id into v_s3   from workflow_stages where workflow_definition_id=v_def and code='complete';
  select id into v_srej from workflow_stages where workflow_definition_id=v_def and code='rejected';

  insert into workflow_transitions (workflow_definition_id, from_stage_id, to_stage_id, action, label, requires_note)
  values
    (v_def, v_s1,  v_s2a, 'forward',  'Send to Review A', false),
    (v_def, v_s1,  v_s2b, 'forward',  'Send to Review B', false),
    (v_def, v_s2a, v_s3,  'forward',  'Complete A',       false),
    (v_def, v_s2b, v_s3,  'forward',  'Complete B',       false),
    (v_def, v_s2a, v_s1,  'backward', 'Return to intake', true),
    (v_def, v_s1,  v_srej,'reject',   'Reject',           true),
    (v_def, v_s2a, v_srej,'reject',   'Reject',           true)
  on conflict do nothing;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 8. SANITY CHECK
-- ═══════════════════════════════════════════════════════════════════════════

do $$
declare
  v_types int; v_subs int; v_rules int; v_trans int;
begin
  select count(*) into v_types from event_types;
  select count(*) into v_subs  from event_subscriptions;
  select count(*) into v_rules from notification_rules;
  select count(*) into v_trans from status_transitions;

  if v_types < 50 then
    raise exception 'Event catalogue looks incomplete: only % types', v_types;
  end if;

  raise notice 'Engine seed: % event types, % subscriptions, % notification rules, % status transitions',
    v_types, v_subs, v_rules, v_trans;
end
$$;
