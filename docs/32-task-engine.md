# 32 — Task Engine & Assignment Engine

Phase 06 · Steps 6, 11

---

## PART A — ASSIGNMENT ENGINE

### 1. One table, not six

Phase 04 created `lead_assignments` and `application_assignments` — two tables
with identical shape. Continuing that pattern gives six near-duplicates, each
with its own subtly different reassignment logic.

`assignments` is generic: `(entity_type, entity_id)` plus a target. Every future
module uses it. The two Phase 04 tables remain only until their modules are
ported.

### 2. Individuals *and* departments are both first-class

```sql
assigned_to_employee_id    -- a person owns it
assigned_to_department_id  -- it sits in a queue nobody owns yet
assigned_to_partner_id     -- an external partner owns it
```

Exactly one, enforced by CHECK.

"Sitting in the Credit queue" is a real state, not an absence of state. Modelling
it as `assigned_to = NULL` would make unowned work invisible.

### 3. One active owner — structurally

```sql
create unique index uq_assignment_active on assignments (entity_type, entity_id)
  where released_at is null;
```

A record cannot be owned by two people at once. That is the classic cause of
duplicated work and disputed commission, and it is prevented by the database
rather than by discipline.

Reassignment closes the old row and opens a new one, preserving
`assigned_from_employee_id` — so the full chain of custody survives.

*Verified: E10 — single active owner, full history, idempotent re-assign.*

### 4. Idempotent

Re-assigning to the current owner returns the existing assignment rather than
churning history. Forms re-save; a system that logs a "reassignment" every time
someone presses Save makes its own audit trail useless.

### 5. Assignment strategies

| Function | Behaviour |
|---|---|
| `assign_entity(...)` | Explicit assignment or reassignment |
| `claim_assignment(entity_type, id)` | Pull from a departmental queue |
| `auto_assign_round_robin(...)` | Least-loaded eligible employee |

`claim_assignment()` refuses if the caller is not in the queue's department.

`auto_assign_round_robin()` orders by current open-assignment count, then random
to break ties. **If no eligible individual exists it parks the item on the
departmental queue rather than failing** — unassigned work must never be
silently dropped.

---

## PART B — TASK ENGINE

### 6. Tasks do not own their assignee

`tasks` has **no `assigned_to` column**. Ownership lives in `assignments`.

This is deliberate. A column would create a second, divergent assignment
mechanism with its own history, its own reassignment rules and its own bugs. One
mechanism, uniform across every entity type.

### 7. Task types carry defaults

```sql
task_types (code, default_priority, default_sla_hours, default_department_id)
```

Seeded: `review_document` (4h), `resolve_query` (24h), `collect_document` (48h),
`follow_up` (24h), `approval_pending` (24h), `correction` (24h), `generic`.

`create_task()` derives priority, department and due date from the type. Due
dates use `wf_sla_target()` — **working** hours, honouring holidays.

*Verified: E11 — due date derived from type SLA.*

### 8. Reminders and escalation

```
create → remind_at set to 80% of the window
       → send_task_reminders()   every 15 min → task.reminder_due
       → escalate_overdue_tasks() hourly      → task.escalated
```

Escalation walks up `employees.reporting_manager_id`, one level per day, to a
maximum of three. It re-escalates at most once per day — an hourly job that
re-escalates every hour trains people to ignore escalations.

### 9. Only the right people may complete a task

`complete_task()` permits the assignee, anyone in their management chain
(`auth_team_scope()`), or a super admin. Anyone else is refused and the attempt
is written to `audit.authorization_denials`.

Completion releases the assignment, so the item leaves the owner's queue.

*Verified: E11 — a third party was refused; the assignee succeeded; the
assignment was released.*

### 10. Blocking tasks

`is_blocking` marks a task the workflow must wait on. The workflow engine reads
it; a subscription on `task.completed` can then advance the instance.

This is how "documents must be verified before login" is expressed without any
module hardcoding the dependency.

### 11. My work queue

```sql
select * from my_tasks();
```

Returns tasks assigned to the caller **plus** items in their department's queue
that they could claim — the practical definition of "my work".

Ordered urgent → high → medium → low, then by due date. Overdue items carry
`is_overdue`.

---

## 12. RLS

| Table | Read |
|---|---|
| `assignments` | Own, team, department queue, partner scope, org subtree, or company scope |
| `tasks` | Same, plus creator, plus department |

Writes to `assignments` require `applications.assign` or `leads.assign`. Tasks
may be created by any employee — creating work for yourself is not a privileged
act — but completion is ownership-checked.

---

## 13. Realtime

`tasks` and `assignments` are in the `supabase_realtime` publication with
`REPLICA IDENTITY FULL`, so a work queue reorders live when something is
reassigned, and the client can see *what* changed rather than only the id.

---

## 14. Creating a task

```sql
select create_task(
  p_title        => 'Verify PAN card',
  p_task_type_code => 'review_document',
  p_entity_type  => 'application',
  p_entity_id    => :app_id,
  p_assign_to_department_id => :ops_dept,   -- queue, nobody owns it yet
  p_is_blocking  => true
);
```

Priority, due date and department default from the task type. The assignment is
created through the assignment engine. A `task.created` event fires, which
notifies via `notification_rules`. None of that is written per module.
