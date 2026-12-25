/**
 * Finance and Accounts department data.
 *
 * Phase 10 built these functions, tested them with 15 assertions and deployed
 * them. Every one has returned HTTP 200 in production since — and until this
 * module, **not one had a caller**. The backend had outrun the frontend by two
 * full phases (BUG-06).
 *
 * As elsewhere in `src/data`, nothing is recomputed client-side. `finance_dashboard()`
 * already applies the caller's scope, `accounts_dashboard()` already proves the
 * trial balance, and the commission engine already refuses to pay without a
 * configured rule. The client calls and renders.
 *
 * Row types mirror each function's actual JSON payload, captured from the live
 * project rather than inferred from the migration — several fields are
 * nullable in practice (`approval_rate` is null with no denominator) and a
 * type that claimed otherwise would be a lie the compiler enforced.
 */
import { useQuery } from "@tanstack/react-query";
import { rpc } from "./client.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";
import { QK } from "@/realtime/registry.ts";

// ── Dashboards ───────────────────────────────────────────────────────────────

/** `finance_dashboard(p_from, p_to)` — 0045_finance_accounts_departments.sql */
export type FinanceDashboard = {
  period: { from: string; to: string };
  today_revenue: number;
  today_commission: number;
  pending_commission: number;
  pending_commission_count: number;
  pending_payout: number;
  pending_payout_count: number;
  disbursed_amount: number;
  recovery: number;
  /** Null when no decisions fell in the period — no denominator, not zero. */
  approval_rate: number | null;
  outstanding_receivable: number | null;
  outstanding_payable: number | null;
};

/** `accounts_dashboard(p_as_of)` — 0045_finance_accounts_departments.sql */
export type AccountsDashboard = {
  as_of: string;
  /** One row per account with a balance, in the natural sign of the account (an asset's balance is debit - credit, a liability's or income's is credit - debit). */
  ledger_summary: Array<{
    code: string;
    name: string;
    type: string;
    balance: number;
  }>;
  payment_status: {
    pending: number;
    approved: number;
    processing: number;
    completed: number;
    failed: number;
  };
  settlement_status: {
    invoices_raised: number;
    partially_settled: number;
    settled: number;
    overdue: number;
  };
  pending_adjustments: number;
  /**
   * Sum of every ledger entry. A double-entry book that balances returns 0.00.
   * Anything else means the books are broken and needs a human immediately —
   * render it as an alarm, not a statistic.
   */
  trial_balance_check: number;
};

export function useFinanceDashboard(from?: string, to?: string) {
  return useQuery({
    queryKey: [...QK.dashboard, "finance", from ?? null, to ?? null],
    enabled: isSupabaseConfigured,
    queryFn: () =>
      rpc<FinanceDashboard>("finance_dashboard", {
        ...(from ? { p_from: from } : {}),
        ...(to ? { p_to: to } : {}),
      }),
  });
}

export function useAccountsDashboard(asOf?: string) {
  return useQuery({
    queryKey: [...QK.dashboard, "accounts", asOf ?? null],
    enabled: isSupabaseConfigured,
    queryFn: () =>
      rpc<AccountsDashboard>("accounts_dashboard", asOf ? { p_as_of: asOf } : {}),
  });
}

// ── Queues ───────────────────────────────────────────────────────────────────

/**
 * `finance_queue(p_scope, p_limit)` — 0045.
 *
 * ⚠ This is a COMMISSION EARNINGS queue, not an application queue. The name
 * suggests otherwise and an earlier draft of this file typed it as
 * applications; the shape below is taken from the function's actual
 * `RETURNS TABLE` declaration, verified against the deployed function.
 */
export type FinanceQueueRow = {
  earning_id: string;
  application_id: string | null;
  application_number: string | null;
  customer_name: string | null;
  partner_name: string | null;
  employee_name: string | null;
  rule_kind: string | null;
  product_name: string | null;
  lender_name: string | null;
  base_amount: number | null;
  gross_amount: number | null;
  net_amount: number | null;
  status: string | null;
  period: string | null;
  days_pending: number | null;
  created_at: string;
};

/** Scopes `finance_queue` accepts; anything else returns an empty set. */
export const FINANCE_QUEUE_SCOPES = [
  "pending", "approved", "rejected", "returned", "paid",
  "clawed_back", "today", "partner", "employee", "receivable",
] as const;

/**
 * `accounts_queue(p_scope, p_limit)` — 0045.
 * Scope is one of `payments` | `settlements` | `all`.
 */
export type AccountsQueueRow = {
  record_id: string;
  record_type: string | null;
  reference: string | null;
  counterparty: string | null;
  amount: number | null;
  status: string | null;
  due_or_date: string | null;
  is_overdue: boolean | null;
  created_at: string;
};

