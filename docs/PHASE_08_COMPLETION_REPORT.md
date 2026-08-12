# PHASE 08 — COMPLETION REPORT

**Loan Processing Engine — Credit & Banking Departments**
Date: 2026-08-06
Status: **Complete and verified. Two documented blockers remain open.**

---

## 1. Verified build

`.\database\apply.ps1` rebuilds from an empty database and runs four suites.

| Metric | Phase 06 | **Phase 08** |
|---|---|---|
| Tables | 183 | **183** (no new schema — the engine was reused) |
| RLS policies | 357 | **357** |
| Functions | 339 | **374** (+35) |
| Triggers | 173 | **176** |
| Event types | 67 | **74** |
| Status transitions | 59 | **98** |
| Workflow stages | 5 | **32** |
| Workflow transitions | 7 | **46** |
| Reason codes | 0 | **25** |
| Migration failures | 0 | **0** |

**No new tables.** Phase 04 built the schema, Phase 06 built the engine, and
Phase 08 is functions and configuration on top. That is the engine working as
designed.

### Test results — 63 assertions, all passing

| Suite | Assertions | Result |
|---|---|---|
| Phase 04 — schema & RLS smoke | 9 | pass |
| Phase 05 — IAM | 15 | pass |
| Phase 06 — business engine | 20 | pass |
| **Phase 08 — loan processing** | **19** | **pass** |

```
PASS L1  workflow started, conditional context set, auto-routed to Credit
PASS L2  FOIR/LTV/EMI arithmetic correct, edge cases guarded
PASS L3  credit approval: assessment versioned, workflow advanced, stage synced
PASS L4  credit rejection: terminal stage, reason code recorded
PASS L5  credit return: note enforced, file sent back for correction
PASS L6  conditional routing: secured product enters Legal/Technical
PASS L6b conditional routing: unsecured file skips Legal/Technical
PASS L7  bank submission: readiness gate enforced, login recorded
PASS L8  query lifecycle: raised -> task -> responded -> closed -> file resumed
PASS L9  query escalation: breach detected, status set, event emitted
PASS L10 sanction -> acceptance -> tranches -> full disbursal, over-disbursal blocked
PASS L11 department authority separated across Credit and Banking
PASS L11b denial logging attributes user, permission and path
PASS L12 timeline: 30 entries covering the full journey
PASS L13 notifications: sanction reached 1 recipient(s)
PASS L14 queues: credit=3, banking_pending=0, department=4
PASS L15 assignment: single owner, history preserved, denormalised field synced
PASS L16 search filters work; all five reports execute
PASS L17 dashboards: credit and banking both return complete metrics
PASS L18 every stage change went through the workflow engine
```

---

## 2. Success criteria

| Criterion | Status | Evidence |
|---|---|---|
| Credit Department functional | ✅ | L3–L5, L11 |
| Banking Department functional | ✅ | L7, L10 |
| Department Queues working | ✅ | L14 |
| Internal Query System working | ✅ | L8, L9 |
| Application Assignment working | ✅ | L15 |
| Workflow integrated | ✅ | L1, L18 |
| Timeline integrated | ✅ | L12 — 30 entries per file |
| Notifications integrated | ✅ | L13 |
| Reports generated | ✅ | L16 — five reports execute |
| Documentation completed | ✅ | Docs 42–47 + this report |

All ten met. Two **business** blockers remain (§5) — they do not block the code,
they block correct operation.

---

## 3. Delivered

### Migrations (5)

