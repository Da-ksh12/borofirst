/**
 * Ledger — general ledger journal entries.
 *
 * Rebuilt from a fully static shell to `ledger_entries()`/`accounts_dashboard()`
 * (Phase 10, migration 0044/0045) — real, tested functions with no prior UI
 * caller. See docs/RUNTIME_APPLICATION_AUDIT.md RC-4.
 */
import { useMemo } from "react";
import { BookOpen, Download, AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { useRealtime } from "@/realtime/hooks.ts";
import { useLedgerEntries, useAccountsDashboard, type LedgerEntryRow } from "@/data/finance.ts";
import { formatCurrency } from "@/data/client.ts";

export default function LedgerPage() {
  useRealtime("dashboard");
  const entries = useLedgerEntries(undefined, undefined, undefined, 300);
  const accounts = useAccountsDashboard();

  const stats = useMemo(() => {
    const rows = entries.data ?? [];
    const debit = rows.filter((r) => r.entry_type === "debit").reduce((a, r) => a + r.amount, 0);
    const credit = rows.filter((r) => r.entry_type === "credit").reduce((a, r) => a + r.amount, 0);
    return { total: rows.length, debit, credit };
  }, [entries.data]);

  const a = accounts.data;
  const booksBalanced = a ? Math.abs(a.trial_balance_check) < 0.01 : true;

  const columns: Column<LedgerEntryRow>[] = [
    {
      id: "entry_date",
      header: "Date",
      sortable: true,
      value: (r) => r.entry_date,
      cell: (r) => <span className="text-xs">{new Date(r.entry_date).toLocaleDateString("en-IN", { dateStyle: "medium" })}</span>,
    },
    {
      id: "account_name",
      header: "Account",
      sortable: true,
      value: (r) => r.account_name,
      cell: (r) => (
        <div>
          <p className="font-medium">{r.account_name}</p>
          <p className="text-xs text-muted-foreground font-mono">{r.account_code}</p>
        </div>
      ),
    },
    {
      id: "narration",
      header: "Description",
      value: (r) => r.narration,
      cell: (r) => <Cell value={r.narration} />,
    },
    {
      id: "entry_type",
      header: "Debit",
      align: "right",
      value: (r) => (r.entry_type === "debit" ? r.amount : null),
      cell: (r) => (r.entry_type === "debit" ? <span className="font-medium">{formatCurrency(r.amount)}</span> : <Cell value={null} />),
    },
    {
      id: "credit_amount",
      header: "Credit",
      align: "right",
      value: (r) => (r.entry_type === "credit" ? r.amount : null),
      cell: (r) => (r.entry_type === "credit" ? <span className="font-medium">{formatCurrency(r.amount)}</span> : <Cell value={null} />),
    },
    {
      id: "entry_number",
      header: "Entry #",
      hideOnMobile: true,
      value: (r) => r.entry_number,
      cell: (r) => <span className="font-mono text-xs">{r.entry_number}</span>,
    },
  ];

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Ledger"
        subtitle="Double-entry accounting ledger — last 30 days of journal entries."
        icon={BookOpen}
        iconColor="oklch(0.45 0.14 175)"
        actions={
          <button
            type="button"
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg px-3 py-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export Ledger
          </button>
        }
      />

      {entries.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Total Entries" value={stats.total} tone="info" />
          <StatCard label="Total Debits" value={formatCurrency(stats.debit)} tone="progress" />
          <StatCard label="Total Credits" value={formatCurrency(stats.credit)} tone="progress" />
          <StatCard label="Books" value={booksBalanced ? "Balanced" : "Out of balance"} tone={booksBalanced ? "success" : "danger"} />
        </div>
      )}

      {!accounts.isLoading && a && !booksBalanced && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-danger-border bg-danger-bg px-4 py-3 text-sm text-danger">
          <AlertTriangle className="size-4 shrink-0" />
          Ledger does not balance — trial balance check is {formatCurrency(a.trial_balance_check)}, expected ₹0.
        </div>
      )}

      <DataTable
        data={entries.data}
        columns={columns}
        getRowId={(r) => r.entry_id}
        isLoading={entries.isLoading}
        error={entries.error as Error | null}
        onRetry={() => void entries.refetch()}
        caption="General ledger"
        searchPlaceholder="Search by account or description…"
        exportFileName="ledger"
        emptyState={<PresetEmptyState preset="reports" />}
      />
    </div>
  );
}
