# 44 — Loan Processing

Phase 08 · Steps 6, 10
**27 stages · 39 transitions · every movement workflow-driven**

---

## 1. Source

Every stage, SLA and routing rule below is traceable to a business document.
Nothing was invented.

| Element | Source |
|---|---|
| Stage list and sequence | Phase 14 LOS — "Loan File Life Cycle" |
| SLA targets | Phase 14 — "SLA & TAT Engine" |
| Credit sub-flow | Phase 5 — "Credit Workflow" |
| Operations sub-flow | Phase 6 — "File Processing Workflow" |
| Banking sub-flow | Phase 7 — "Bank Login Workflow" |
| Conditional routing | Phase 14 — "legal/technical only for secured loans" |

Seeded by `0033_loan_processing_workflow.sql` as the `LOAN_APPLICATION`
definition — **data, not code**.

---

## 2. The flow

```
draft → customer_registered → documents_pending → documents_received
      → credit_review ──┬─→ credit_approved → operations_review
                        ├─→ documents_pending   (return for correction)
                        ├─→ rejected            (decline)
                        └─→ on_hold

operations_review ──┬─→ legal_review     ⎫ parallel, secured products only
                    ├─→ technical_review ⎭
                    └─→ login_ready      (unsecured: straight through)

login_ready → logged_in ──┬─→ query_raised → query_resolved ──┐
                          └─→ under_lender_credit ←───────────┘
                                    ├─→ sanctioned → sanction_accepted
                                    └─→ rejected

sanction_accepted → documentation_pending → documentation_complete
   → disbursement_initiated → partially_disbursed → fully_disbursed
   → commission_processed → customer_handover → closed
```

### SLAs (working hours; 1 working day = 8h)

| Stage | SLA | Source |
|---|---|---|
| customer_registered → documents | 16h (2 days) | Phase 14 |
| credit_review | 8h (1 day) | Phase 14 |
| operations_review | 8h (1 day) | Phase 14 |
| legal_review | 24h (3 days) | Phase 14 |
| technical_review | 24h (3 days) | Phase 14 |
| logged_in | 8h (same day) | Phase 14 |
| query_raised | 24h | Phase 14 |
| customer_handover | 16h (2 days) | Phase 14 |

> Computed by `wf_sla_target()`, which honours holidays and skips weekends.
> **See MB-11**: the working week assumes Mon–Fri. If Borofirst works Saturdays,
> every SLA above is currently generous by roughly a day per week.

---

## 3. Conditional routing

Legal and Technical are entered only when the product requires secured review.

`start_application_workflow()` reads `products.requires_legal_review` /
`requires_technical_review` into the instance context:

```json
{ "requires_property_review": true, "requires_legal_review": true, ... }
```

The two stages carry `entry_condition: {"requires_property_review": true}`, so
the workflow engine refuses entry for an unsecured file. They also share
`parallel_group = 'property_review'`, so the file advances only when **both**
report done.

*Verified: L6 (secured file enters Legal), L6b (unsecured file is refused).*

---

## 4. The workflow → application bridge

`advance_workflow()` moves the workflow **instance**. It knows nothing about
`applications` — it is generic across every entity type.

Something must carry that movement back onto the application row, or the
instance and the record drift apart. That mapping is application-specific, so it
lives in Phase 08, not the engine:

```
advance_workflow()
   ↓ updates workflow_instances.current_stage_id
trg_workflow_sync_application            ← Phase 08
   ↓ reads workflow_stages.application_stage
   ↓ sets applications.stage + current_department_id
trg_applications_stage_history           ← Phase 06
   ↓ writes application_stage_history
trg_application_stage_routing            ← Phase 08
   ↓ parks the file on the receiving department's queue
```

`workflow_stages.application_stage` is the mapping — each stage declares which
`application_stage` enum value it represents.

> This bridge did not exist when the Credit engine was first written, and the
> test suite caught it immediately: the workflow advanced while
> `applications.stage` sat at `draft`. Worth naming, because it is exactly the
> seam where a generic engine and a concrete module quietly disagree.

---

## 5. No module writes a stage directly

**L18 asserts this.** Every application whose stage is not `draft` must have a
matching `application_stage_history` row. A direct `UPDATE applications SET
stage = ...` leaves the history short and fails the test.

The only ways a stage changes:

| Action | Function |
|---|---|
| Credit decision | `record_credit_decision()` |
| Lender submission | `submit_to_lender()` |
| Sanction | `record_sanction()` |
| Acceptance | `accept_sanction()` |
| Disbursement | `record_disbursement()` |
| Anything else | `advance_workflow()` |

All of them call `advance_workflow()` internally.

---

## 6. Rejection is reasoned, and ordered

`applications_rejection` CHECK requires `rejection_reason_id` the instant
`stage` becomes `rejected`. Because the bridge sets that stage *inside*
`advance_workflow()`, the reason must be written **before** the advance:

```sql
-- record_credit_decision(), in order:
if p_decision = 'declined' then
  if v_reason is null then raise REASON_REQUIRED; end if;
  update applications set rejection_reason_id = v_reason ... ;
end if;
v_res := advance_workflow(v_inst, 'rejected', 'reject', p_notes);
```

Declining without a reason code is refused outright.

*Verified: L4.*

---

## 7. Money arithmetic

Only formulas that appear in the documentation are computed.

| Function | Formula | Source |
|---|---|---|
| `compute_foir` | (existing EMI + proposed EMI) / net income × 100 | Phase 5 §7 |
| `compute_ltv` | loan / property value × 100 | Phase 5 §8 |
| `compute_emi` | standard reducing-balance | — |
| `customer_existing_emi` | Σ EMI where not closed, not being foreclosed | Phase 5 §5 |

`customer_existing_emi` excludes loans flagged `will_be_foreclosed`, per Phase 5
§5 — including them would understate eligibility on every balance transfer.

Edge cases guarded: zero income yields `null` FOIR (not a divide-by-zero);
zero-interest EMI falls back to straight-line.

*Verified: L2.*

---

## 8. What is deliberately NOT computed

**Risk grade is an input, not a calculation.** Phase 5 §11 names grades A–E with
descriptions ("Excellent", "Good", "Moderate Risk") and **states no numeric
criteria**. Deriving a grade from invented thresholds would put an unowned
credit policy into production. The credit officer supplies it; the system
records, versions and audits it.

**Lender matching returns nothing until policies exist.** `recommend_lenders()`
evaluates `lender_products` caps. No source document names a single lender or
any real FOIR/LTV/CIBIL cutoff (**MB-12**), so the function correctly returns
zero recommendations. Silence means unconfigured, not ineligible.

---

## 9. Test coverage

| Test | Asserts |
|---|---|
| L1 | Workflow starts, context set, auto-routed to Credit |
| L2 | FOIR/LTV/EMI correct, edge cases guarded |
| L3 | Credit approval versions the assessment and advances the stage |
| L4 | Credit rejection is terminal with a reason code |
| L5 | Return for correction enforces a note |
| L6 / L6b | Conditional routing both ways |
| L7 | Bank submission requires `login_ready` |
| L18 | **No stage change bypassed the workflow engine** |

19 assertions, all passing.
