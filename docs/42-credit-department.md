# 42 — Credit Department

Phase 08 · Steps 1, 2
Ref: Phase 5 "Credit Department & Credit Underwriting System"

---

## 1. The documented workflow

```
Lead received → Document Verification → Customer Profiling → Income Assessment
→ Credit Bureau Check → Banking Analysis → Property Assessment (if applicable)
→ Eligibility Calculation → Lender Matching → Risk Assessment
→ Credit Recommendation → Operations
```

The tables for each step were created in Phase 04:

| Step | Table |
|---|---|
| Income assessment | `income_assessments` |
| Bureau check | `credit_bureau_reports` |
| Banking analysis | `banking_analyses` |
| Existing liabilities | `customer_liabilities` |
| Eligibility + decision | `credit_assessments` |
| Lender matching | `lender_recommendations` |
| Policy exceptions | `policy_deviations` |

Phase 08 adds the **functions** that drive them. Almost no new schema — that is
the engine working as intended.

---

## 2. Assessment is versioned, never overwritten

`submit_credit_assessment()` creates a **new row** and supersedes the previous
one:

```sql
select coalesce(max(version),0)+1 into v_version ...;
update credit_assessments set is_current = false where application_id = ... ;
insert into credit_assessments (..., version, is_current) values (..., v_version, true);
```

Ref: Phase 5 — *"Version history of recommendations"*. A file re-assessed after
a query keeps its original assessment intact, so "what did we know when we
recommended this lender?" stays answerable months later.

The function computes FOIR, LTV and the proposed EMI from the inputs and stores
them on the row, so a later rate change never retroactively alters a recorded
decision.

*Verified: L3 — version 1 created, marked current, EMI derived.*

---

## 3. Credit decisions (Phase 5 §12)

Five documented outcomes, each mapped to a workflow transition:

| Decision | Stage | Action | Permission |
|---|---|---|---|
| `recommended` | `credit_approved` | forward | `credit.approve` |
| `recommended_with_conditions` | `credit_approved` | forward | `credit.approve` |
| `hold` | `on_hold` | hold | `credit.edit` |
| `query` | `documents_pending` | backward | `credit.edit` |
| `declined` | `rejected` | reject | `credit.reject` |

`record_credit_decision()` does the mapping; the workflow engine enforces the
permission and the legality of the move. The module contains no
`if stage == 'x'` ladder.

### A permission gap this phase found

`credit_manager` was seeded with `credit.approve` but **not** `credit.reject`.
A manager trusted to sanction a file could not decline one — every rejection
would have escalated to the Head of Credit for no reason. Declining is the
lower-risk action of the two.

Fixed in `0022`. Caught by test L4, not by reading the mapping.

---

## 4. Risk grade is an input

Phase 5 §11 defines grades A–E with descriptions:

| Grade | Description | Action |
|---|---|---|
| A | Excellent | Fast track |
| B | Good | Normal approval |
| C | Moderate risk | Additional review |
| D | High risk | Senior approval |
| E | Decline | Reject |

**It states no numeric criteria** — no CIBIL band, no FOIR threshold, no income
multiple. So the system does not compute a grade.

Deriving one from invented thresholds would embed a credit policy nobody at
Borofirst has approved, and it would look authoritative in every report. The
credit officer supplies the grade; the system records, versions and audits it,
and the officer remains accountable for it.

---

## 5. Approval authority — deliberately not seeded

Phase 5 §13 and *"Borofirst required information 2"* §9 give **contradictory**
credit approval ladders:

| Loan amount | *required information 2* §9 | *Phase 5* §13 |
|---|---|---|
| Up to ₹25 Lakh | Credit Executive | **Credit Manager** |
| ₹25–75 Lakh | Credit Manager | **Senior Credit Manager** |
| ₹75 L – ₹2 Cr | Senior Credit Manager | **Head — Credit** |
| Above ₹2 Cr | Head Credit / Committee | Credit Committee |

Offset by exactly one seniority level throughout. Under one reading a Credit
Executive may commit the firm to ₹25 lakh alone; under the other they may
approve nothing.

**`approval_matrix` is therefore not seeded for `credit_decision`.**

Consequence: calling `request_approval('credit_decision', ...)` raises
`NO_APPROVAL_AUTHORITY` and deletes the request. That is the correct failure —
auto-approving because nobody configured an authority is how unapproved lending
happens.

The engine is ready; the ladder needs one decision from the client. Tracked as
**MB-02**. A proposed seed is in
`database/seed/pending_client_confirmation/`, deliberately outside the
migration chain.

---

## 6. Lender recommendation

`recommend_lenders()` evaluates the customer against `lender_products` caps —
amount band, max FOIR, max LTV — and writes ranked `lender_recommendations`.

Phase 5 §10 shows a match table with percentages but **no algorithm**, and no
document names a single empanelled lender or a real policy cutoff (**MB-12**).
So the scoring uses only the headline caps, and the function returns **zero
recommendations** until lenders and policies are loaded.

Zero results mean *unconfigured*, not *ineligible*. The comment on the function
says so, because a silent empty list is otherwise indistinguishable from a
correct rejection.

`select_lender()` marks the chosen recommendation and writes the lender onto the
application.

---

## 7. Queues (Step 1)

```sql
select * from credit_queue('mine');       -- assigned to me
select * from credit_queue('department'); -- everything at credit_review
select * from credit_queue('urgent');     -- high/urgent priority or SLA-breached
select * from credit_queue('returned');   -- sent back from a later stage
select * from credit_queue('today');      -- arrived today
select * from credit_queue('completed');  -- decided
```

Each row carries the SLA target, an `is_overdue` flag, days in stage, current
risk grade and assignee. Ordered urgent → high → medium → low, then by SLA.

`returned` is detected by looking for a stage-history row whose `from_stage` is
a *later* department — Operations, Legal, Technical or Banking. That is what
"returned" actually means operationally.

---

## 8. Dashboard (Step 13)

`credit_dashboard(from, to)` returns, in one call:

- `pending`, `today_received`, `approved`, `rejected`
- `approval_rate` (%)
- `avg_processing_hours` — from `application_stage_history.duration_seconds`,
  so it measures real dwell time, not a proxy
- `overdue` — open SLA trackers past target
- `risk_distribution` — count by grade
- `employee_productivity` — assessed and approved counts per officer

---

## 9. Reports (Step 14)

`report_credit(from, to)` — one row per current assessment with requested vs
eligible amount, FOIR, LTV, grade, decision, officer and turnaround hours.

`report_employee_productivity()` — spans Credit and Banking, so Credit output
can be compared against downstream sanction rates rather than measured in
isolation.

---

## 10. Authority separation

*Verified: L11.* A Banking Executive cannot perform a credit assessment; a
telecaller can do neither. Both refusals raise `PERMISSION_DENIED` and are
recorded to `audit.authorization_denials`.

> **Caveat worth knowing:** when a permission check raises, the RAISE aborts the
> surrounding transaction and the denial INSERT rolls back with it. The row
> survives only when the caller catches the error and lets the transaction
> commit — which the Edge Function layer does before returning 403. Test L11b
> verifies the logging path directly rather than through a raise, because
> asserting it through a raise would assert something untrue.
