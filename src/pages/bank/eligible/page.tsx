/**
 * Eligible Files — bank-ready applications, not yet submitted to a lender.
 *
 * Rebuilt from a fully static shell to `banking_queue("pending", …)` — "pending"
 * is `banking_queue()`'s own scope for files that have cleared credit and are
 * awaiting bank login (migration 0035). See docs/RUNTIME_APPLICATION_AUDIT.md
 * RC-4 and `bank/approvals/page.tsx` for the reference pattern.
 */
import { useState } from "react";
import { ListChecks } from "lucide-react";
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

/** Scopes accepted by `banking_queue(p_scope, …)` — anything else returns every file. */
const SCOPES = [
  { id: "pending_submission", label: "Ready for Bank" },
  { id: "mine", label: "Mine" },
  { id: "all", label: "All files" },
];

export default function BankEligiblePage() {
  const perms = usePermissions();
  const canEdit = perms.isSuperAdmin || perms.can("banking", "edit");
  const canApprove = perms.isSuperAdmin || perms.can("banking", "approve");
  useRealtime("banking");
  const [scope, setScope] = useState("pending_submission");
  const queue = useBankingQueue(scope, 200);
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
      header: "Lender",
      hideOnMobile: true,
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
    {
      id: "status",
      header: "Status",
      sortable: true,
      value: (r) => r.bank_status ?? r.status,
      cell: (r) => <StatusChip status={r.bank_status ?? r.status} size="sm" />,
    },
  ];

  const d = dashboard.data;

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Eligible Files"
        subtitle="Bank department — files that have cleared credit and are ready for bank login."
        icon={ListChecks}
        iconColor="oklch(0.42 0.18 245)"
      />

      {dashboard.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Ready for Bank" value={d?.pending_submission ?? 0} tone="info" />
          <StatCard label="Under Bank Review" value={d?.submitted ?? 0} tone="progress" />
          <StatCard label="Sanctioned" value={d?.sanctioned ?? 0} tone="success" />
          <StatCard label="Rejected by Bank" value={d?.rejected ?? 0} tone="danger" />
        </div>
      )}

      <ScopeTabs scopes={SCOPES} value={scope} onChange={setScope} />

      <DataTable
        data={queue.data}
        columns={columns}
        getRowId={(r) => r.application_id}
        isLoading={queue.isLoading}
        error={queue.error as Error | null}
        onRetry={() => void queue.refetch()}
        caption="Eligible files queue"
        rowActions={(r) => <BankingRowActions row={r} canEdit={canEdit} canApprove={canApprove} />}
        searchPlaceholder="Search by application, customer or lender…"
        exportFileName="eligible-files"
        emptyState={<PresetEmptyState preset="queue" />}
      />
    </div>
  );
}
