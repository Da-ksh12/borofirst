# 48 — Property Legal Department

**Phase 09 · Step 2**
Migration: `database/migrations/0039_legal_department.sql`
Tests: `database/tests/property_verification_test.sql` — P3, P4

---

## 1. What the department does

Legal establishes that the collateral is **owned by the borrower, free of
charge, and saleable**. It does not assess the borrower and it does not value
the property; those are Credit and Technical.

Its output is a **legal opinion** carrying a risk grade (L1–L4) and, where
relevant, conditions the sanction must carry.

Source: *Phase 8 §Title Verification, §Encumbrance Verification,
§Litigation Check, §Government Approval Verification*; *Phase 9 §Legal Risk
Assessment*.

---

## 2. The record

`legal_reviews` (Phase 04, `0010`) — one **current** row per
(application, property), versioned.

| Group | Columns |
|---|---|
| Title | `title_clear`, `chain_verified`, `chain_years_verified`, `ownership_verified`, `boundaries_verified`, `area_consistent` |
| Encumbrance | `has_existing_mortgage`, `existing_mortgage_lender`, `has_court_attachment`, `has_govt_acquisition`, `has_tax_dues`, `has_society_dues`, `encumbrance_period_verified` |
| Litigation | `has_litigation`, `litigation_details` |
| Approvals | `building_plan_approved`, `layout_approved`, `land_use_compliant`, `has_occupancy_certificate`, `has_completion_certificate` |
| Opinion | `risk_grade`, `opinion_summary`, `conditions` |
| Decision | `status`, `approved_by`, `approved_at`, `rejection_reason_id`, `completed_at` |
| People | `assigned_to_id` (employee), `panel_advocate_id` (`panel_vendors`) |
| SLA | `target_completion_at` |

**Versioning.** `open_legal_review()` supersedes rather than overwrites: the
previous row keeps `is_current = false` and its version number. A re-review
after a query never destroys the original opinion. Same mechanism as
`credit_assessments` (Phase 08).

---

## 3. The flow

```
open_legal_review          -> review v1, blocking task, SLA = 3 working days
  assign_panel_advocate    -> external advocate, notified by e-mail
  record_legal_scrutiny    -> 21 checklist findings
  record_legal_opinion     -> risk grade + summary (+ conditions)
decide_legal               -> approve | approve_with_conditions
                              | reject | return | hold
```

### `decide_legal` — what it enforces

| Rule | Behaviour |
|---|---|
| Authority | `approve`/`approve_with_conditions` need `legal.approve`; `reject` needs `legal.reject`; `return`/`hold` need `legal.edit` |
| Opinion first | Deciding without a `risk_grade` raises `WORKFLOW_BLOCKED` |
| Reason | `reject`, `return`, `hold` all require a note |
| Rejection code | Declining requires a `reason_code` — see §5 |
| Conditions | `approve_with_conditions` requires `conditions` to be recorded |
| Re-decision | A closed review raises `APPROVAL_CLOSED` |

Routing on success:

| Decision | Workflow |
|---|---|
| `approve`, `approve_with_conditions` | → `login_ready` (held by the parallel group until Technical also clears) |
| `reject` | → `rejected` (terminal) |
| `return` | → `operations_review` (backward) |
| `hold` | **does not move the file** — it stays in Legal while the deficiency is chased |

---

## 4. Risk grades are advisory

Phase 9 documents an L1–L4 ladder. It does **not** say a grade forces an
outcome, so the engine advises and the officer decides:

```sql
legal_grade_guidance('L1') -> 'approve'
legal_grade_guidance('L2') -> 'approve_with_conditions'
legal_grade_guidance('L3') -> 'hold'
legal_grade_guidance('L4') -> 'reject'
```

P4 asserts both halves: the mapping matches the document, **and** recording an
L4 opinion leaves the review `pending` rather than auto-declining it.

If the client intends the ladder to be binding, that is a one-line change in
`decide_legal` — but it would be an assumption, and Phase 09 forbids those.

---

## 5. Rejection ordering (inherited constraint)

`applications_rejection` requires `rejection_reason_id` the instant
`applications.stage` becomes `rejected`, and the workflow→application bridge
sets that stage **inside** `advance_workflow()`. So `decide_legal` writes the
reason onto the application *before* advancing, exactly as
`record_credit_decision` does. Declining without a reason code raises
`REASON_REQUIRED` rather than a constraint violation.

---

## 6. Read API

| Function | Purpose |
|---|---|
| `legal_queue(scope, limit)` | `mine`, `department`, `today`, `urgent`, `pending`, `approved`, `rejected`, `returned` |
| `legal_dashboard(from, to)` | `pending_cases`, `today_approvals`, `today_rejections`, `overdue`, `avg_processing_days`, advocate workload |
| `report_legal(from, to)` | Outcome and TAT breakdown |

`verification_queue()` (doc 51) merges Legal and Technical into one list, because
a coordinator works the file, not the department.

---

## 7. Events

| Code | Timeline |
|---|---|
| `property.legal_review_opened` | Legal verification started |
| `property.advocate_assigned` | Panel advocate {advocate_name} assigned |
| `property.legal_scrutiny_recorded` | Title scrutiny completed |
| `property.legal_opinion_recorded` | Legal opinion issued — risk grade {risk_grade} |
| `application.legal_approved` | (Phase 06 catalogue) |
| `application.legal_rejected` | (Phase 06 catalogue) |
| `property.legal_returned` | Legal returned the file |
| `property.legal_held` | Legal put the file on hold |

All registered in `0042`. `emit_event()` raises on an unregistered code, so an
unlisted event is a runtime failure, not a silent one — asserted by P15.

---

## 8. Open questions for the client

- **The documents never state how many years of title chain are required.**
  `chain_years_verified` is captured but nothing validates it. 30 years is the
  common Indian standard; it is not written anywhere in the 29 source documents.
  Logged as **MB-24**.
- **Panel advocate fee handling** is out of scope (Finance, excluded from
  Phase 09). `panel_vendors.standard_fee` exists and is unused.
