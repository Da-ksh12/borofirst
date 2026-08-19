/**
 * Financials — company-wide finance overview.
 *
 * Rebuilt from a fully static shell to `finance_dashboard()`/
 * `accounts_dashboard()`/`accounts_queue()` (Phase 10, migration 0045) — real,
 * tested functions that had zero UI callers before this (BUG-06). See
 * docs/RUNTIME_APPLICATION_AUDIT.md RC-4.
 */
import { useState } from "react";
import { TrendingUp, Download, AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { useRealtime } from "@/realtime/hooks.ts";
import { useFinanceDashboard, useAccountsDashboard, useAccountsQueue, type AccountsQueueRow } from "@/data/finance.ts";
import { formatCurrency, formatCurrencyCompact } from "@/data/client.ts";

const SCOPES = [
  { id: "all", label: "All" },
  { id: "payments", label: "Payments" },
  { id: "settlements", label: "Settlements" },
];

export default function FinancialsPage() {
  useRealtime("dashboard");
  const [scope, setScope] = useState("all");
  const finance = useFinanceDashboard();
  const accounts = useAccountsDashboard();
  const records = useAccountsQueue(scope, 200);

  const f = finance.data;
  const a = accounts.data;
  const booksBalanced = a ? Math.abs(a.trial_balance_check) < 0.01 : true;

  const columns: Column<AccountsQueueRow>[] = [
    {
      id: "reference",
      header: "Reference",
      sortable: true,
      value: (r) => r.reference,
      cell: (r) => (
        <div>
          <p className="font-medium">{r.reference ?? "—"}</p>
          {r.record_type && <p className="text-xs text-muted-foreground capitalize">{r.record_type.replace(/_/g, " ")}</p>}
        </div>
      ),
    },
    {
      id: "counterparty",
      header: "Counterparty",
      value: (r) => r.counterparty,
      cell: (r) => <Cell value={r.counterparty} />,
    },
    {
      id: "amount",
      header: "Amount",
      sortable: true,
      align: "right",
      value: (r) => r.amount,
      cell: (r) => <span className="font-medium">{formatCurrency(r.amount)}</span>,
    },
    {
      id: "due_or_date",
      header: "Date",
      sortable: true,
      hideOnMobile: true,
      value: (r) => r.due_or_date,
      cell: (r) => (r.due_or_date ? <span className="text-xs">{new Date(r.due_or_date).toLocaleDateString("en-IN", { dateStyle: "medium" })}</span> : <Cell value={null} />),
    },
    {
      id: "status",
      header: "Status",
      sortable: true,
      value: (r) => r.status,
      cell: (r) => (
        <span className={r.is_overdue ? "inline-flex items-center gap-1" : undefined}>
          <StatusChip status={r.status ?? undefined} size="sm" />
          {r.is_overdue && <AlertTriangle className="size-3 text-danger" />}
        </span>
      ),
    },
  ];

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Financials"
        subtitle="Financial overview — revenue, commissions, payouts, and reconciliation."
        icon={TrendingUp}
        iconColor="oklch(0.54 0.15 155)"
        actions={
          <button
            type="button"
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg px-3 py-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export
          </button>
        }
      />

      {finance.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Today's Revenue" value={formatCurrencyCompact(f?.today_revenue ?? 0)} tone="success" />
          <StatCard label="Disbursed" value={formatCurrencyCompact(f?.disbursed_amount ?? 0)} tone="info" />
          <StatCard
            label="Pending Commission"
            value={formatCurrencyCompact(f?.pending_commission ?? 0)}
            tone="warning"
            deltaLabel=""
          />
          <StatCard label="Pending Payouts" value={formatCurrencyCompact(f?.pending_payout ?? 0)} tone="warning" />
        </div>
      )}

      {!accounts.isLoading && a && !booksBalanced && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-danger-border bg-danger-bg px-4 py-3 text-sm text-danger">
          <AlertTriangle className="size-4 shrink-0" />
          Ledger does not balance — trial balance check is {formatCurrency(a.trial_balance_check)}, expected ₹0.
        </div>
      )}

      <ScopeTabs scopes={SCOPES} value={scope} onChange={setScope} />

      <DataTable
        data={records.data}
        columns={columns}
        getRowId={(r) => r.record_id}
        isLoading={records.isLoading}
        error={records.error as Error | null}
        onRetry={() => void records.refetch()}
        caption="Financial records"
        searchPlaceholder="Search by reference or counterparty…"
        exportFileName="financial-records"
        emptyState={<PresetEmptyState preset="queue" />}
      />
    </div>
  );
}
