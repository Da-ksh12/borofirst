# 46 — Query Management

Phase 08 · Steps 7, 8
Ref: Phase 6 "Query Management"; Phase 7 "Query Management"; Phase 5 §14

---

## 1. Query sources (documented)

`query_source` enum — every value appears in the source documents:

| Source | Raised by | Documented in |
|---|---|---|
| `customer` | Customer asks us something | Phase 6 |
| `lender` | Lender asks for more | Phase 7 |
| `credit` | Credit asks Sales/Ops | Phase 5 §14 |
| `operations` | Operations asks anyone | Phase 6 |
| `legal` | Legal asks about property | Phase 7 |
| `technical` | Technical asks about valuation | Phase 7 |
| `finance` | Finance asks about payout | Phase 10 |

---

## 2. Reason codes are a controlled vocabulary

Seeded in `0037` from the documentation verbatim:

**Credit queries** (Phase 5 §14) — Income clarification · Employer verification ·
Additional bank statements · Updated ITR · GST mismatch · Property clarification ·
CIBIL explanation

**Lender queries** (Phase 7) — KYC clarification · Signature mismatch ·
Co-applicant documents · Employment verification

**Operations queries** (Phase 6) — Missing documents · KYC update

Free text alone would make "what do lenders ask for most?" unanswerable, which
is the question Phase 7's "Query Frequency" KPI exists to answer.

> **Rejection reasons are a partial exception.** The documents describe risk
> grades and decision outcomes but never enumerate rejection reasons. The nine
> seeded codes (`HIGH_FOIR`, `LOW_CIBIL`, `ADVERSE_BUREAU`, …) are the minimum
> operational set implied by the Phase 5 §6 eligibility parameters. Flagged in
> the migration so the client can correct them.

---

## 3. Lifecycle

```
raise_query()
   ├─ inserts application_queries with a working-hours due date (24h default)
   ├─ creates a BLOCKING task, so it appears in someone's work queue
   ├─ moves the file to `query_raised` (lender queries only)
   └─ emits application.query_raised

respond_to_query()
   ├─ appends to application_query_responses
   └─ status → responded

close_query()
   ├─ status → resolved
   ├─ completes the linked task
   ├─ moves the file on ONLY when EVERY lender query is closed
   └─ emits application.query_resolved
```

*Verified: L8 — raised → task created → responded → closed → file resumed.*

### Two details that matter

**A query creates a task.** A query recorded only on the file is invisible until
someone opens that file. As a blocking task it appears in a work queue, is
counted, escalates when overdue, and shows up on the assignee's dashboard.

**The file resumes only when *all* lender queries close.** Closing one of three
must not send the file back to the lender:

```sql
select count(*) into v_open from application_queries
 where application_id = ... and source='lender'
   and status in ('open','assigned','responded','escalated');
if v_q.source = 'lender' and v_open = 0 then advance_workflow(...) end if;
```

---

## 4. Due dates use working hours

Phase 14 sets query response at 24 hours. `raise_query()` converts that through
`add_working_days()`, so a query raised at 4pm on Friday is not overdue by
Monday morning.

Same **MB-11** caveat as everywhere else: the working week assumes Mon–Fri.

---

## 5. Escalation (Phase 6 escalation matrix)

`escalate_overdue_queries()` runs hourly:

```
query past due_at and not yet escalated
  → status = 'escalated'
  → escalated_to = assignee's reporting manager
  → emits application.query_escalated
  → notification rule `query_escalated_p8` fires at urgent priority
```

Phase 6 specifies *"Query Pending > 2 Days → Head — Operations"*. The
implementation escalates one level up the reporting line at the query's own due
date, which is the generic mechanism; a fixed two-day, fixed-recipient rule can
be expressed by setting `p_due_hours` and an `escalation_rules` row.

*Verified: L9 — breach detected, status set, event emitted.*

---

## 6. Approvals (Step 8)

Phase 08's approval verbs map onto existing engines rather than a new one:

| Verb | Mechanism |
|---|---|
| Approve | `record_credit_decision('recommended')` → workflow forward |
| Reject | `record_credit_decision('declined')` → workflow reject |
| Return for correction | workflow `backward` transition, **note mandatory** |
| Escalate | `escalate_overdue_queries()` / `escalate_overdue_tasks()` |
| Hold | workflow `hold` transition → `on_hold` stage |
| Forward | `advance_workflow(... 'forward')` |
| Approval comments | `post_comment(visibility => 'approval')` |

**No approval logic is duplicated.** Multi-level and quorum approval is the
Phase 06 `request_approval()` / `decide_approval()` engine, which already
enforces maker-checker.

Return-for-correction requires a note because the transition declares
`requires_note = true` — enforced by the engine, not by a form validator.

*Verified: L5.*

---

## 7. Internal notes

`post_comment()` from Phase 06, with visibility controlling reach:

| Visibility | Reaches |
|---|---|
| `internal` | Staff only |
| `department` | One department |
| `approval` | Attached to a decision; staff only |
| `customer` | The customer |
| `partner` | The partner |

An internal credit note can never reach a customer — enforced by RLS on
`comments` *and* by `get_comments()`. Two layers, because a future caller might
query the table directly.

*Verified in Phase 06: E14.*

---

## 8. Notifications

Seeded in `0037`:

| Rule | Event | Recipients |
|---|---|---|
| `lender_query` | `application.query_raised` | assignee + manager |
| `query_escalated_p8` | `application.query_escalated` | escalation target |
| `credit_decided` | `application.credit_approved` | assignee |
| `credit_declined` | `application.credit_rejected` | assignee + manager |
| `sanction_received` | `application.sanctioned` | assignee, manager, customer, partner |
| `loan_disbursed` | `application.disbursed` | assignee, customer, partner |
| `application_declined` | `application.rejected` | assignee, manager, customer, partner |

### A bug this phase found

`notify_entity_customer` and `notify_entity_partner` were columns on
`notification_rules` that **the resolver never implemented**. Any rule relying on
them reached zero recipients — silently, forever.

Found by test L13 asserting that a sanction notification produced at least one
recipient. Both flags are now implemented with entity-aware resolution
(application → customer/partner, lead → customer/partner, direct).

Same class of defect as the Phase 06 E20 finding: a rule with no recipients is
valid SQL and useless behaviour, so only an assertion catches it.
