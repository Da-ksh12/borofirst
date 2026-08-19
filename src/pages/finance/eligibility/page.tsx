/**
 * Eligibility — FOIR/LTV/risk assessment queue.
 *
 * Rebuilt from a fully static shell to `credit_queue()`/`credit_dashboard()`
 * (migration 0034), same real functions as Verification Queue, with the
 * columns credit officers actually decide against: FOIR, LTV, risk grade.
 * See docs/RUNTIME_APPLICATION_AUDIT.md RC-4.
 */
import { useState } from "react";
import { FileSearch, Download } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip, RiskGradeChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { useRealtime } from "@/realtime/hooks.ts";
import { useCreditQueue, useCreditDashboard, type CreditQueueRow } from "@/data/queues.ts";
import { formatCurrency, formatPercent } from "@/data/client.ts";

const SCOPES = [
  { id: "department", label: "All" },
  { id: "mine", label: "Mine" },
  { id: "urgent", label: "Urgent" },
];

export default function FinanceEligibilityPage() {
  useRealtime("credit");
  const [scope, setScope] = useState("department");
  const queue = useCreditQueue(scope, 200);
  const dashboard = useCreditDashboard();

  const columns: Column<CreditQueueRow>[] = [
    {
      id: "customer_name",
      header: "Customer",
      sortable: true,
      value: (r) => r.customer_name,
      cell: (r) => (
        <div>
          <p className="font-medium">{r.customer_name}</p>
          <p className="text-xs text-muted-foreground">{r.application_number}</p>
        </div>
      ),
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
      id: "foir_percent",
      header: "FOIR",
      sortable: true,
      align: "right",
      value: (r) => r.foir_percent,
      cell: (r) => <Cell value={formatPercent(r.foir_percent)} />,
    },
    {
      id: "ltv_percent",
      header: "LTV",
      sortable: true,
      align: "right",
      value: (r) => r.ltv_percent,
      cell: (r) => <Cell value={formatPercent(r.ltv_percent)} />,
    },
    {
      id: "risk_grade",
      header: "Risk Grade",
      hideOnMobile: true,
      value: (r) => r.risk_grade,
      cell: (r) => (r.risk_grade ? <RiskGradeChip grade={r.risk_grade} /> : <Cell value={null} />),
    },
    {
      id: "product_name",
      header: "Product",
      hideOnMobile: true,
      value: (r) => r.product_name,
      cell: (r) => <Cell value={r.product_name} />,
    },
    {
      id: "status",
      header: "Status",
      sortable: true,
      value: (r) => r.status,
      cell: (r) => <StatusChip status={r.status} size="sm" />,
    },
  ];

  const d = dashboard.data;

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Eligibility Review"
        subtitle="Credit department — assess loan eligibility based on FOIR, LTV and risk profile."
        icon={FileSearch}
        iconColor="oklch(0.38 0.12 245)"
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
          <StatCard label="Pending" value={d?.pending ?? 0} tone="warning" />
          <StatCard label="Approved" value={d?.approved ?? 0} tone="success" />
          <StatCard label="Rejected" value={d?.rejected ?? 0} tone="danger" />
          <StatCard
            label="Approval Rate"
            value={d?.approval_rate === null || d?.approval_rate === undefined ? "—" : formatPercent(d.approval_rate)}
            tone="info"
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
        caption="Eligibility review queue"
        searchPlaceholder="Search by customer, application…"
        exportFileName="eligibility-review"
        emptyState={<PresetEmptyState preset="queue" />}
      />
    </div>
  );
}
