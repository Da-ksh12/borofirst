# PHASE 09 — COMPLETION REPORT

**Property Verification System — Legal & Technical Departments**
Date: 2026-08-06
Status: **Complete and verified. Four new business questions documented, not assumed.**

---

## 1. Verified build

`.\database\apply.ps1` rebuilds from an empty database and runs five suites.

| Metric | Phase 08 | **Phase 09** |
|---|---|---|
| Tables | 183 | **184** (+1 — `deficiencies`) |
| RLS policies | 357 | **359** (+2) |
| Functions | 374 | **412** (+38) |
| Triggers | 176 | **176** |
| Permissions | 142 | **143** (+1 — `properties.approve`) |
| Roles | 54 | **56** (+2 panel coordinators) |
| Role→permission mappings | 818 | **838** |
| Event types | 74 | **97** (+23) |
| Migration failures | 0 | **0** |

### Test results — 78 assertions, all passing

| Suite | Assertions | Result |
|---|---|---|
| Phase 04 — schema & RLS smoke | 9 | pass |
| Phase 05 — IAM | 15 | pass |
| Phase 06 — business engine | 20 | pass |
| Phase 08 — loan processing | 19 | pass |
| **Phase 09 — property verification** | **15** | **pass** |

```
PASS P1  property registered, duplicates detected, collateral linked
PASS P2  blacklist permissioned, blocks pledging and re-registration
PASS P3  legal review: scrutiny -> opinion -> approval, authority separated
PASS P4  grade guidance advisory; opinion, note and reason all enforced
PASS P5  technical: visit, inspection, 12 photos and valuation all gated
PASS P6  re-inspection versioned; the earlier report remains auditable
PASS P7  verify/reject/correction all enforced, correction raises a deficiency
PASS P8  deficiency lifecycle: raise -> send -> resolve -> waive, all gated
PASS P9  missing and expired documents detected, re-scan idempotent
PASS P10 blocking deficiency halts approval until resolved
PASS P11 overdue deficiencies escalate once and emit an event
PASS P12 queues: legal=0, technical=1, combined=1; search and 360 correct
PASS P13 both dashboards complete; all four reports execute
PASS P14 timeline has 15 entries; 17 recipient(s) across 16 Phase 09 notification(s)
PASS P15 every decision went through the workflow; every event catalogued
```

---

## 2. Success criteria

| Criterion | Status | Evidence |
|---|---|---|
| Property Legal Department | ✅ | P3, P4 |
| Property Technical Department | ✅ | P5, P6, P10 |
| Document Verification | ✅ | P7 |
| Property Management | ✅ | P1, P2, P12 |
| Legal Workflow | ✅ | P3, P4, P15 |
| Technical Workflow | ✅ | P5, P10, P15 |
| Verification Queue | ✅ | P12 |
| Approval System | ✅ | P3, P5 — authority separated in both |
| Deficiency Management | ✅ | P8, P9, P10, P11 |
| Documentation | ✅ | Docs 48–53 + this report |

All ten met.

---

## 3. Delivered

### Migrations (5)

| File | Contents |
|---|---|
| `0038_property_and_document_masters.sql` | 20 property types, 10 document categories, 73 document types, 12-item property checklist, 2 panel coordinator roles, **`deficiencies` table** |
| `0039_legal_department.sql` | `open_legal_review`, `assign_panel_advocate`, `record_legal_scrutiny` (21 findings), `record_legal_opinion`, `legal_grade_guidance`, `decide_legal`, `legal_queue`, `legal_dashboard`, `report_legal` |
| `0040_technical_department.sql` | `open_technical_review`, `assign_panel_valuer`, `schedule_site_visit`, `record_site_inspection` (23 findings), the 12-photograph gate, `record_valuation`, `decide_technical`, `technical_queue`, `technical_dashboard`, `report_technical`, `report_inspections` |
| `0041_document_verification.sql` | `verify_document`, `verify_documents_bulk`, `raise_deficiency`, `detect_missing_documents`, `detect_expired_documents`, `send_correction_request`, `resolve_deficiency`, `waive_deficiency`, `escalate_overdue_deficiencies`, queue + reports, RLS |
| `0042_property_management_and_config.sql` | `register_property`, `find_duplicate_properties`, `link_property_to_application`, `blacklist_property`, `property_detail`, `search_properties`, `verification_queue`, plus 23 event types, 15 notification rules, 5 status transitions, 2 error codes, 4 task types, 12 reason codes and an integrity assertion |

