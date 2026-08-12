# 50 — Document Verification & Deficiency Management

**Phase 09 · Steps 5, 6**
Migration: `database/migrations/0041_document_verification.sql`
Tests: `database/tests/property_verification_test.sql` — P7, P8, P9, P10, P11

---

## 1. Verification states

Phase 09 Step 5 requires four outcomes: **Verified, Rejected, Pending,
Correction Required**. The documented DMS flow (*Phase 15 §Document
Verification Workflow*) names only Approved and Rejected:

```
Uploaded -> Basic Validation -> Department Verification
         -> Approved | Rejected -> Reason Recorded
         -> Customer Notification -> Re-upload
```

`correction_required` was **added to the `document_status` enum** rather than
folded into `rejected`, because the two mean different things operationally:
rejected is final; correction_required expects a re-upload. Collapsing them
would have made "why is this document rejected?" unanswerable.

| Decision | `document_status` | Side effect |
|---|---|---|
| `start_review` | `under_review` | — |
| `verify` | `approved` | `verified_by`, `verified_at`, checklist incremented |
| `reject` | `rejected` | reason recorded; re-upload transition available |
| `request_correction` | `correction_required` | **creates a deficiency** |

---

## 2. `verify_document()`

```sql
verify_document(document_id, decision, notes, reason_code, deficiency_type)
```

| Rule | Behaviour |
|---|---|
| Authority | needs `documents.approve` or `documents.edit` — Operations, not the reviewing department (P7 asserts a Legal Officer is refused) |
| Reason | `reject` and `request_correction` require a note |
| Closed documents | `archived` / `superseded` raise `APPROVAL_CLOSED` |
| State change | goes through `change_status()`, so the move is validated against `status_transitions` — not an `if` ladder here |
| Checklist | `application_document_checklist` is updated in step |
| Correction | requires a `deficiency_type`, and an application link — a correction cannot be requested for a document attached to nothing |

`verify_documents_bulk(ids[], decision, notes)` supports Phase 09 Step 1's bulk
actions. One bad document **does not abort the batch**: each is wrapped in its
own sub-transaction and the result reports `succeeded`, `failed` and per-document
errors.

---

## 3. Deficiencies

A deficiency is a **structured, tracked gap** — the thing that turns "the file
is incomplete" into work with an owner and a due date.

`deficiencies` (created in `0038`):

| Column group | Purpose |
|---|---|
| `deficiency_number` | `DEF-000001`, unique per company |
| `deficiency_type` | `missing` \| `incorrect` \| `expired` \| `unreadable` \| `duplicate` |
| `severity`, `is_blocking` | Blocking deficiencies halt departmental approval |
| Links | `document_id`, `document_type_id`, `property_id`, `legal_review_id`, `technical_review_id` |
| Lifecycle | `open` → `sent` → `in_progress` → `resolved` \| `waived` \| `cancelled` |
| Attribution | `raised_by`, `raised_by_department_id`, `resolved_by`, `waived_by` |
| Timing | `due_at`, `sent_at`, `resolved_at` |

`deficiencies_document_present` enforces that anything other than `missing`
names the document or document type it is about — you cannot record "something
is unreadable" without saying what.

---

## 4. Lifecycle

```
raise_deficiency          -> DEF number, due date (working days), blocking task
send_correction_request   -> one message carrying the whole list
resolve_deficiency        -> closes the task, reports remaining blockers
waive_deficiency          -> requires documents.approve AND a reason
escalate_overdue_...      -> severity -> urgent, event emitted (4-hourly job)
```

| Rule | Behaviour |
|---|---|
| Blocking → task | A blocking deficiency creates a `collect_document` task so it appears in a queue, not only on the file. Non-blocking ones do not (P8 asserts both) |
| Send is idempotent | Re-sending moves nothing and returns `sent: 0` |
| One message, not N | `send_correction_request` emits **one** event carrying the full list, so the customer gets one request rather than one per gap |
| Waiver authority | `documents.approve` — waiving overrides a control, so it is not an edit (P8 asserts a Legal Officer is refused) |
| Waiver reason | Mandatory, whitespace-only rejected |
| Double close | Resolving a closed deficiency raises `APPROVAL_CLOSED` |

---

## 5. Automatic detection

| Function | Source | Behaviour |
|---|---|---|
| `detect_missing_documents(app)` | `application_document_checklist` | Raises a `missing` deficiency per mandatory, unwaived, unreceived line |
| `detect_expired_documents(app)` | `documents.expires_on` | Raises an `expired` deficiency per approved document past its date |

Both are **idempotent** — an existing open deficiency for the same document type
suppresses a duplicate. P9 asserts the re-scan raises zero.

This is Phase 15's "Missing Documents Report" turned into work rather than a
report somebody has to read.

---

## 6. Escalation

`escalate_overdue_deficiencies()` runs 4-hourly (`scheduled_jobs`, code
`escalate_deficiencies`). It raises severity to `urgent` and emits
`deficiency.escalated`. Already-urgent rows are skipped, so the sweep is
idempotent — P11 asserts a second run escalates nothing.

The `deficiency_overdue` notification rule also notifies **`head_operations` by
role**, not only the assignee. An escalation that reaches nobody because the
file happens to be unowned defeats the purpose of escalating.

---

## 7. Read API

| Function | Purpose |
|---|---|
| `deficiency_queue(scope, limit)` | `open`, `mine`, `blocking`, `overdue`, `sent`, `resolved`, `waived` |
| `application_deficiency_list(app)` | The deficiency list for one file: totals, counts by type, full items |
| `report_deficiencies(from, to)` | Raised / resolved / waived / open / avg resolution days / overdue, by type |

---

## 8. Open question for the client

**Correction turnaround is not stated.** `raise_deficiency` defaults to 48
hours, converted to working days via `add_working_days()`. No source document
gives a customer response window for a document request. Logged as **MB-26**.
