-- ═══════════════════════════════════════════════════════════════════════════
-- 0066 — CLOSE TWO REAL NOTIFICATION GAPS
-- ═══════════════════════════════════════════════════════════════════════════
-- Found live while auditing the notification pipeline: it dispatches
-- correctly (event_deliveries: 108 succeeded, 0 failed — the cron worker and
-- dispatch_notification() both work), but two real problems sat upstream of
-- that, invisible until traced end to end:
--
-- 1. Every one of the 7 notification_templates that already exist
--    (task_assigned_inapp, sla_breach_inapp, approval_requested_inapp, …)
--    was never linked via notification_rules.template_code — so EVERY
--    notification the system has ever sent falls back to
--    dispatch_notification()'s generic title ("Created", "Assigned") instead
--    of the real, already-written copy. A one-column UPDATE that was simply
--    never run.
--
-- 2. There is no notification rule at all for lead.assigned/lead.reassigned
--    — the single most common action in this CRM. Not an oversight in the
--    rule table alone: resolve_notification_recipients()'s notify_assignee
--    path only reads the generic `assignments` table, and leads deliberately
--    use their own separate lead_assignments table (0055) — so even adding
--    a rule with notify_assignee=true would resolve to zero recipients.
--    reassign_lead() already puts assigned_to_id in the event payload
--    though, so notify_payload_path (built for exactly this, already
--    exercised by other rules) resolves it correctly with no code change.
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on
begin;

update notification_rules set template_code = 'task_assigned_inapp'      where code = 'task_assigned';
update notification_rules set template_code = 'sla_breach_inapp'         where code = 'sla_breach';
update notification_rules set template_code = 'approval_requested_inapp' where code = 'approval_requested';
update notification_rules set template_code = 'approval_granted_inapp'   where code = 'approval_decided';
update notification_rules set template_code = 'approval_rejected_inapp'  where code = 'approval_rejected';
update notification_rules set template_code = 'document_rejected_inapp'  where code = 'document_rejected';
update notification_rules set template_code = 'workflow_returned_inapp'  where code = 'workflow_returned';

-- notification_templates.code has no unique constraint of its own (checked
-- live — the real one is company_id+event_key+channel+language), so this
-- guards with a plain existence check rather than ON CONFLICT.
insert into notification_templates (
  company_id, code, name, event_key, channel, subject_template, body_template, is_active
)
select company_id, 'lead_assigned_inapp', 'Lead assigned', 'lead.assigned', 'in_app',
       'New lead assigned to you',
       'A new lead has been assigned to you. Check My Leads for details.', true
from notification_templates where code = 'task_assigned_inapp'
and not exists (select 1 from notification_templates where code = 'lead_assigned_inapp');

insert into notification_rules (code, name, event_pattern, notify_payload_path, channels, template_code, priority, is_active)
values
  ('lead_assigned', 'Lead assigned to you', 'lead.assigned', 'assigned_to_id',
   '{in_app}', 'lead_assigned_inapp', 'medium', true),
  ('lead_reassigned', 'Lead reassigned to you', 'lead.reassigned', 'assigned_to_id',
   '{in_app}', 'lead_assigned_inapp', 'medium', true)
on conflict (code) do nothing;

commit;
