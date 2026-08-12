# PHASE 10 — COMPLETION REPORT

**Financial Operations System**
Date: 2026-08-07
Status: **Engine complete and verified. Inert until the client supplies commission rates.**

---

## 1. Verified build

```
.\database\apply.ps1    →  47 migrations, 6 suites, ALL SUITES PASSED
tables=184  policies=359  triggers=179  permissions=147  roles=56  mappings=858
```

| Metric | Phase 09 | **Phase 10** |
|---|---|---|
| Tables | 184 | **184** (no new schema — Phase 04 built it) |
| Triggers | 176 | **179** (+3 ledger integrity) |
| Permissions | 143 | **147** (+4 `ledger.*`) |
| Functions | 412 | **445** (+33) |
| Event types | 97 | **114** (+17) |
| Test assertions | 78 | **93** (+15) |

### Phase 10 suite — 15 assertions

```
PASS F1  unconfigured engine refuses to pay (MB-01 honoured)
PASS F2  resolution: specificity, approval and effective dating all honoured
PASS F3  percentage, fixed, cliff (24000) and marginal (29000) all exact
PASS F4  calculation correct, tax zero-by-design, recalculation idempotent
PASS F5  hierarchy override walks 2 levels; pays nothing without a rule
PASS F6  authority separated; reversal is a contra, original never mutated
PASS F7  ledger balances, is immutable, and corrects only by contra
PASS F8  payout created, no double-pay, matrix seeded, maker-checker enforced
PASS F9  payment confirmed, ledger posted, earnings settled atomically
PASS F10 failure requires a reason; retry clears it; paid is terminal
PASS F11 lender receipt recorded, reconciled and posted to the ledger
PASS F12 trial balance nets to zero across every posted entry
PASS F13 both dashboards complete; all reports and search execute
PASS F14 every finance and accounts queue scope executes
PASS F15 events catalogued, payments single-sourced, ledger complete
```

All five earlier suites still pass unchanged.

---

## 2. ⚠ The headline: the engine ships with zero rates

**Every commission figure in the client's Phase 10 document is labelled
"Example".** Verified directly against the source `.docx`, not from the register:

> **Percentage Based** — *Example:* Home Loan = 0.35%, LAP = 0.75%, Business Loan = 2.00%
> **Fixed Amount** — *Example* ₹5,000 per login, ₹10,000 per disbursement
> **Slab-wise** — *Example* ₹0–50 Lakh, ₹50 Lakh–1 Crore, ₹1–5 Crore, Above ₹5 Crore

The slab bands are given **with no rate attached to any of them**.

So `commission_rules` has **zero rows**, and `calculate_commissions()` raises
`NO_COMMISSION_RULE` rather than defaulting. **F1 fails the build if rules are
ever seeded**, because a default rate would pay partners an invented number and
look authoritative doing it.

This is the same posture as `approval_matrix` for credit (MB-02) and the lender
panel (MB-12): structurally complete, functionally inert, failing loudly.

**One decision unblocks it.** The engine, the slab arithmetic, the hierarchy
walk and the tax split are all built and tested.

---

## 3. What WAS documented, and is now live

The Phase 10 document contains exactly one concrete financial rule, and it is
seeded:

| Amount | Authority | Status |
|---|---|---|
| Up to ₹25,000 | Finance Manager | ✅ Seeded |
| ₹25,001–₹1,00,000 | CFO | ✅ Seeded |
| Above ₹1,00,000 | MD / CFO | ✅ Seeded (either may approve — MB-28) |

Also documented and implemented:

- **Commission workflow** — Loan Disbursed → Lender Confirms Payout → Invoice
  Verification → Calculation → Finance Approval → Partner Approval → Bank
  Transfer → Payment Confirmation
- **Accounting workflow** — Bank Payout Received → Accounts Verification → GST
  Entry → Commission Entry → Expense Entry
- **All ten calculation dimensions** (product, lender, branch, state, partner
  category, employee role, loan amount, disbursed amount, campaign, effective
  date)

---

