/**
 * Partner — my commissions.
 *
 * Convex had two functions, `getAllCommissions` and `getMyCommissions`, that
 * differed only by an owner filter. There is one here.
 *
 * `commission_earnings` carries RLS: a partner sees their own rows and their
 * sub-partners', an employee sees theirs, Finance sees the company's. The same
 * query returns different rows per caller, so a separate "mine" function would
 * be a second, weaker copy of a rule the database already enforces — and the
 * two would disagree the first time either changed.
 *
 * The difference between this page and `/commissions` is presentation and
 * authority, not scope: no approve/dispute actions, and the framing is a
 * statement rather than a queue.
 */
import { PiggyBank } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import {
  useCommissions,
  useCommissionStats,
  type CommissionEarning,
} from "@/data/commissions.ts";
import { formatCurrency, formatCurrencyCompact } from "@/data/client.ts";

import { CommissionQuery, MyQueries } from "./Queries.tsx";

export default function PartnerCommissionsPage() {
  const list = useCommissions();
  const stats = useCommissionStats();

  const columns: Column<CommissionEarning>[] = [
    {
      id: "application_number",
      header: "Application",
      sortable: true,
      value: (r) => r.application_number,
      cell: (r) => <Cell value={r.application_number} />,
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
      value: (r) => r.gross_amount,
      cell: (r) => <Cell value={formatCurrency(r.gross_amount)} />,
    },
    {
      id: "gst_amount",
      header: "GST",
      align: "right",
      hideOnMobile: true,
      value: (r) => r.gst_amount,
      cell: (r) => <Cell value={formatCurrency(r.gst_amount)} />,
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
      header: "Net payable",
      sortable: true,
      align: "right",
      value: (r) => r.net_amount,
      cell: (r) => <span className="font-medium">{formatCurrency(r.net_amount)}</span>,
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
        title="My Commissions"
        subtitle="Commissions earned on files you sourced, net of GST and TDS."
        icon={PiggyBank}
        iconColor="oklch(0.65 0.14 65)"
        actions={<CommissionQuery />}
      />

      {stats.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Earnings" value={s?.total ?? 0} tone="info" />
          <StatCard
            label="Total net"
            value={formatCurrencyCompact(s?.netAmount ?? 0)}
            tone="success"
          />
          <StatCard
            label="Awaiting payout"
            value={formatCurrencyCompact(s?.pendingAmount ?? 0)}
            tone="warning"
          />
          <StatCard label="Paid" value={s?.paid ?? 0} tone="success" />
        </div>
      )}

      <DataTable
        data={list.data}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={list.isLoading}
        error={list.error as Error | null}
        onRetry={() => void list.refetch()}
        caption="My commission statement"
        searchPlaceholder="Search by application or period…"
        exportFileName="my-commissions"
        emptyState={<PresetEmptyState preset="reports" />}
      />
      <MyQueries />
    </div>
  );
}
