/**
 * Transaction ledger.
 *
 * Convex → Supabase. This page read `payouts` and filtered client-side to
 * `status === "completed"`; the Postgres enum uses `paid`, so the filter moves
 * to the query and uses the correct value.
 *
 * Read-only by design: a ledger is a record of what happened, and every status
 * transition belongs on the Payouts screen where the authority check lives.
 * Two places to change a payment status is one place too many.
 */
import { ArrowLeftRight } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { usePayouts, usePayoutStats, type Payout } from "@/data/payouts.ts";
import { formatCurrency, formatCurrencyCompact } from "@/data/client.ts";

export default function TransactionsPage() {
  const list = usePayouts("paid");
  const stats = usePayoutStats();

  const columns: Column<Payout>[] = [
    {
      id: "payout_number",
      header: "Reference",
      sortable: true,
      value: (r) => r.payout_number,
      cell: (r) => <span className="font-medium">{r.payout_number}</span>,
    },
    {
      id: "partner_name",
      header: "Beneficiary",
      sortable: true,
      value: (r) => r.partner_name ?? r.beneficiary_type,
      cell: (r) => <Cell value={r.partner_name ?? r.beneficiary_type} />,
    },
    {
      id: "beneficiary_type",
      header: "Type",
      sortable: true,
      hideOnMobile: true,
      value: (r) => r.beneficiary_type,
      cell: (r) => <StatusChip tone="neutral" label={r.beneficiary_type} size="sm" hideDot />,
    },
    {
      id: "gross_amount",
      header: "Gross",
      sortable: true,
      align: "right",
      hidden: true,
      value: (r) => r.gross_amount,
      cell: (r) => <Cell value={formatCurrency(r.gross_amount)} />,
    },
    {
      id: "net_amount",
      header: "Amount",
      sortable: true,
      align: "right",
      value: (r) => r.net_amount,
      cell: (r) => <span className="font-medium">{formatCurrency(r.net_amount)}</span>,
    },
    {
      id: "payment_method",
      header: "Method",
      hideOnMobile: true,
      value: (r) => r.payment_method,
      cell: (r) => <Cell value={r.payment_method} />,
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
      header: "Date",
      sortable: true,
      value: (r) => r.paid_on,
      cell: (r) => <Cell value={r.paid_on} />,
    },
  ];

  const s = stats.data;

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Transaction Ledger"
        subtitle="Settled transfers, with payment instrument and bank reference."
        icon={ArrowLeftRight}
        iconColor="oklch(0.38 0.12 245)"
      />

      {stats.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Settled" value={s?.paid ?? 0} tone="success" />
          <StatCard
            label="Settled value"
            value={formatCurrencyCompact(s?.paidAmount ?? 0)}
            tone="success"
          />
          <StatCard label="In flight" value={s?.approved ?? 0} tone="progress" />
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
        caption="Settled transactions"
        searchPlaceholder="Search by reference, beneficiary or UTR…"
        exportFileName="transactions"
        emptyState={<PresetEmptyState preset="reports" />}
      />
    </div>
  );
}
