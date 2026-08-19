/**
 * Commissions.
 *
 * Convex → Supabase. Three things changed beyond the data source:
 *
 *  • `usePaginatedQuery` has no Supabase equivalent that preserves the
 *    "load more" behaviour, so the infinite list becomes real pagination over
 *    a capped result set.
 *  • The local `STATUS_CONFIG` map of hardcoded `oklch(…)` values is gone —
 *    those were invisible in dark mode. `<StatusChip>` derives tone from the
 *    status string instead.
 *  • Gross / GST / TDS / net are distinct columns. The Convex `commissions`
 *    table had a single `amount`, which cannot represent Indian DSA commission
 *    — it is taxed at both ends.
 *
 * Phase 10 owns the commission engine. This screen reads, and offers the one
 * status transition it always did.
 */
import { useState } from "react";
import { Banknote, Check, X } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  useCommissions,
  useCommissionStats,
  useUpdateCommissionStatus,
  type CommissionEarning,
} from "@/data/commissions.ts";
import { formatCurrency, formatCurrencyCompact } from "@/data/client.ts";
import { useIam } from "@/hooks/use-iam.ts";
import { toAppError } from "@/lib/errors.ts";

const SCOPES = [
  { id: "All", label: "All" },
  { id: "pending_approval", label: "Pending" },
  { id: "approved", label: "Approved" },
  { id: "paid", label: "Paid" },
  { id: "disputed", label: "Disputed" },
];

function RowActions({ row }: { row: CommissionEarning }) {
  const update = useUpdateCommissionStatus();
  const { context } = useIam();

  // Approving money is a Finance authority, not an edit. RLS enforces it as
  // well; this only avoids showing a control that would fail.
  const canApprove = context?.permissions.has("commissions.approve") ?? false;
  if (!canApprove || row.status !== "pending_approval") return null;

  const set = (status: string) =>
    update.mutate(
      { id: row.id, status },
      {
        onSuccess: () => toast.success(`Commission ${status}`),
        onError: (e) =>
          toast.error("Could not update", { description: toAppError(e).message }),
      },
    );

  return (
    <div className="flex gap-1">
      <Button size="icon" variant="ghost" aria-label="Approve" onClick={() => set("approved")}>
        <Check className="size-4 text-success" />
      </Button>
      <Button size="icon" variant="ghost" aria-label="Dispute" onClick={() => set("disputed")}>
        <X className="size-4 text-danger" />
      </Button>
    </div>
  );
}

export default function CommissionsPage() {
  const [scope, setScope] = useState("All");
  const list = useCommissions(scope);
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
      id: "partner_name",
      header: "Beneficiary",
      sortable: true,
      value: (r) => r.partner_name,
      cell: (r) => <Cell value={r.partner_name} />,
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
      hidden: true,
      value: (r) => r.gst_amount,
      cell: (r) => <Cell value={formatCurrency(r.gst_amount)} />,
    },
    {
      id: "tds_amount",
      header: "TDS",
      align: "right",
      hidden: true,
      value: (r) => r.tds_amount,
      cell: (r) => <Cell value={formatCurrency(r.tds_amount)} />,
    },
    {
      id: "net_amount",
      header: "Net",
      sortable: true,
      align: "right",
      value: (r) => r.net_amount,
      cell: (r) => <span className="font-medium">{formatCurrency(r.net_amount)}</span>,
    },
    {
      id: "period",
      header: "Period",
      sortable: true,
      hideOnMobile: true,
      value: (r) => r.period,
      cell: (r) => <Cell value={r.period} />,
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
        title="Commission Management"
        subtitle="Earnings accrued against disbursed files, net of GST and TDS."
        icon={Banknote}
        iconColor="oklch(0.54 0.15 155)"
      />

      {stats.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Total earnings" value={s?.total ?? 0} tone="info" />
          <StatCard label="Pending approval" value={s?.pending ?? 0} tone="warning" />
          <StatCard
            label="Net value"
            value={formatCurrencyCompact(s?.netAmount ?? 0)}
            tone="success"
          />
          <StatCard
            label="Awaiting payout"
            value={formatCurrencyCompact(s?.pendingAmount ?? 0)}
            tone="progress"
          />
        </div>
      )}

      <ScopeTabs scopes={SCOPES} value={scope} onChange={setScope} />

      <DataTable
        data={list.data}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={list.isLoading}
        error={list.error as Error | null}
        onRetry={() => void list.refetch()}
        caption="Commission earnings"
        searchPlaceholder="Search by application or beneficiary…"
        exportFileName="commissions"
        rowActions={(row) => <RowActions row={row} />}
        emptyState={<PresetEmptyState preset="reports" filtered={scope !== "All"} />}
      />
    </div>
  );
}
