# 61 — Accounts Department

**Phase 10 · Step 3**
Migration: `database/migrations/0045_finance_accounts_departments.sql`
Tests: `financial_operations_test.sql` — F11, F13, F14

---

## 1. Documented workflow

> Bank Payout Received → Accounts Verification → GST Entry → Commission Entry
> → Expense Entry

`record_lender_receipt()` implements the first three steps as one atomic
operation; the commission and expense entries are posted by the commission
accrual (doc 64 §4).

---

## 2. Lender receipts

```sql
record_lender_receipt(lender_id, amount, received_on, reference, allocations, method)
```

**Allocation is explicit, never FIFO.** A lender commonly settles several
invoices in one transfer, sometimes short-paying one of them. Guessing which
invoice a shortfall belongs to creates a reconciliation problem that is very
hard to unpick months later, so the caller states it.

| Rule | Behaviour |
|---|---|
| Reference | Mandatory — it is how the receipt is reconciled |
| Over-allocation | Allocating more than was received raises `VALIDATION` |
| Unallocated | Tracked on the row; `is_reconciled` set only when it reaches zero |
| Ledger | `Dr 1000 Bank` / `Cr 1100 Commission Receivable` |

### The settlement gate

Earnings on settled invoices move to `received_from_lender`. This is the
documented control: §Commission Workflow puts **"Lender Confirms Payout"
before** partner payment, so Borofirst is never out of pocket on a commission
the lender has not yet paid.

---

## 3. Adjustments

`record_adjustment(debit_account, credit_account, amount, reason, …)` posts a
balanced entry with a mandatory reason. It cannot produce an unbalanced ledger —
`post_journal_entry` rejects that before writing.

---

## 4. Queue

`accounts_queue(scope, limit)`:

| Scope | Returns |
|---|---|
| `payments` | Payouts `approved`, `processing` or `failed` |
| `settlements` | Invoices `raised`, `sent` or `partially_paid`, with an overdue flag |
| `disbursements` | Completed disbursements pending reconciliation |
| `all` | Everything above |

---

## 5. Dashboard

`accounts_dashboard(as_of)` returns what the brief lists — ledger summary,
payment status, settlement status, pending adjustments — plus one thing it does
not:

**`trial_balance_check`** must read zero. A non-zero value means a posting
escaped the balance trigger, which is a data-integrity alarm rather than a
metric. It is surfaced on the dashboard rather than buried in a test, because an
operator should see it the same day it happens.

**F13 asserts it reads zero.**

---

## 6. Not implemented — and why

The brief's Step 3 lists **Invoices, Receipts, Adjustments, Refunds**.

- **Invoices** — the `invoices` / `invoice_lines` tables exist (Phase 04) and
  are read by the settlement queue and the outstanding report. Raising an
  invoice needs the GST charge mechanism (forward vs reverse) and the
  place-of-supply rule, neither of which is documented. **MB-05.**
- **Refunds** — modelled as a contra ledger entry via `record_adjustment`,
  not as a separate status. What triggers a refund to a customer, and from which
  account, is not documented. **MB-31.**
