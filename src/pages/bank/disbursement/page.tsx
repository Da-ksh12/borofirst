/**
 * Disbursement — individual disbursement tranches.
 *
 * Rebuilt from a fully static shell to `useDisbursements()` (new, data/queues.ts)
 * for the tranche-level list, plus `banking_dashboard()` for the summary tiles
 * — the same real dashboard function `/bank/approvals` already proved live.
 * See docs/RUNTIME_APPLICATION_AUDIT.md RC-4.
 */
import { useMemo } from "react";
import { DollarSign, Download } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { useRealtime } from "@/realtime/hooks.ts";
import { useBankingDashboard, useDisbursements, type DisbursementRow } from "@/data/queues.ts";
import { formatCurrency, formatCurrencyCompact } from "@/data/client.ts";

export default function BankDisbursementPage() {
  useRealtime("banking");
  const list = useDisbursements(200);
  const dashboard = useBankingDashboard();

  const stats = useMemo(() => {
    const rows = list.data ?? [];
    const todayStart = new Date().setHours(0, 0, 0, 0);
    const todayCount = rows.filter((r) => new Date(r.disbursed_on).getTime() >= todayStart).length;
    return { todayCount };
  }, [list.data]);

  const columns: Column<DisbursementRow>[] = [
    {
      id: "application_number",
      header: "Application",
      sortable: true,
      value: (r) => r.application_number,
      cell: (r) => (
        <div>
          <p className="font-medium">{r.application_number}</p>
          <p className="text-xs text-muted-foreground">Tranche {r.tranche_number}</p>
        </div>
      ),
    },
    {
      id: "customer_name",
      header: "Customer",
      sortable: true,
      value: (r) => r.customer_name,
      cell: (r) => <Cell value={r.customer_name} />,
    },
    {
      id: "lender_name",
      header: "Lender",
      hideOnMobile: true,
      value: (r) => r.lender_name,
      cell: (r) => <Cell value={r.lender_name} />,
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
      id: "disbursement_type",
      header: "Type",
      hideOnMobile: true,
      value: (r) => r.disbursement_type,
      cell: (r) => <StatusChip status={r.disbursement_type} size="sm" hideDot />,
    },
    {
      id: "disbursed_on",
      header: "Disbursed",
      sortable: true,
      value: (r) => r.disbursed_on,
      cell: (r) => <span className="text-xs">{new Date(r.disbursed_on).toLocaleDateString("en-IN", { dateStyle: "medium" })}</span>,
    },
    {
      id: "utr_reference",
      header: "UTR",
      hideOnMobile: true,
      value: (r) => r.utr_reference,
      cell: (r) => (r.utr_reference ? <span className="font-mono text-xs">{r.utr_reference}</span> : <Cell value={null} />),
    },
  ];

  const d = dashboard.data;

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Disbursement"
        subtitle="Bank department — fund disbursement history for approved loan applications."
        icon={DollarSign}
        iconColor="oklch(0.42 0.18 245)"
        actions={
          <button
            type="button"
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg px-3 py-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export
          </button>
        }
      />

      {dashboard.isLoading || list.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Disbursed Today" value={stats.todayCount} tone="info" />
          <StatCard label="Total Disbursed" value={d?.disbursed_count ?? 0} tone="success" />
          <StatCard label="Total Value" value={formatCurrencyCompact(d?.disbursed_amount ?? 0)} tone="success" />
          <StatCard label="Sanctioned (awaiting)" value={d?.sanctioned ?? 0} tone="warning" />
        </div>
      )}

      <DataTable
        data={list.data}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={list.isLoading}
        error={list.error as Error | null}
        onRetry={() => void list.refetch()}
        caption="Disbursement history"
        searchPlaceholder="Search by application, customer or lender…"
        exportFileName="disbursements"
        emptyState={<PresetEmptyState preset="queue" />}
      />
    </div>
  );
}
