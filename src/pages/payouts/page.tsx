/**
 * Payouts.
 *
 * Convex → Supabase. Same three changes as `commissions/page.tsx`: real
 * pagination instead of `usePaginatedQuery`, semantic status tones instead of
 * hardcoded `oklch(…)`, and the tax breakdown split out.
 *
 * `payout_status`'s real 8 values (confirmed against
 * `0001_extensions_and_enums.sql:296` and live against production — see
 * docs/RUNTIME_APPLICATION_AUDIT.md RC-3): `draft, pending_approval, approved,
 * processing, completed, failed, cancelled, on_hold`. A prior version of this
 * page used an invented `pending | paid` vocabulary that does not exist in
 * the enum — `status=eq.paid` 400s (`22P02 invalid input value for enum
 * payout_status: "paid"`), reproduced live before this fix.
 *
 * Phase 10 owns the payout engine: batching, the approval ladder, bank-file
 * generation and UTR reconciliation.
 */
import { useState } from "react";
import { Wallet, Check, X } from "lucide-react";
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
  usePayouts,
  usePayoutStats,
  useUpdatePayoutStatus,
  type Payout,
} from "@/data/payouts.ts";
import { formatCurrency, formatCurrencyCompact } from "@/data/client.ts";
import { useIam } from "@/hooks/use-iam.ts";
import { toAppError } from "@/lib/errors.ts";

const SCOPES = [
  { id: "All", label: "All" },
  { id: "pending_approval", label: "Pending" },
  { id: "approved", label: "Approved" },
  { id: "completed", label: "Paid" },
  { id: "failed", label: "Failed" },
];

function RowActions({ row }: { row: Payout }) {
  const update = useUpdatePayoutStatus();
  const { context } = useIam();

  const canApprove = context?.permissions.has("payouts.approve") ?? false;
  if (!canApprove || (row.status !== "pending_approval" && row.status !== "approved")) {
    return null;
  }

  const set = (status: string) =>
    update.mutate(
      { id: row.id, status },
      {
        onSuccess: () => toast.success(`Payout ${status}`),
        onError: (e) =>
          toast.error("Could not update", { description: toAppError(e).message }),
      },
    );

  return (
    <div className="flex gap-1">
      <Button
        size="icon"
        variant="ghost"
        aria-label={row.status === "pending_approval" ? "Approve" : "Mark paid"}
        onClick={() => set(row.status === "pending_approval" ? "approved" : "completed")}
      >
        <Check className="size-4 text-success" />
      </Button>
      <Button size="icon" variant="ghost" aria-label="Mark failed" onClick={() => set("failed")}>
        <X className="size-4 text-danger" />
      </Button>
    </div>
  );
}

export default function PayoutsPage() {
  const [scope, setScope] = useState("All");
  const list = usePayouts(scope);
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
      id: "partner_name",
      header: "Beneficiary",
      sortable: true,
      value: (r) => r.partner_name ?? r.beneficiary_type,
      cell: (r) => <Cell value={r.partner_name ?? r.beneficiary_type} />,
    },
    {
      id: "net_amount",
      header: "Net amount",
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
      id: "payment_method",
      header: "Method",
      hidden: true,
      value: (r) => r.payment_method,
      cell: (r) => <Cell value={r.payment_method} />,
    },
    {
      id: "utr_reference",
      header: "UTR",
      hideOnMobile: true,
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
      hideOnMobile: true,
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
        title="Payouts"
        subtitle="Review, process and track payout transfers to partners and staff."
        icon={Wallet}
        iconColor="oklch(0.54 0.15 155)"
      />

      {stats.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Total payouts" value={s?.total ?? 0} tone="info" />
          <StatCard label="Pending" value={s?.pending ?? 0} tone="warning" />
          <StatCard
            label="Paid value"
            value={formatCurrencyCompact(s?.paidAmount ?? 0)}
            tone="success"
          />
          <StatCard
            label="Outstanding"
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
        caption="Payouts"
        searchPlaceholder="Search by payout number, beneficiary or UTR…"
        exportFileName="payouts"
        rowActions={(row) => <RowActions row={row} />}
        emptyState={<PresetEmptyState preset="reports" filtered={scope !== "All"} />}
      />
    </div>
  );
}