## 4. Delivered

| Migration | Contents |
|---|---|
| `0043_commission_engine.sql` | Rule resolution with weighted specificity, percentage/fixed/slab (cliff **and** marginal), tax split, three earning kinds, hierarchy override with cycle guard, approval, reversal-by-contra, adjustment |
| `0044_payout_engine_and_ledger.sql` | Chart of accounts, **3 immutability/balance triggers**, `post_journal_entry`, contra reversal, payout lifecycle (create/approve/pay/fail/retry/bulk), commission accrual posting, balance + trial balance + entry reads |
| `0045_finance_accounts_departments.sql` | Finance queue (10 scopes), file summary, sign-off, lender receipts with explicit allocation, adjustments, accounts queue, both dashboards, 4 reports, cross-entity search |
| `0046_finance_config.sql` | 4 ledger permissions, **the documented approval matrix**, 2 error codes, 17 event types, 10 notification rules, 29 status transitions, 11 reason codes, zero-rate tax placeholder, integrity assertion |

Plus `database/tests/financial_operations_test.sql` (15 assertions) and docs
60–65.

**No new tables.** Phase 04 built the finance schema; Phase 10 is functions and
configuration on top — the engine working as designed.

---

## 5. Defects and design conflicts found

### 1. Negative amounts were forbidden, so reversals were impossible

Phase 04 declared `gross_amount >= 0` and `net_amount >= 0`. Correct for an
ordinary earning, but a **contra entry is negative by definition**.

The alternative — storing reversals as positives and flipping the sign at read
time — puts the sign in every consumer, and the first report that forgets it
overstates commission paid.

Constraints **narrowed, not dropped**: negative is permitted only on a row that
links to what it reverses (`clawback_of_id is not null`).

### 2. `disbursements` has no status column

My first draft gated commission on `status = 'completed'`. There is no such
column — and correctly so: Phase 08 inserts the row only once money has moved
and a UTR exists, so the row's **existence** is the completion. Gate corrected
to `disbursed_on is not null and deleted_at is null`.

### 3. Two role codes did not exist

The config assumed `head_finance` and `finance_executive`. Phase 05 seeded
`finance_manager`, `payout_manager`, `accounts_manager`, `accounts_executive`
and `cfo`. Corrected — an invented role code in a notification rule means the
rule silently reaches nobody.

### 4. `partners` has no `legal_name` / `trade_name`

It has `full_name` / `business_name`. This was **also wrong in
`src/data/commissions.ts` and `src/data/payouts.ts`** from Phase 09.5 — a
runtime bug in the frontend, now fixed in all four places.

### 5. Fixed vocabularies I had to conform to

- `journal_entries_source_type` allows only invoice / receipt / payout /
  commission / payroll / vendor_payment / manual / adjustment
- `permissions_action_allowed` has a closed action list — `ledger.post` and
  `ledger.reverse` became `ledger.create` and `ledger.approve` rather than
  widening a Phase 04 constraint

### 6. Maker-checker was already enforced — and I was fighting it

A Phase 04 trigger refuses to let a payout's preparer approve it. My first test
tripped it. Rather than work around it, **F8 now asserts it explicitly** — it is
the most important control on a money-moving workflow.

---

## 6. Corrections to the brief, stated plainly

### Finance does not compute FOIR

Step 2 asks Finance for "Income Analysis, FOIR, LTV, DTI, Repayment Capacity".
Those are **Credit** functions and Phase 08 built them. The client's own
Department Structure Manual gives Finance "Commission review", "Calculate
partner commissions", "Generate payout statements".

Reimplementing FOIR would be the *"duplicate financial logic"* the brief forbids
two lines later. `finance_file_summary()` **reads** the credit assessment.

### BSM / ZSM / RSM / NSM are employees, not partners

Step 5 asks for partner commission covering "DSA, BSM, ZSM, RSM, NSM, Referral,
Channel Partner, Super Distributor".

