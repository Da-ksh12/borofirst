# 65 — Financial Reports & Dashboards

**Phase 10 · Steps 10, 11, 12, 13, 14**
Migration: `database/migrations/0045_finance_accounts_departments.sql`
Tests: `financial_operations_test.sql` — F13

---

## 1. Reports

| Function | Covers |
|---|---|
| `report_commission(from, to)` | By kind and status: count, gross, GST, TDS, net |
| `report_payout(from, to)` | By beneficiary type and status, with average days to pay |
| `report_revenue(dimension, from, to)` | **One function, five dimensions** |
| `report_outstanding(as_of)` | Receivable and payable with 0-30 / 31-60 / 61-90 / 90+ ageing |
| `ledger_trial_balance(as_of)` | Every account, debit/credit/balance |
| `ledger_entries(from, to, code, limit)` | Line-level detail |

### Revenue is one function, not five

The brief lists Product Revenue, Lender Revenue, Partner Revenue and Employee
Revenue as separate reports. They differ only in the `GROUP BY`, so
`report_revenue(p_dimension)` takes `product | lender | partner | employee |
month`. Five near-identical functions would be five places to fix the same bug.

**F13 asserts every dimension executes.**

Each row returns disbursed count, disbursed amount, revenue earned (from
lenders), commission paid (to partners and staff), and the **net margin** — the
difference, which is the business model.

---

## 2. Dashboards

Covered in doc 60 §4 (Finance) and doc 61 §5 (Accounts). Both are single JSONB
documents rather than row sets, so a screen makes one round trip.

Outstanding figures read from `ledger_balance()` rather than summing operational
tables, so the dashboard and the ledger cannot disagree.

---

## 3. Realtime

Phase 09.5 built the realtime layer (`src/realtime/`). Financial tables are
registered in `TABLE_QUERY_MAP` so a change invalidates exactly the queries it
affects:

| Table | Invalidates |
|---|---|
| `commission_earnings` | commissions, finance queue, dashboards, reports |
| `payouts`, `payout_items` | payouts, accounts queue, dashboards |
| `journal_entries`, `journal_lines` | ledger, accounts dashboard |
| `lender_receipts` | settlements, accounts dashboard, reports |
| `invoices` | settlements, outstanding |

> **Not yet wired.** The registry entries and area subscriptions still need
> adding to `src/realtime/registry.ts` — Phase 10 delivered the database layer.
> The tables also need `ALTER PUBLICATION supabase_realtime ADD TABLE`, which is
> pending the same database password as the Phase 09 migrations (see
> `56-supabase-configuration.md`).

---

## 4. Notifications

Ten rules, registered in 0046, covering exactly when the brief says to notify:

| Event | Reaches |
|---|---|
| `commission.calculated` | Assignee, partner, Finance Manager, CFO |
| `commission.approved` | Partner (via `notify_payload_path`) |
| `commission.disputed` | Assignee, manager, partner, Finance Manager |
| `commission.reversed` | Partner, Finance Manager, CFO — **urgent** |
| `payout.created` | **Pending approvers** (structural — resolves from the amount) |
| `payout.paid` | Partner, Finance Manager — in-app, email **and SMS** |
| `payout.failed` | Finance Manager, Accounts Manager, CFO, partner — **urgent** |
| `accounts.receipt_recorded` | Finance, Accounts, Banking |
| `ledger.entry_reversed` | CFO, Internal Auditor, actor — **urgent** |
| `finance.reviewed` | Assignee |

`payout_pending` uses `notify_pending_approvers`, which reads `approval_steps`
structurally — so it resolves the right approver **from the amount** via the
documented matrix, without a hardcoded role list that would drift.

The 0046 integrity assertion **fails the build** if any of these rules resolves
to zero recipients. That is the Phase 06 E20 finding: a rule that reaches nobody
is valid SQL and useless behaviour.

---

## 5. Audit

Every financial operation is audited by the Phase 06 engine — no Phase 10 code
writes audit rows, because that would be a second implementation.

| Requirement | Provided by |
|---|---|
| Who | `audit_logs.actor_user_id`, plus `approved_by` on the row |
| When | `occurred_at`, plus `approved_at` / `paid_on` |
| Previous / New value | The audit trigger's before/after JSONB |
| Reason | Mandatory on every reversal, dispute, rejection, hold and failure |
| Reference | `source_type` + `source_id` on every journal entry |

The ledger adds a second, stronger guarantee: a posted entry **cannot** be
changed, so the financial record is not merely audited but immutable.
