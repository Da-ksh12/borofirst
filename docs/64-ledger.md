# 64 — Ledger

**Phase 10 · Step 7**
Migration: `database/migrations/0044_payout_engine_and_ledger.sql`
Tests: `financial_operations_test.sql` — F7, F9, F11, F12

---

## 1. Immutability is enforced, not asserted

The brief says *"Ledger must be immutable."* A comment saying so is not
immutability. Three triggers make it true:

| Trigger | Enforces |
|---|---|
| `trg_journal_entries_immutable` | A posted entry cannot be updated or deleted |
| `trg_journal_lines_immutable` | Lines of a posted entry cannot be changed |
| `trg_journal_lines_balanced` | Debits must equal credits (deferred to commit) |

`is_posted` is the boundary: a draft may be corrected, a posted entry may not.
Un-posting is blocked too — it is the same violation wearing a different hat.

**F7 asserts all three** by attempting an UPDATE, a DELETE and a line change on
a posted entry, and requiring each to raise.

The only lawful correction is a **contra entry** (`reverse_journal_entry`),
which leaves both the original and the correction visible.

---

## 2. Double entry

`post_journal_entry(narration, lines, source_type, source_id, entry_date)`.

Lines name accounts by **code**, not UUID, so a posting rule stays readable:

```sql
post_journal_entry('Payout PO-202608-00001', jsonb_build_array(
  jsonb_build_object('account','2000','type','debit', 'amount', 17500),
  jsonb_build_object('account','1000','type','credit','amount', 17500)
), 'payout', v_payout_id);
```

The entry is created unposted, lines are added, then it is marked posted. That
order matters — the immutability trigger would otherwise block its own lines,
and the balance check only applies once posted.

The balance is checked **twice**: eagerly in `post_journal_entry` so the error
names the amounts, and again by the deferred constraint trigger so nothing can
bypass the function.

---

## 3. Chart of accounts

Seeded in 0044. These are **account structures, not rates** — that commission
payable is a liability is accounting, not client policy, so seeding them invents
nothing.

| Code | Account | Type |
|---|---|---|
| 1000 | Bank Accounts | asset |
| 1100 | Commission Receivable | asset |
| 1200 | TDS Receivable | asset |
| 1300 | Advances to Partners | asset |
| 2000 | Commission Payable — Partners | liability |
| 2100 | Incentive Payable — Employees | liability |
| 2200 | GST Payable | liability |
| 2300 | TDS Payable | liability |
| 2400 | Clawback Provision | liability |
| 4000 | Commission Income — Lenders | income |
| 4100 | Other Income | income |
| 5000 | Partner Commission Expense | expense |
| 5100 | Employee Incentive Expense | expense |
| 5200 | Bank Charges | expense |
| 5300 | Write-offs | expense |

---

## 4. Standard postings

### Commission accrual — TWO entries, not one

```
Dr  1100 Commission Receivable      Cr  4000 Commission Income
Dr  5000 Partner Commission Expense Cr  2000 Commission Payable
```

Separate because what Borofirst **earns from** the lender and what it **owes**
the partner are independent obligations. The margin between them is the business
model (MB-01 item 5).

### Payout — money leaving

```
Dr  2000 Commission Payable  (clearing the liability)
Dr  2300 TDS Payable         (only when TDS was withheld)
  Cr  1000 Bank Accounts     (cash out)
```

TDS withheld is not paid to the partner but **is** owed to the state, so it
moves to a liability rather than vanishing.

### Lender receipt — money arriving

```
Dr  1000 Bank Accounts
  Cr  1100 Commission Receivable
```

---

## 5. Sign convention

`ledger_balance()` and `ledger_trial_balance()` return balances in their
**natural** direction:

- **Assets and expenses** increase on the debit side
- **Liabilities, income and equity** increase on the credit side

Returning a raw debit-minus-credit would show every liability as negative, which
reads as an error to anyone who has used an accounting system.

**F9 asserts** the bank balance *decreases* after a payout and **F11** that it
*increases* after a receipt — the sign convention proved in both directions.

---

## 6. Trial balance

`ledger_trial_balance(as_of)` returns every active account with its debit total,
credit total and natural balance.

**F12 asserts the trial balance nets to zero.** This is the single strongest
structural check available on a double-entry ledger: if it drifts, a posting
escaped the balance trigger.

It is also surfaced on the Accounts dashboard as `trial_balance_check`, so a
drift is visible to an operator rather than buried in a test — an unbalanced
ledger is a data-integrity alarm, not a metric.

---

## 7. Atomicity

`confirm_payout_payment()` does three things in one transaction:

1. Marks the payout `completed` with its UTR
2. Marks every settled earning `paid`
3. Posts the double entry

If the posting fails, none of it happened. **F15 asserts the converse
structurally**: every completed payout must have a posted journal entry, and
every paid earning must sit in exactly one payout.

---

## 8. Reading

| Function | Returns |
|---|---|
| `ledger_balance(code, as_of)` | One account's natural balance |
| `ledger_trial_balance(as_of)` | Every account: debits, credits, balance |
| `ledger_entries(from, to, code, limit)` | Line-level detail with counterparty |

---

## 9. Permissions

The `ledger` resource did not exist before this phase — `financials.edit` was
doing double duty for "adjust a figure" and "post to the general ledger", which
are not the same authority.

| Permission | Meaning |
|---|---|
| `ledger.view` | Read the ledger and trial balance |
| `ledger.create` | Post a journal entry |
| `ledger.approve` | Reverse a posted entry |
| `ledger.export` | Export ledger data |

Expressed in the existing action vocabulary rather than by widening the Phase 04
`permissions_action_allowed` constraint. Granted to `cfo`, `finance_manager`,
`accounts_manager`, `payout_manager`, `accounts_executive`, `md`, `ceo` and
`internal_auditor` (read-only) as appropriate.