| File | Contents |
|---|---|
| `0033_loan_processing_workflow.sql` | `LOAN_APPLICATION` definition — 27 stages, 39 transitions, SLAs, conditional Legal/Technical routing |
| `0034_credit_department.sql` | `start_application_workflow`, FOIR/LTV/EMI, `submit_credit_assessment`, `record_credit_decision`, `recommend_lenders`, `select_lender`, `credit_queue`, `credit_dashboard` |
| `0035_banking_department.sql` | `submit_to_lender`, `record_bank_stage`, `record_sanction`, `accept_sanction`, `record_disbursement`, `banking_queue`, `banking_dashboard`, `eligible_lenders_for`, `lender_performance`, sanction-expiry sweep |
| `0036_queues_queries_reports.sql` | Workflow→application bridge, routing trigger, `department_queue`, `assign_application`, `raise_query`/`respond_to_query`/`close_query`, escalation, `search_applications`, 4 reports |
| `0037_loan_processing_config.sql` | 7 event types, 9 notification rules, 39 application status transitions, 25 reason codes, 5 task types, integrity assertion |

### Tests & docs

`database/tests/loan_processing_test.sql` (19 assertions); `apply.ps1` extended
to four suites. Docs 42–47.

---

## 4. Defects found — including three in earlier phases

Execution found six real defects. Three were in code shipped by earlier phases
and would have failed in production.

**1. Missing workflow → application bridge (Phase 08).** `advance_workflow()`
moved the workflow instance, but nothing carried the movement onto
`applications.stage`. Files advanced through the workflow while the record sat
at `draft`. Fixed with `trg_workflow_sync_application`, which reads
`workflow_stages.application_stage`. Caught by L1.

**2. `credit_manager` could approve but not reject (Phase 05).** The role held
`credit.approve` without `credit.reject` — so a manager trusted to sanction a
file could not decline one, forcing every rejection to the Head of Credit.
Declining is the lower-risk action. Fixed in `0022`. Caught by L4.

**3. `notify_entity_customer` / `notify_entity_partner` were dead columns
(Phase 06).** Both existed on `notification_rules` but the resolver never
implemented them. Any rule relying on them reached **zero recipients, silently,
forever**. Fixed with entity-aware resolution. Caught by L13.

This is the same class of defect as the Phase 06 E20 finding: a notification
rule with no recipients is valid SQL and useless behaviour, so only an assertion
catches it.

**4. Rejection-reason ordering.** `applications_rejection` CHECK requires the
reason the instant the stage becomes `rejected`, and the bridge sets that stage
*inside* `advance_workflow()`. The reason must be written first. Also now
refuses to decline without a reason code.

**5. `application_stage_history` has no `action` column.** The "returned" queue
scope needs to distinguish a backward move from a forward one; that lives on
`workflow_history`. Rewritten to join through the workflow instance.

**6. Two enum casts and a partial-index `ON CONFLICT`.** Bare `CASE` assigned to
`query_status`; `ON CONFLICT (code)` cannot target a partial unique index
without repeating its predicate.

None of these would have been found by reading the SQL.

---

## 5. ⚠ Two blockers — documentation, not code

Per the instruction to stop and document rather than assume.

### MB-02 — Credit approval matrix contradicts itself

| Loan amount | *required information 2* §9 | *Phase 5* §13 |
|---|---|---|
| Up to ₹25 Lakh | Credit Executive | **Credit Manager** |
| ₹25–75 Lakh | Credit Manager | **Senior Credit Manager** |
| ₹75 L – ₹2 Cr | Senior Credit Manager | **Head — Credit** |
| Above ₹2 Cr | Head Credit / Committee | Credit Committee |

Offset by exactly one seniority level throughout. Under one reading a Credit
Executive may commit the firm to ₹25 lakh alone; under the other they may
approve nothing.

**`approval_matrix` is not seeded for `credit_decision`.** Calling
`request_approval('credit_decision', …)` raises `NO_APPROVAL_AUTHORITY` and
deletes the request — the correct failure, because auto-approving in the absence
of a configured authority is how unapproved lending happens.

**One decision from the client unblocks it.** The engine, the ladder mechanism
and multi-level approval are all built and tested (Phase 06 E12).

### MB-12 — No lender exists in any document

