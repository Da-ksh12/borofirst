/**
 * Credit — assessment queue.
 *
 * `credit_queue()` and `credit_dashboard()` (0034_credit_department.sql) have
 * existed since Phase 08 and were already wired in `data/queues.ts`; nothing
 * rendered them. Follows the reference pattern from `bank/approvals/page.tsx`:
 * useRealtime(area) + queue hook + DataTable + PresetEmptyState, with scope
 * tabs mapped straight to the RPC's own `p_scope` values rather than
 * filtering client-side.
 */
import { useState } from "react";
import { Calculator, AlertTriangle } from "lucide-react";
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
import CreditAssessmentDrawer from "./_components/CreditAssessmentDrawer.tsx";

/** Scopes accepted by `credit_queue(p_scope, …)` — see 0034. */
const SCOPES = [
  { id: "department", label: "All" },
  { id: "mine", label: "Mine" },
  { id: "urgent", label: "Urgent" },
  { id: "returned", label: "Returned" },
  { id: "today", label: "Received today" },
  { id: "completed", label: "Completed" },
];

export default function CreditPage() {
  const [scope, setScope] = useState("department");
  const [selected, setSelected] = useState<CreditQueueRow | null>(null);

  useRealtime("credit");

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
      sortable: true,
      hideOnMobile: true,
      value: (r) => r.product_name,
      cell: (r) => <Cell value={r.product_name} />,
    },
    {
      id: "requested_amount",
      header: "Requested",
      sortable: true,
      align: "right",
      value: (r) => r.requested_amount,
      cell: (r) => <Cell value={formatCurrency(r.requested_amount)} />,
    },
    {
      id: "risk_grade",
      header: "Risk",
      sortable: true,
      align: "center",
      value: (r) => r.risk_grade,
      cell: (r) => (r.risk_grade ? <StatusChip status={r.risk_grade} size="sm" hideDot /> : <Cell value={null} />),
    },
    {
      id: "stage",
      header: "Stage",
      sortable: true,
      value: (r) => r.stage,
      cell: (r) => <StatusChip status={r.stage} size="sm" />,
    },
    {
      id: "priority",
      header: "Priority",
      sortable: true,
      hideOnMobile: true,
      value: (r) => r.priority,
      cell: (r) => <Cell value={r.priority} />,
    },
    {
      id: "days_in_stage",
      header: "Ageing",
      sortable: true,
      align: "right",
      value: (r) => r.days_in_stage,
      cell: (r) =>
        r.days_in_stage === null ? (
          <Cell value={null} />
        ) : (
          <span className={r.is_overdue ? "font-medium text-danger" : undefined}>
            {r.days_in_stage.toFixed(1)}d
          </span>
        ),
    },
  ];

  const d = dashboard.data;

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Credit"
        subtitle="Assessment queue — FOIR, LTV, risk grade and the decision that moves a file forward."
        icon={Calculator}
        iconColor="oklch(0.42 0.15 30)"
      />

      {dashboard.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Pending" value={d?.pending ?? 0} tone="info" />
          <StatCard label="Received today" value={d?.today_received ?? 0} tone="progress" />
          <StatCard label="Approval rate" value={d?.approval_rate !== null && d?.approval_rate !== undefined ? `${d.approval_rate}%` : "—"} tone="success" />
          <StatCard label="Overdue" value={d?.overdue ?? 0} tone={d?.overdue ? "danger" : "neutral"} icon={AlertTriangle} />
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
        caption="Credit assessment queue"
        searchPlaceholder="Search by application, customer or product…"
        exportFileName="credit-queue"
        onRowClick={(row) => setSelected(row)}
        emptyState={<PresetEmptyState preset="queue" />}
      />

      <CreditAssessmentDrawer
        applicationId={selected?.application_id ?? null}
        onClose={() => setSelected(null)}
      />
    </div>
  );
}
