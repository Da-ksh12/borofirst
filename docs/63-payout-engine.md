# 63 — Payout Engine

**Phase 10 · Steps 6, 8**
Migration: `database/migrations/0044_payout_engine_and_ledger.sql`
Tests: `financial_operations_test.sql` — F8, F9, F10

---

## 1. The approval matrix IS documented

Phase 10 §Payout Approval Matrix, verbatim:

| Amount | Approval Authority |
|---|---|
| Up to ₹25,000 | Finance Manager |
| ₹25,001–₹1,00,000 | CFO |
| Above ₹1,00,000 | MD / CFO |

**This is the one financial threshold the client states outright**, so unlike
the commission rates (MB-01) it is seeded into `approval_matrix` in 0046. Unlike
the credit ladder (MB-02) it appears once and does not contradict itself.

**F8 asserts** an authority is configured for the amount being approved.

> **One reading was required.** The top band names two authorities, "MD / CFO".
> Read as *either may approve*, not both: nothing indicates dual sign-off, and
> requiring two would stall every large payout. Implemented as two rows at the
> **same level** — two levels would mean both must approve. Flagged as MB-28.

---

## 2. Payout ≠ commission earning

A payout settles **many** earnings in one transfer; `payout_items` is the join.

They are separate tables because the transfer carries the payment instrument —
method, UTR, paid date, failure reason — which does not belong on an individual
earning.

`uq_payout_items_earning` guarantees an earning can be paid **at most once**, so
a double payment is impossible even under a concurrent request. **F8 asserts**
that a second `create_payout` for the same beneficiary finds nothing.

---

## 3. Lifecycle

```
create_payout          draft → pending_approval   (only `approved` earnings)
decide_payout          → approved | cancelled | on_hold
confirm_payout_payment → completed  + ledger posting  (UTR mandatory)
fail_payout            → failed     (reason mandatory)
retry_payout           → approved
```

| Rule | Behaviour |
|---|---|
| Empty batch | The shell is deleted and `VALIDATION` raised, rather than leaving a zero payout to approve |
| Rejection | Releases its earnings back to `approved` so they can be paid on a corrected batch — leaving them `payable` would strand the money |
| UTR | Mandatory on confirmation; it is how the transfer is reconciled later |
| Failure reason | Mandatory; it is what the retry is based on |
| Retry | Returns to `approved`, not to re-approval — the amount and beneficiary have not changed, only the transfer failed. Forcing a second approval for a bank timeout trains approvers to click through |
| Paid is terminal | `fail_payout` on a completed payout raises `APPROVAL_CLOSED`; reverse the ledger entry instead |

**F10 asserts** the reason requirement, that retry clears the stale failure
reason, and that a paid payout cannot be marked failed.

---

## 4. Segregation of duties

A Phase 04 trigger refuses to let the **preparer** approve their own payout.
This is the single most important control on a money-moving workflow, and
**F8 asserts it explicitly** rather than working around it — the test creates
the batch as `finance_manager` and approves it as `cfo`.

---

## 5. Bulk operations

`approve_payouts_bulk(ids[], notes)` wraps each payout in its own
sub-transaction. One bad payout does not abort the batch; the result reports
`approved`, `failed` and per-payout errors.

---

## 6. Payment tracking

`payouts` carries every field the brief lists:

| Requirement | Column |
|---|---|
| Reference Number | `payout_number` |
| Transaction ID | `utr_reference` |
| Payment Date | `paid_on` |
| Bank | `payment_method` + the beneficiary's bank account |
| Remarks | `notes`, `failure_reason` |

Statuses map to the `payout_status` enum: `draft`, `pending_approval`,
`approved`, `processing`, `completed`, `failed`, `cancelled`, `on_hold`.

> **Naming note.** The brief asks for "Partially Paid" and "Refunded". Neither
> is in the enum. A partial settlement is modelled as **two payouts** rather
> than one partial status, so each transfer keeps its own UTR — a single row
> with a running balance loses the bank references. A refund is a **contra
> ledger entry**. Flagged as MB-30 if the client expects the statuses instead.
