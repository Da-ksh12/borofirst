/**
 * Banking — approvals queue.
 *
 * Was a static shell: hardcoded `count={0}` tiles, an empty table with no
 * fetch, and em-dashes in the metrics card. It now reads the real
 * `banking_queue()` and `banking_dashboard()` functions built in Phase 08.
 *
 * This file is the reference pattern for the remaining department pages:
 *
 *   useRealtime(area)   → the screen updates itself; nothing polls
 *   use<X>Queue(scope)  → the RPC applies the caller's own scope under RLS
 *   <DataTable>         → sort, filter, export, bulk actions, mobile cards
 *   <PresetEmptyState>  → distinguishes "nothing yet" from "filter hid it"
 *
 * Note the scope tabs map to the RPC's `p_scope` argument rather than
 * filtering client-side: the server knows which files are the caller's, which
 * are the department's, and which are overdue. Re-deriving that here would be
 * a second, weaker copy of a rule the database already owns.
 */
import { useState } from "react";
import { BadgeCheck, TrendingUp } from "lucide-react";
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
import {
  useBankingQueue,
  useBankingDashboard,
  type BankingQueueRow,
} from "@/data/queues.ts";
import { formatCurrency, formatCurrencyCompact } from "@/data/client.ts";

/** Scopes accepted by `banking_queue(p_scope, …)` — see 0035. Anything else returns every file. */
const SCOPES = [
  { id: "all", label: "All" },
  { id: "mine", label: "Mine" },
  { id: "submitted", label: "Under bank review" },
  { id: "query_raised", label: "Queries" },
  { id: "sanctioned", label: "Sanctioned" },
  { id: "rejected", label: "Rejected" },
  { id: "disbursed", label: "Disbursed" },
];

export default function BankApprovalsPage() {
  const perms = usePermissions();
  const canEdit = perms.isSuperAdmin || perms.can("banking", "edit");
  const canApprove = perms.isSuperAdmin || perms.can("banking", "approve");
  const [scope, setScope] = useState("all");

  // One line makes this screen live: any change to applications, sanctions,
  // disbursements or queries invalidates exactly the queries that show them.
  useRealtime("banking");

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
      sortable: true,
      value: (r) => r.lender_name,
      cell: (r) => <Cell value={r.lender_name} />,
    },
    {
      id: "sanctioned_amount",
      header: "Sanctioned",
      sortable: true,
      align: "right",
      value: (r) => r.sanctioned_amount,
      cell: (r) => <Cell value={formatCurrency(r.sanctioned_amount)} />,
    },
    {
      id: "disbursed_amount",
      header: "Disbursed",
      sortable: true,
      align: "right",
      hideOnMobile: true,
      value: (r) => r.disbursed_amount,
      cell: (r) => <Cell value={formatCurrency(r.disbursed_amount)} />,
    },
    {
      id: "status",
      header: "Status",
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
        title="Approvals"
        subtitle="Banking department — sanctioned files, disbursement progress and lender decisions."
        icon={BadgeCheck}
        iconColor="oklch(0.54 0.15 155)"
      />

      {dashboard.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {/* BUG-06: these two read `pending_login` and `logged_in`, which
              `banking_dashboard()` does not return. `?? 0` turned the resulting
              undefined into a confident zero, so the tiles reported "0 pending"
              no matter how many files were actually queued. The real fields are
              `pending_submission` and `submitted`. */}
          <StatCard label="Pending submission" value={d?.pending_submission ?? 0} tone="info" />
          <StatCard label="Submitted" value={d?.submitted ?? 0} tone="progress" />
          <StatCard label="Sanctioned" value={d?.sanctioned ?? 0} tone="success" />
          <StatCard
            label="Disbursed value"
            value={formatCurrencyCompact(d?.disbursed_amount ?? 0)}
            tone="success"
            icon={TrendingUp}
          />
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
        caption="Banking approval queue"
        rowActions={(r) => <BankingRowActions row={r} canEdit={canEdit} canApprove={canApprove} />}
        searchPlaceholder="Search by application, customer or lender…"
        exportFileName="banking-approvals"
        emptyState={<PresetEmptyState preset="queue" />}
      />
    </div>
  );
}