### Tests & docs

`database/tests/property_verification_test.sql` (15 assertions); `apply.ps1`
extended to five suites. Docs 48–53.

---

## 4. Defects found — three of them in earlier phases

Execution found nine real defects. **Three were in code shipped by earlier
phases and would have failed in production.**

### 1. A rejection from a parallel stage never reached `rejected` (Phase 06)

`advance_workflow()` applied the parallel-group gate to **every** transition out
of a parallel stage. Legal and Technical run concurrently, so a file declined by
Legal recorded its branch as complete and then **sat waiting for Technical** to
finish inspecting collateral that was no longer being lent against. The file
never reached a terminal stage.

Fixed in `0026`: only forward movement waits. A reject or backward return exits
the group, clearing that stage's completion flag so re-entry re-requires the
work. Phase 06's E7 still asserts the forward hold; P4 asserts the exit.

**This is the most serious defect found in the project so far** — it silently
stranded rejected files inside the workflow.

### 2. `notify_assignee` resolved to nobody for departmental work (Phase 06)

The resolver only looked at **individual** assignments. Work routed to a
department queue — which is the *normal* state for Legal, Technical and Credit
until someone picks it up — has no individual owner, so the notification
resolved to zero recipients and vanished.

Nine of eleven Phase 09 notification rules were reaching nobody. Fixed in `0030`
with a department fallback. Phase 08's L13 went from 1 recipient to 2 as a side
effect.

### 3. Notifications about a child entity reached nobody (Phase 06)

A document event carries `entity_type = 'document'`. Nobody is assigned to a
document — the assignment, the customer and the partner all live on the
application. `emit_event()` records that link as `parent_entity_*`, but the
resolver ignored it, so `document_correction` resolved to zero recipients.

Fixed in `0030`: recipient resolution now falls through to the parent entity.

> These three are the same class as Phase 06's E20 and Phase 08's dead
> `notify_entity_customer` columns: **a notification rule that reaches nobody is
> valid SQL and useless behaviour.** Only an assertion catches it. P14 now
> asserts recipient count **per rule** — an aggregate would have hidden eight
> dead rules behind one live one.

### 4. `properties.approve` did not exist (Phase 05)

Phase 05 gave the `properties` resource only `view/create/edit/delete`.
Blacklisting a property — a control that invalidates collateral across every
file using it — would have been reachable by `super_admin` alone. Added to the
catalogue in `0022`; the `properties.*` wildcards held by `head_legal` and
`head_technical` pick it up automatically.

### 5–9. Phase 09's own defects

| # | Defect |
|---|---|
| 5 | `decide_legal` / `decide_technical` wrote the rejection reason onto the *review* but not the *application*, so `applications_rejection` fired the instant the bridge set the stage. Same ordering trap Phase 08 documented; both now write the reason first and refuse to decline without a code. |
| 6 | Deficiency numbers were allocated per application but `uq_deficiencies_number` is per company. |
| 7 | `VALIDATION` and `DUPLICATE_RECORD` were never registered in `business_error_codes`, so `raise_business_error()` refused them and turned a handled business rule into an internal error. |
| 8 | `blacklist_property` counted open applications against stages `disbursed` and `withdrawn`, neither of which exists in `application_stage`. |
| 9 | `event_types_domain` has no `property` domain; property master events are Operations. Caught by the CHECK, not by reading. |

None of these would have been found by reading the SQL.

---

## 5. Judgement calls, stated plainly

### `correction_required` was added to the `document_status` enum

Phase 09 Step 5 requires four verification states. The documented DMS flow names
only Approved and Rejected. Folding "correction required" into `rejected` would
have made "why was this rejected?" unanswerable, so the state was added rather
than collapsed. A correction request also **creates a deficiency**, so the
correction cycle lives in one place instead of two parallel mechanisms.

### Risk grades advise; they do not decide

Phase 9 documents L1–L4 and T1–T4 ladders but never says a grade *forces* an
outcome. `legal_grade_guidance()` and `technical_grade_guidance()` return the
documented mapping; `decide_legal` / `decide_technical` still require an officer.
P4 asserts both the mapping **and** that an L4 opinion leaves the review pending.

Making the ladder binding is a one-line change — but it would be an assumption,
and this phase forbids those.

### `hold` does not move the workflow

The file stays in the department while the deficiency is chased, so it remains
in that department's queue and against that department's SLA. Moving it would
make the delay invisible.

