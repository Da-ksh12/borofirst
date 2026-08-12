# 60 — Finance Department

**Phase 10 · Steps 1, 2, 10**
Migration: `database/migrations/0045_finance_accounts_departments.sql`
Tests: `financial_operations_test.sql` — F13, F14

---

## 1. ⚠ A scope correction

Phase 10 Step 2 of the brief asks Finance to perform:

> "Income Analysis, Eligibility Confirmation, Loan Amount Review, FOIR, LTV,
>  DTI, Repayment Capacity"

**Those are Credit functions, and Phase 08 already built them** —
`compute_foir()`, `compute_ltv()`, `compute_emi()`,
`submit_credit_assessment()`, `record_credit_decision()`.

The client's own Department Structure Manual puts underwriting in the Credit
Department and gives Finance:

> "Commission review", "Calculate partner commissions",
> "Generate payout statements", "Bank-wise commission verification",
> "Product-wise commission calculation"

Reimplementing FOIR in Finance would be exactly the *"duplicate financial
logic"* the brief forbids two lines later. So `finance_file_summary()` **reads**
the credit assessment and Finance adds a commercial sign-off on top. If
`compute_foir()` ever changes, this changes with it, because there is one
implementation.

### DTI

Included because the brief asks for it, but **it is not in the client
documentation** — Phase 5 specifies FOIR and LTV only. It is therefore
**derived** from stored figures and displayed, and **no DTI threshold is
enforced anywhere**, because none is documented. See MB-27.

```
dti_percent = (existing_monthly_emi + proposed_emi) × 100 / total_monthly_income
repayment_capacity = total_monthly_income − existing_monthly_emi − proposed_emi
```

---

## 2. Queue

`finance_queue(scope, limit)` — ten scopes, all asserted by F14:

| Scope | Returns |
|---|---|
| `pending` | `calculated`, `pending_approval` |
| `approved` | `approved`, `payable` |
| `rejected` | `cancelled`, `disputed` |
| `returned` | `disputed` |
| `paid` | Settled |
| `clawed_back` | Reversed |
| `today` | Raised today |
| `partner` | Partner payable, awaiting decision |
| `employee` | Employee incentive, awaiting decision |
| `receivable` | What lenders owe Borofirst |

Every row carries the application, customer, beneficiary, product, lender, the
gross/net split, status and ageing.

---

## 3. Sign-off

`record_finance_review(application_id, decision, notes, reason_code)`

| Rule | Behaviour |
|---|---|
| Decisions | `approve` \| `reject` \| `hold` \| `return` |
| Authority | `approve` needs `financials.approve` / `commissions.approve`; the rest need `.edit` — approving releases money, editing does not |
| Notes | **Mandatory on every decision**, including approval — it is the audit record |
| Scope | Moves the commission earnings; never touches the loan's stage, which belongs to the workflow engine |

---

## 4. Dashboard

`finance_dashboard(from, to)` returns exactly what the brief lists:

| Metric | Source |
|---|---|
| Today's Revenue | `lender_receivable` gross raised today |
| Today's Commission | Partner + employee net raised today |
| Pending Commission | Value and count awaiting approval |
| Pending Payout | Value and count not yet paid |
| Disbursed Amount | Completed disbursements in the window |
| Approval Rate | Approved ÷ decided, in the window |
| Outstanding | Receivable (1100) and payable (2000 + 2100), from the ledger |
| Recovery | Clawed-back value in the window |

**Approval rate returns NULL, not zero, when nothing was decided.** Zero would
read as "we reject everything".

Outstanding figures come from `ledger_balance()` rather than summing the
operational tables, so the dashboard and the ledger cannot disagree.

---

## 5. Search

`search_financials()` spans commissions and payouts, filtered by partner,
lender, product, status and date range, with free text over application number,
period, customer name, partner name, payout number and UTR.

Covers every field the brief's Step 12 names except Loan Number and Commission
ID, which are the application number and the earning id respectively.
