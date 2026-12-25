/**
 * Bank Queue — the department-wide processing overview.
 *
 * Rebuilt from a fully static shell to `banking_queue()`/`banking_dashboard()`
 * (Phase 08, migration 0035) — the same real functions `/bank/approvals`
 * already proved live. See docs/RUNTIME_APPLICATION_AUDIT.md RC-4 and
 * `bank/approvals/page.tsx`'s header comment for the reference pattern.
 */
import { useState } from "react";
import { Building2 } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { usePermissions } from "@/hooks/use-iam.ts";
import { BankingRowActions, waiting } from "@/pages/bank/_components/BankingActions.tsx";
import { useRealtime } from "@/realtime/hooks.ts";
import { useBankingQueue, useBankingDashboard, type BankingQueueRow } from "@/data/queues.ts";
import { formatCurrency } from "@/data/client.ts";

/** Scopes accepted by `banking_queue(p_scope, …)`. "Overdue" is not a database scope, so it filters the full list here. */
const SCOPES = [
  { id: "all", label: "All" },
  { id: "mine", label: "Mine" },
  { id: "pending_submission", label: "Pending login" },
  { id: "submitted", label: "Under bank review" },
  { id: "overdue", label: "Overdue" },
];

export default function BankProcessPage() {
  const perms = usePermissions();
  const canEdit = perms.isSuperAdmin || perms.can("banking", "edit");
  const canApprove = perms.isSuperAdmin || perms.can("banking", "approve");
  useRealtime("banking");
  const [scope, setScope] = useState("all");
  const queue = useBankingQueue(scope === "overdue" ? "all" : scope, 200);
  const rows = scope === "overdue" ? (queue.data ?? []).filter((r) => r.is_overdue) : queue.data;
  const dashboard = useBankingDashboard();

  const columns: Column<BankingQueueRow>[] = [
    {
      id: "application_number",
      header: "Application",
      sortable: true,
      value: (r) => r.application_number,
      cell: (r) => <span className="font-medium">{r.application_number}</span>,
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
      header: "Bank / Lender",
      sortable: true,
      value: (r) => r.lender_name,
      cell: (r) => <Cell value={r.lender_name} />,
    },
    {
      id: "sanctioned_amount",
      header: "Amount",
      sortable: true,
      align: "right",
      value: (r) => r.sanctioned_amount,
      cell: (r) => <Cell value={formatCurrency(r.sanctioned_amount)} />,
    },
    {
      id: "status",
      header: "Stage",
      sortable: true,
      value: (r) => r.bank_status ?? r.status,
      cell: (r) => <StatusChip status={r.bank_status ?? r.status} size="sm" />,
    },
    {
      id: "waiting",
      header: "Waiting / due",
      sortable: true,
      align: "right",
      value: (r) => waiting(r)?.n ?? null,
      cell: (r) => {
        const w = waiting(r);
        return w ? <span className={w.overdue ? "font-medium text-danger" : undefined}>{w.label}</span> : <Cell value={null} />;
      },
    },
  ];

  const d = dashboard.data;

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Bank Queue"
        subtitle="Complete bank processing queue for loan applications."
        icon={Building2}
        iconColor="oklch(0.42 0.18 245)"
      />

      {dashboard.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Pending Login" value={d?.pending_submission ?? 0} tone="info" />
          <StatCard label="Submitted" value={d?.submitted ?? 0} tone="progress" />
          <StatCard label="Sanctioned" value={d?.sanctioned ?? 0} tone="success" />
          <StatCard label="Overdue at Lender" value={d?.overdue_at_lender ?? 0} tone="danger" />
        </div>
      )}

      <ScopeTabs scopes={SCOPES} value={scope} onChange={setScope} />

      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => r.application_id}
        isLoading={queue.isLoading}
        error={queue.error as Error | null}
        onRetry={() => void queue.refetch()}
        caption="Bank processing queue"
        rowActions={(r) => <BankingRowActions row={r} canEdit={canEdit} canApprove={canApprove} />}
        searchPlaceholder="Search by application, customer or bank…"
        exportFileName="bank-queue"
        emptyState={<PresetEmptyState preset="queue" />}
      />
    </div>
  );
}
