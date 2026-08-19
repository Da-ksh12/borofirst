/**
 * Verification Queue — files newly arrived for credit/document verification.
 *
 * Rebuilt from a fully static shell to `credit_queue()`/`credit_dashboard()`
 * (Phase 08, migration 0034) — real, tested functions with no prior UI
 * caller. See docs/RUNTIME_APPLICATION_AUDIT.md RC-4 and
 * `bank/approvals/page.tsx` for the reference pattern.
 */
import { useState } from "react";
import { FileClock, Download } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { useRealtime } from "@/realtime/hooks.ts";
import { useCreditQueue, useCreditDashboard, type CreditQueueRow } from "@/data/queues.ts";
import { formatCurrency } from "@/data/client.ts";

const SCOPES = [
  { id: "today", label: "New Today" },
  { id: "department", label: "All" },
  { id: "mine", label: "Mine" },
  { id: "returned", label: "Returned" },
];

export default function FinanceVerificationPage() {
  useRealtime("credit");
  const [scope, setScope] = useState("today");
  const queue = useCreditQueue(scope, 200);
  const dashboard = useCreditDashboard();

  const columns: Column<CreditQueueRow>[] = [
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
      id: "product_name",
      header: "Product",
      hideOnMobile: true,
      value: (r) => r.product_name,
      cell: (r) => <Cell value={r.product_name} />,
    },
    {
      id: "requested_amount",
      header: "Amount",
      sortable: true,
      align: "right",
      value: (r) => r.requested_amount,
      cell: (r) => <Cell value={formatCurrency(r.requested_amount)} />,
    },
    {
      id: "priority",
      header: "Priority",
      sortable: true,
      value: (r) => r.priority,
      cell: (r) => <StatusChip status={r.priority ?? "medium"} size="sm" />,
    },
    {
      id: "status",
      header: "Status",
      sortable: true,
      value: (r) => r.status,
      cell: (r) => <StatusChip status={r.status} size="sm" />,
    },
    {
      id: "days_pending",
      header: "Ageing",
      sortable: true,
      align: "right",
      value: (r) => r.days_pending,
      cell: (r) =>
        r.days_pending === null ? (
          <Cell value={null} />
        ) : (
          <span className={r.is_overdue ? "font-medium text-danger" : undefined}>{r.days_pending.toFixed(0)}d</span>
        ),
    },
  ];

  const d = dashboard.data;

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Verification Queue"
        subtitle="Credit department — applications newly arrived for document and credit verification."
        icon={FileClock}
        iconColor="oklch(0.54 0.15 155)"
        actions={
          <button
            type="button"
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg px-3 py-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export
          </button>
        }
      />

      {dashboard.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Received Today" value={d?.today_received ?? 0} tone="info" />
          <StatCard label="Pending" value={d?.pending ?? 0} tone="warning" />
          <StatCard label="Overdue" value={d?.overdue ?? 0} tone="danger" />
          <StatCard label="Approved" value={d?.approved ?? 0} tone="success" />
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
        caption="Verification queue"
        searchPlaceholder="Search by application or customer…"
        exportFileName="verification-queue"
        emptyState={<PresetEmptyState preset="queue" />}
      />
    </div>
  );
}