| In the brief | Reality (all 29 documents searched) |
|---|---|
| DSA, Referral, Channel Partner | ✅ Documented partner categories |
| **BSM, ZSM, RSM, NSM** | ❌ **Employee sales roles** — National → Zonal → Regional → Business → Area Sales Manager |
| **Super Distributor** | ❌ **Appears in no document** |

This matters structurally: employees earn `employee_incentive`, partners earn
`partner_payable`, with different tax treatment, approval paths and
beneficiaries. Putting sales staff into the partner chain would misclassify
staff remuneration as partner commission. Logged as **MB-32**.

### DTI is not in the documentation

Requested by the brief, absent from every client document (Phase 5 specifies
FOIR and LTV only). Derived and displayed; **no threshold enforced**, because
none exists. Logged as **MB-27**.

---

## 7. Six new register entries

| ID | Question | Severity |
|---|---|---|
| **MB-27** | Is DTI actually used? What threshold? | 🟡 Medium |
| **MB-28** | "MD / CFO" — either, or both? | 🟠 High |
| **MB-29** | The 11 financial reason codes are inferred | 🟠 High |
| **MB-30** | "Partially Paid" / "Refunded" statuses — modelling confirmation | 🟡 Medium |
| **MB-31** | Customer refunds are entirely undefined | 🟠 High |
| **MB-32** | The brief's partner list contradicts the documentation | 🔴 Blocker |

Register now runs to **32 entries**.

### Pre-existing blockers this phase ran into

MB-01 (rates), MB-03 (clawback), MB-05 (TDS/GST) and MB-14 (employee incentive
formulas) were all raised in Phase 02 and all block Phase 10 directly. **Phase
10 added no new financial blockers — it hit the ones already on the register.**

---

## 8. Everything runs through the engines

| Concern | Uses | Not |
|---|---|---|
| Events / timeline | `emit_event()` | a module timeline |
| Notifications | `notification_rules` | inline sends |
| Approvals | `approval_matrix` + `request_approval()` | a hardcoded ladder |
| Audit | Phase 06 triggers | a second audit table |
| Errors | `raise_business_error()` | ad-hoc `RAISE` |
| Ratios | `compute_foir()` / `compute_ltv()` (Phase 08) | a Finance reimplementation |
| Money movement | `post_journal_entry()` | direct balance updates |

**F15 asserts this structurally**: every emitted event is catalogued, every paid
earning sits in exactly one payout, every completed payout has a posted ledger
entry, and every negative earning links to an original.

---

## 9. Open items

### Blocking correct operation

1. **MB-01** — commission rates. The engine pays nothing until answered.
2. **MB-05** — TDS/GST rates. Every net figure is currently gross.
3. **MB-03** — clawback trigger. Manual only.
4. **MB-32** — confirm the partner taxonomy.

### Carried forward

5. **MB-02** — credit approval ladder still contradictory.
6. **MB-12** — no lender named in any document; the test suite creates its own.
7. **Phase 09 migrations `0038`–`0042` are still not deployed** to Supabase, and
   neither are `0043`–`0046`. All need the database password.
8. **Realtime registry** — financial tables need adding to
   `src/realtime/registry.ts` and to `supabase_realtime`.

### Not built, deliberately

9. **Invoice raising** — needs the GST charge mechanism (MB-05).
10. **Employee incentives** — categories documented, formulas not (MB-14). The
    `employee_incentive` rule kind resolves and pays if a rule is configured.
11. **Frontend** — Phase 10 delivered the database layer. The finance/commission
    pages from Phase 09.5 read `commission_earnings` and `payouts` directly and
    should be repointed at these RPCs, exactly as `data/commissions.ts` notes.

---

## 10. Files changed

| Category | Count |
|---|---|
| Migrations added | 4 (`0043`–`0046`) |
| Migrations modified | 0 |
| Test files added | 1 |
| Tooling modified | 1 (`apply.ps1` — sixth suite) |
| Frontend files fixed | 2 (partner column names) |
| Docs added | 7 (60–65 + this report) |
| Docs modified | 1 (register → MB-32) |
| **New tables** | **0** |
