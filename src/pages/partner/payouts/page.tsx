/**
 * Partner — my payouts.
 *
 * Read-only. RLS scopes `payouts` to the caller, so there is no "mine" variant
 * of the query — see the note in `partner/commissions/page.tsx`.
 *
 * The UTR is shown deliberately: it is what a partner quotes to their bank when
 * a transfer is disputed, and its absence on a row marked paid is exactly the
 * discrepancy they need to see.
 */
import { Wallet } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { usePayouts, usePayoutStats, type Payout } from "@/data/payouts.ts";
import { formatCurrency, formatCurrencyCompact } from "@/data/client.ts";

export default function PartnerPayoutsPage() {
  const list = usePayouts();
  const stats = usePayoutStats();

  const columns: Column<Payout>[] = [
    {
      id: "payout_number",
      header: "Payout",
      sortable: true,
      value: (r) => r.payout_number,
      cell: (r) => <span className="font-medium">{r.payout_number}</span>,
    },
    {
      id: "period",
      header: "Period",
      sortable: true,
      value: (r) => r.period,
      cell: (r) => <Cell value={r.period} />,
    },
    {
      id: "gross_amount",
      header: "Gross",
      sortable: true,
      align: "right",
      hideOnMobile: true,
      value: (r) => r.gross_amount,
      cell: (r) => <Cell value={formatCurrency(r.gross_amount)} />,
    },
    {
      id: "tds_amount",
      header: "TDS",
      align: "right",
      hideOnMobile: true,
      value: (r) => r.tds_amount,
      cell: (r) => <Cell value={formatCurrency(r.tds_amount)} />,
    },
    {
      id: "net_amount",
      header: "Received",
      sortable: true,
      align: "right",
      value: (r) => r.net_amount,
      cell: (r) => <span className="font-medium">{formatCurrency(r.net_amount)}</span>,
    },
    {
      id: "utr_reference",
      header: "UTR",
      value: (r) => r.utr_reference,
      cell: (r) => (
        <span className="font-mono text-xs">
          <Cell value={r.utr_reference} />
        </span>
      ),
    },
    {
      id: "paid_on",
      header: "Paid on",
      sortable: true,
      value: (r) => r.paid_on,
      cell: (r) => <Cell value={r.paid_on} />,
    },
    {
      id: "status",
      header: "Status",
      sortable: true,
      value: (r) => r.status,
      cell: (r) => <StatusChip status={r.status} size="sm" />,
    },
  ];

  const s = stats.data;

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="My Payouts"
        subtitle="Transfers made to your registered bank account, with bank references."
        icon={Wallet}
        iconColor="oklch(0.54 0.15 155)"
      />

      {stats.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Payouts" value={s?.total ?? 0} tone="info" />
          <StatCard
            label="Received"
            value={formatCurrencyCompact(s?.paidAmount ?? 0)}
            tone="success"
          />
          <StatCard
            label="In progress"
            value={formatCurrencyCompact(s?.pendingAmount ?? 0)}
            tone="warning"
          />
          <StatCard label="Failed" value={s?.failed ?? 0} tone="danger" />
        </div>
      )}

      <DataTable
        data={list.data}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={list.isLoading}
        error={list.error as Error | null}
        onRetry={() => void list.refetch()}
        caption="My payout statement"
        searchPlaceholder="Search by payout number, period or UTR…"
        exportFileName="my-payouts"
        emptyState={<PresetEmptyState preset="reports" />}
      />
    </div>
  );
}
