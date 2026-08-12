# 47 — Department Queues & Assignment

Phase 08 · Steps 5, 9, 12

---

## 1. Three queue functions, one model

| Function | For |
|---|---|
| `credit_queue(scope)` | Credit — adds risk grade, days in stage |
| `banking_queue(scope)` | Banking — adds lender TAT, open query count |
| `department_queue(dept, scope)` | Everyone else — Operations, Legal, Technical |

`department_queue()` exists so the remaining departments never write a queue of
their own. When the Legal phase lands it calls
`department_queue('LEGAL', 'department')` rather than adding a fourth
near-identical function.

### Scopes

| Scope | Returns |
|---|---|
| `mine` | Assigned to me personally |
| `department` | Everything in the department |
| `unassigned` | In the department, nobody has claimed it |
| `urgent` | High/urgent priority, or SLA breached |
| `overdue` | SLA target passed |
| `returned` | Sent back by a later stage in the last 30 days |
| `completed` | Closed or terminated |

`returned` is resolved through `workflow_history.action = 'backward'`, not
`application_stage_history` — the stage history records *what* changed, the
workflow history records *why*. Only the latter distinguishes a return from a
normal forward move.

---

## 2. Routing: files land on a department, not a person

When a file enters a new department stage, `trg_application_stage_routing` parks
it on the **departmental queue**:

```sql
perform assign_entity('application', app_id, null, to_department_id, null,
                      'workflow', 'Routed by workflow');
```

An individual then claims it with `claim_assignment()`.

**Why not auto-assign to a person?** Auto-assigning on every stage change
thrashes ownership on a busy file — Credit assigns to A, Operations to B, a
return sends it back to C — and destroys the meaning of the reassignment
history. "Sitting in the Credit queue" is a real, useful state.

`auto_assign_round_robin()` exists for departments that prefer push over pull;
it picks the least-loaded eligible employee and falls back to the departmental
queue when nobody is eligible, so work is never silently dropped.

---

## 3. One owner, enforced structurally

Assignment uses the Phase 06 engine unchanged. `assign_application()` is a thin
wrapper that adds a permission check and syncs the denormalised
`applications.assigned_to_id` for fast queue filters.

```sql
create unique index uq_assignment_active on assignments (entity_type, entity_id)
  where released_at is null;
```

Two simultaneous owners is impossible — the classic cause of duplicated work and
disputed commission.

Reassignment closes the old row and opens a new one carrying
`assigned_from_employee_id`, so chain of custody survives.

*Verified: L15 — one active assignment, history preserved, denormalised field
synced.*

---

## 4. Search (Step 12)

`search_applications()` filters on every documented dimension:

| Filter | Parameter |
|---|---|
| Application number / customer name / phone / PAN | `p_query` |
| Status | `p_stage`, `p_status_group` |
| Loan product | `p_product_id` |
| Bank | `p_lender_id` |
| Department | `p_department_id` |
| Employee | `p_employee_id` |
| Partner | `p_partner_id` |
| Loan amount | `p_min_amount`, `p_max_amount` |
| Date | `p_from_date`, `p_to_date` |

`p_query` matches application number (partial), exact phone, exact PAN, or
partial name — the four things someone actually types when hunting for a file.

Returns `total_count` via a window function, so the caller paginates without a
second COUNT query.

### Visibility

Row visibility is enforced by **RLS on `applications`**, not by this function. A
user searching outside their scope gets **no row**, not a permission error —
which avoids confirming that the record exists.

*Verified: L16.*

---

## 5. Reports (Step 14)

| Function | Answers |
|---|---|
| `report_credit()` | Per-assessment: amounts, FOIR, LTV, grade, decision, TAT |
| `report_bank_submissions()` | Per-login: lender, TAT, overdue, sanction, queries |
| `report_employee_productivity()` | Credit + Banking + queries, per person |
| `report_pending_applications()` | Ageing by department and stage |
| `lender_performance()` | Phase 7 lender scorecard |

`report_pending_applications()` is the one an operations review actually opens:
count, oldest, average age, overdue count and total exposure, grouped by
department and stage.

---

## 6. Dashboards (Step 13)

`credit_dashboard()` and `banking_dashboard()` each return a single JSON
document rather than a dozen scalars, so a dashboard render is one round trip.

Averages come from `application_stage_history.duration_seconds` — real dwell
time recorded by the workflow engine, not a proxy computed from created/updated
timestamps.

---

## 7. Realtime

The tables these queues read — `applications`, `assignments`, `tasks`,
`timeline_entries`, `workflow_instances` — are all in the `supabase_realtime`
publication from Phase 06.

A queue re-sorts live when a file is reassigned or a stage changes. Realtime
respects RLS, so a subscriber receives only rows their policies permit.

---

## 8. What a future department must do

Operations, Legal and Technical plug in rather than rebuild:

| Need | Call |
|---|---|
| Work queue | `department_queue('LEGAL', 'department')` |
| Claim an item | `claim_assignment('application', id)` |
| Move the file | `advance_workflow()` |
| Ask a question | `raise_query()` |
| Record a note | `post_comment()` |
| Create follow-up work | `create_task()` |
| Get a decision | `request_approval()` |

If a later phase adds a `legal_queue` table or a `legal_assigned_to` column, the
engine has been bypassed and the duplication these two phases existed to prevent
has started.