export function useFinanceQueue(scope = "pending", limit = 50) {
  return useQuery({
    queryKey: [...QK.departmentQueue, "finance", scope, limit],
    enabled: isSupabaseConfigured,
    queryFn: () =>
      rpc<FinanceQueueRow[]>("finance_queue", { p_scope: scope, p_limit: limit }),
  });
}

export function useAccountsQueue(scope = "payments", limit = 50) {
  return useQuery({
    queryKey: [...QK.departmentQueue, "accounts", scope, limit],
    enabled: isSupabaseConfigured,
    queryFn: () =>
      rpc<AccountsQueueRow[]>("accounts_queue", { p_scope: scope, p_limit: limit }),
  });
}

// ── Reports ──────────────────────────────────────────────────────────────────
// Thirteen report functions shipped in Phases 09 and 10 with no UI. These are
// the financial four; the department reports live with their own modules.

export type CommissionReportRow = {
  period: string | null;
  partner_name: string | null;
  product_name: string | null;
  lender_name: string | null;
  earned_count: number | null;
  gross_amount: number | null;
  tax_amount: number | null;
  net_amount: number | null;
};

export type PayoutReportRow = {
  period: string | null;
  beneficiary: string | null;
  payout_count: number | null;
  gross_amount: number | null;
  net_amount: number | null;
  status: string | null;
};

export type RevenueReportRow = {
  dimension_value: string | null;
  disbursed_amount: number | null;
  revenue: number | null;
  commission_paid: number | null;
  net_margin: number | null;
};

export type OutstandingReportRow = {
  party_type: string | null;
  party_name: string | null;
  outstanding_amount: number | null;
  overdue_amount: number | null;
  oldest_days: number | null;
};

export function useCommissionReport(from?: string, to?: string) {
  return useQuery({
    queryKey: [...QK.reports, "commission", from ?? null, to ?? null],
    enabled: isSupabaseConfigured,
    queryFn: () =>
      rpc<CommissionReportRow[]>("report_commission", {
        ...(from ? { p_from: from } : {}),
        ...(to ? { p_to: to } : {}),
      }),
  });
}

export function usePayoutReport(from?: string, to?: string) {
  return useQuery({
    queryKey: [...QK.reports, "payout", from ?? null, to ?? null],
    enabled: isSupabaseConfigured,
    queryFn: () =>
      rpc<PayoutReportRow[]>("report_payout", {
        ...(from ? { p_from: from } : {}),
        ...(to ? { p_to: to } : {}),
      }),
  });
}

/** `p_dimension` is one of product | lender | partner | branch — see 0045. */
export function useRevenueReport(dimension = "product", from?: string, to?: string) {
  return useQuery({
    queryKey: [...QK.reports, "revenue", dimension, from ?? null, to ?? null],
    enabled: isSupabaseConfigured,
    queryFn: () =>
      rpc<RevenueReportRow[]>("report_revenue", {
        p_dimension: dimension,
        ...(from ? { p_from: from } : {}),
        ...(to ? { p_to: to } : {}),
      }),
  });
}

export function useOutstandingReport(asOf?: string) {
  return useQuery({
    queryKey: [...QK.reports, "outstanding", asOf ?? null],
    enabled: isSupabaseConfigured,
    queryFn: () =>
      rpc<OutstandingReportRow[]>("report_outstanding", asOf ? { p_as_of: asOf } : {}),
  });
}

// ── Ledger ───────────────────────────────────────────────────────────────────

export type TrialBalanceRow = {
  account_code: string;
  account_name: string;
  account_type: string | null;
  debit_total: number | null;
  credit_total: number | null;
  balance: number | null;
};

export function useTrialBalance(asOf?: string) {
  return useQuery({
    queryKey: [...QK.reports, "trial-balance", asOf ?? null],
    enabled: isSupabaseConfigured,
    queryFn: () =>
      rpc<TrialBalanceRow[]>("ledger_trial_balance", asOf ? { p_as_of: asOf } : {}),
  });
}

/** `ledger_entries(p_from, p_to, p_account_code, p_limit)` — 0044. Individual
 *  journal lines; `useTrialBalance` above is the per-account summary. */
export type LedgerEntryRow = {
  entry_id: string;
  entry_number: string;
  entry_date: string;
  narration: string | null;
  account_code: string;
  account_name: string;
  entry_type: string;
  amount: number;
  source_type: string | null;
  partner_name: string | null;
};

export function useLedgerEntries(from?: string, to?: string, accountCode?: string, limit = 200) {
  return useQuery({
    queryKey: [...QK.reports, "ledger-entries", from ?? null, to ?? null, accountCode ?? null, limit],
    enabled: isSupabaseConfigured,
    queryFn: () =>
      rpc<LedgerEntryRow[]>("ledger_entries", {
        ...(from ? { p_from: from } : {}),
        ...(to ? { p_to: to } : {}),
        ...(accountCode ? { p_account_code: accountCode } : {}),
        p_limit: limit,
      }),
  });
}