### Approval is gated on evidence, not on a checkbox

`decide_technical` refuses to approve without the site visit, the valuation, all
twelve photographs, and zero open blocking deficiencies. Phase 9 makes all four
mandatory; a checklist somebody may skip is not the same as a gate.

---

## 6. Four new questions for the client

Per the instruction to stop and document rather than guess. Full detail in
`docs/21-missing-business-information.md`.

| ID | Question | Impact |
|---|---|---|
| **MB-23** | What are the actual decline reasons for Legal and Technical? | The twelve seeded codes are inferred. They appear in every rejection dropdown and both decline reports. |
| **MB-24** | How many years of title chain are required? | `chain_years_verified` is captured but unvalidated — a 12-year and a 30-year chain are indistinguishable. |
| **MB-25** | What valuation shortfall and construction deviation are tolerable? | Both are captured, neither is checked. `record_valuation` writes the assessed value and recomputes LTV but flags no shortfall. |
| **MB-26** | What is the customer's correction turnaround? | `raise_deficiency` defaults to 48 hours. This drives escalation, and compounds with MB-11 (working week). |

None blocks the code. All four change behaviour once answered, and none was
guessable from the 29 source documents.

---

## 7. Scope discipline

Not implemented, per the exclusions: Finance, Accounts, Commission, Payout,
HRMS, external APIs, MIS, Analytics, Mobile APIs.

Two things deliberately left inert:

- **`panel_vendors.standard_fee`** exists and is unused. Paying advocates and
  valuers is Finance.
- **No panel member is seeded.** No advocate or valuer is named in any source
  document. Seeding invented professionals would put fictional names into every
  assignment screen. The test suite creates its own.

---

## 8. Everything runs through the engines

| Concern | Uses | Not |
|---|---|---|
| Stage movement | `advance_workflow()` | direct `UPDATE` |
| Status changes | `change_status()` | an `if` ladder |
| Assignment | `assign_entity()` | a module assignment table |
| Tasks | `create_task()` | a module task table |
| Timeline | `emit_event()` → automatic | a module timeline |
| Notifications | `notification_rules` | inline send calls |
| Errors | `raise_business_error()` | ad-hoc `RAISE` |
| SLA dates | `add_working_days()` | naive date arithmetic |
| LTV | `compute_ltv()` (Phase 08) | a second implementation |

**No new engine was written.** Phase 09 is five migrations of department logic
and configuration on top of what Phase 06 built — which is the engine working as
designed.

**P15 asserts this structurally**: every Phase 09 application past `draft` has a
matching `application_stage_history` row; no emitted event lacks a registered
type; no deficiency exists outside an application. A direct stage update fails
the first, an unregistered event fails the second.

---

## 9. Open items

### Carried forward from earlier phases

1. **MB-02** — the credit approval ladder still contradicts itself across two
   documents. `approval_matrix` remains unseeded, so `request_approval` fails
   loudly rather than auto-approving.
2. **MB-12** — no lender is named in any of 29 documents. Lender matching stays
   structurally complete and functionally inert.
3. **MB-11** — `add_working_days()` assumes Mon–Fri. Every Phase 09 SLA and
   every deficiency due date derives from it.
4. **No Supabase project.** Realtime and Edge Function deployment remain
   unverified. All SQL is validated against local PostgreSQL 17.2.
5. **Denial logging rolls back with a raise** (Phase 08 §9.5). Unchanged.

### New

6. **MB-23 … MB-26** — §6 above.
7. **Phase 07 is still missing.** Nothing in the system creates applications;
   the pipeline has no entry point. Phase 09's suite builds its own fixtures, as
   Phase 08's does. Whoever builds intake should call
   `start_application_workflow()` and `assign_entity()` after inserting the
   application row — the Phase 09 suite exercises exactly that pair, because
   without the assignment the file is ownerless in a way no real application is.

---

## 10. Files changed

| Category | Count |
|---|---|
| Migrations added | 5 (`0038`–`0042`) |
| Migrations modified | 3 (`0022` `properties.approve`; `0026` parallel-group exit; `0030` recipient resolution) |
| Test files added | 1 |
| Tooling modified | 1 (`apply.ps1` — fifth suite) |
| Docs added | 7 (48–53 + this report) |
| Docs modified | 1 (`21-missing-business-information.md` — MB-23…MB-26) |
| **Application/UI files modified** | **0** |
| **New tables** | **1** (`deficiencies`) |
