# 29 — Notification Engine

Phase 06 · Step 7
**Declarative recipients. Multi-channel. Never inline.**

---

## 1. The rule

**Business code never calls a "send" function.** It emits an event; a
subscription creates the notification.

That separation is the whole point: a failing SMS gateway must not roll back a
disbursement. Under the outbox model the disbursement commits, the notification
retries, and the two are independent.

```
business change → emit_event() → [async] → notification_rules
                                         → notifications (in-app row)
                                         → notification_deliveries (per channel)
```

---

## 2. Recipient resolution — declarative

`notification_rules` answers "who hears about this?" without code:

| Column | Resolves to |
|---|---|
| `notify_actor` | The person who caused it |
| `notify_assignee` | Current owner (via `assignments`) |
| `notify_assignee_manager` | Their reporting manager |
| `notify_entity_customer` / `notify_entity_partner` | The external party |
| `notify_department_id` | Everyone in a department |
| `notify_role_codes` | Everyone holding a role |
| `notify_user_ids` | Named people |
| `notify_payload_path` | Id(s) read from the payload — **scalar or array** |
| `notify_pending_approvers` | Whoever can currently decide the approval |
| `notify_requester` | Whoever raised the approval request |

Results are unioned and deduplicated. Adding "also tell the branch manager" is
an UPDATE.

### Two of these earned their place

`notify_pending_approvers` resolves **structurally** — from `approval_steps`
joined to roles/designations/departments — rather than calling
`can_decide_step()`, which depends on `auth.uid()` and would return nothing in a
background worker.

`notify_payload_path` handles both a single id and an array, because
`comment.posted` carries `mentioned_user_ids` as an array while
`task.escalated` carries one `escalated_to_employee_id`.

> Both were added because test **E20** failed: four seeded rules resolved to
> zero recipients and would have silently produced no notifications forever.
> A rule with no recipient source is not a database error — it is simply
> useless, which is why the assertion exists.

---

## 3. Actor suppression

A user is not notified about their own action unless `notify_actor` is set
explicitly. Without this, approving a file notifies you that you approved a
file.

---

## 4. Channels and preferences

`channels notification_channel[]` — `in_app`, `email`, `sms`, `whatsapp`, `push`.

One `notifications` row (the in-app record) fans out to one
`notification_deliveries` row per channel, each with independent status,
provider id and error.

**Per-user preferences are honoured** — except where
`notification_templates.is_mandatory` is set. SLA breach alerts are mandatory:
a user cannot opt out of being told their case is overdue.

`in_app` is never suppressed by preference; it is the record, not the delivery.

---

## 5. Templates

```sql
notification_templates (
  event_key, channel, language,
  subject_template,     -- 'Approval needed: {activity}'
  body_template,
  provider_template_id, -- WhatsApp / DLT SMS pre-registration
  is_mandatory
)
```

`provider_template_id` exists because WhatsApp Business and Indian DLT SMS both
require templates to be registered with the provider before use. Keeping that id
in configuration avoids a hardcoded mapping.

Rendering reuses `tl_render()` — one placeholder implementation for timeline and
notifications.

---

## 6. Seeded rules

| Rule | Fires on | Recipients | Channels |
|---|---|---|---|
| `assigned_to_me` | `assignment.*` | assignee | in_app |
| `task_assigned` | `task.created` | assignee | in_app |
| `task_escalated` | `task.escalated` | escalation target | in_app, email |
| `sla_breach` | `workflow.sla_breached` | owner + manager | in_app, email |
| `approval_requested` | `approval.requested` | pending approvers | in_app |
| `approval_decided` | `approval.granted` | requester | in_app |
| `approval_rejected` | `approval.rejected` | requester | in_app, email |
| `document_rejected` | `document.rejected` | assignee, customer, partner | in_app |
| `workflow_returned` | `workflow.returned` | assignee | in_app |
| `comment_mention` | `comment.posted` | mentioned users | in_app |

Only `in_app` is fully wired end-to-end. Email, SMS and WhatsApp create
`notification_deliveries` rows in `queued` state; the provider adapters are a
Phase 07 integration task, and the vendors are unconfirmed (**MB-12**).

---

## 7. Client API

```sql
select my_unread_notification_count();          -- badge
select mark_notifications_read();               -- all
select mark_notifications_read(array[:id]);     -- one
```

`notifications` is in the realtime publication with `REPLICA IDENTITY FULL`, so
the badge updates without polling.

---

## 8. RLS

Notifications are strictly personal:

```sql
create policy notifications_own on notifications
  for select to authenticated
  using (recipient_user_id = (select auth_user_id()));
```

There is no administrative read policy. An admin who needs to know whether a
notification was sent looks at `notification_deliveries`, which carries the
delivery record without the content.

---

## 9. Adding a notification

```sql
insert into notification_rules (
  code, name, event_pattern,
  notify_assignee, notify_assignee_manager,
  channels, template_code, priority
) values (
  'sanction_received', 'Tell the RM when a sanction arrives',
  'application.sanctioned',
  true, true,
  '{in_app,email}', 'sanction_received_inapp', 'high'
);
```

No deployment. No code.