The roadmap claims *"100+ Banks, HFCs, NBFCs"* and *"300+ Eligibility Rules"*.
Across all 29 business documents: **no lender is named**, and no FOIR, LTV,
CIBIL cutoff, rate or fee is stated for any of them. Phase 5 §10's match table
uses "Bank A", "Bank B", "NBFC C".

Consequence: `v_lender_catalogue`, `eligible_lenders_for()`,
`recommend_lenders()` and `lender_performance()` all return **nothing**. The
lender-matching step is structurally complete and functionally inert.

Seeding invented lenders would put fictional credit policy into production where
it would look authoritative in every eligibility check.

`docs/45-bank-management.md` §6 lists exactly what is needed. Loading it is
`INSERT` statements against tested tables — no code change.

---

## 6. Phase 07 was skipped

The brief moved from Phase 06 to Phase 08. Docs 35–41 do not exist, and
**nothing in the system creates applications** — intake, lead conversion and
customer registration presumably belonged to Phase 07.

This does not block Phase 08: testing the Credit and Banking engines does not
require the intake module, and the test suite builds its own application
fixtures.

It does mean the pipeline currently has **no entry point**. Applications exist
only when created directly. Whoever builds intake should call
`start_application_workflow()` after inserting the application row — that is the
only integration point required.

---

## 7. Scope discipline

Not implemented, per the exclusions: Property Legal, Property Technical,
Finance, Accounts, Commission, Payout, HRMS, external APIs.

Two judgement calls:

**Legal and Technical stages are defined but empty.** The documented flow routes
secured loans through them, and a workflow with holes cannot route a secured
file at all. The stages exist and route correctly (verified L6/L6b); no legal or
technical business logic is written.

**`commission_processed` exists as a stage** so the flow terminates. No
commission logic.

---

## 8. Everything runs through the engines

| Concern | Uses | Not |
|---|---|---|
| Stage movement | `advance_workflow()` | direct `UPDATE` |
| Assignment | `assign_entity()` | a module assignment table |
| Tasks | `create_task()` | a module task table |
| Timeline | `emit_event()` → auto | a module timeline |
| Notifications | `notification_rules` | inline send calls |
| Errors | `raise_business_error()` | ad-hoc `RAISE` |
| Approvals | `request_approval()` | duplicated logic |

**L18 asserts the first row structurally**: every application whose stage is not
`draft` must have a matching `application_stage_history` row. A direct stage
update fails the test.

---

## 9. Open items

### Blocking correct operation

1. **MB-02** — credit approval ladder (§5)
2. **MB-12** — lender panel and policies (§5)

### Carried forward

3. **MB-11 — working week.** `add_working_days()` assumes Mon–Fri. Every SLA in
   the loan workflow now derives from it, so if Borofirst works Saturdays every
   target is roughly a day per week generous.
4. **No Supabase project.** Realtime and Edge Function deployment remain
   unverified.

### New

5. **Denial logging rolls back with a raise.** When a permission check raises,
   the surrounding transaction aborts and the `authorization_denials` INSERT
   goes with it. The row survives only when the caller catches the error and
   commits — which the Edge Function layer does before returning 403. Test L11b
   verifies the logging path directly rather than through a raise, because
   asserting it through a raise would assert something untrue. If denials must
   survive an aborted request, that needs an out-of-transaction mechanism.
6. **Rejection reason codes are inferred.** The documents describe risk grades
   and outcomes but never enumerate rejection reasons. The nine seeded codes are
   the minimum set implied by the Phase 5 §6 parameters — flagged for client
   correction.

---

## 10. Files changed

| Category | Count |
|---|---|
| Migrations added | 5 |
| Migrations modified | 2 (`0022` credit.reject; `0030` notification resolver) |
| Test files added | 1 |
| Tooling modified | 1 (`apply.ps1` — fourth suite) |
| Docs added | 7 |
| **Application/UI files modified** | **0** |
| **New tables** | **0** |
