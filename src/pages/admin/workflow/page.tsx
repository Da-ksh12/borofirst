/**
 * Workflow Monitor.
 *
 * Rebuilt from a fully static shell to `workflow_instances` (runtime
 * progression) and `workflow_definitions`/`workflow_stages` (configured
 * workflows). There is no stage-editor backend — `start_workflow`/
 * `advance_workflow`/`rollback_workflow` (migration 0026) drive existing
 * definitions, nothing authors new ones from the client — so this is a
 * monitor of what's real, not an invented designer canvas. See
 * docs/RUNTIME_APPLICATION_AUDIT.md RC-4.
 */
import { useMemo, useState } from "react";
import { GitMerge, Download, Workflow } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { useWorkflowDefinitions, useWorkflowInstances, type WorkflowInstanceRow } from "@/data/workflow.ts";

const SCOPES = [
  { id: "All", label: "All" },
  { id: "active", label: "Active" },
  { id: "completed", label: "Completed" },
  { id: "cancelled", label: "Cancelled" },
];

export default function AdminWorkflowPage() {
  const [scope, setScope] = useState("All");
  const instances = useWorkflowInstances(scope);
  const definitions = useWorkflowDefinitions();

  const stats = useMemo(() => {
    const rows = instances.data ?? [];
    const todayStart = new Date().setHours(0, 0, 0, 0);
    return {
      active: rows.filter((r) => r.status === "active").length,
      completedToday: rows.filter((r) => r.status === "completed" && r.completed_at && new Date(r.completed_at).getTime() >= todayStart).length,
      cancelled: rows.filter((r) => r.status === "cancelled").length,
    };
  }, [instances.data]);

  const columns: Column<WorkflowInstanceRow>[] = [
    {
      id: "workflow_name",
      header: "Workflow",
      sortable: true,
      value: (r) => r.workflow_name,
      cell: (r) => (
        <div>
          <p className="font-medium">{r.workflow_name}</p>
          <p className="text-xs text-muted-foreground capitalize">{r.entity_type.replace(/_/g, " ")}</p>
        </div>
      ),
    },
    {
      id: "current_stage_name",
      header: "Current Stage",
      value: (r) => r.current_stage_name,
      cell: (r) => <Cell value={r.current_stage_name} />,
    },
    {
      id: "started_at",
      header: "Started",
      sortable: true,
      value: (r) => r.started_at,
      cell: (r) => <span className="text-xs">{new Date(r.started_at).toLocaleDateString("en-IN", { dateStyle: "medium" })}</span>,
    },
    {
      id: "status",
      header: "Status",
      sortable: true,
      value: (r) => r.status,
      cell: (r) => <StatusChip status={r.status} size="sm" />,
    },
  ];

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Workflow Monitor"
        subtitle="Admin view — monitor all workflow instances across departments."
        icon={GitMerge}
        iconColor="oklch(0.45 0.14 260)"
        actions={
          <button
            type="button"
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg px-3 py-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export
          </button>
        }
      />

      {instances.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Active" value={stats.active} tone="progress" />
          <StatCard label="Completed Today" value={stats.completedToday} tone="success" />
          <StatCard label="Cancelled" value={stats.cancelled} tone="danger" />
          <StatCard label="Configured Workflows" value={definitions.data?.length ?? 0} tone="info" />
        </div>
      )}

      <ScopeTabs scopes={SCOPES} value={scope} onChange={setScope} />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2">
          <DataTable
            data={instances.data}
            columns={columns}
            getRowId={(r) => r.id}
            isLoading={instances.isLoading}
            error={instances.error as Error | null}
            onRetry={() => void instances.refetch()}
            caption="Workflow instances"
            searchPlaceholder="Search by workflow or stage…"
            exportFileName="workflow-instances"
            emptyState={<PresetEmptyState preset="queue" filtered={scope !== "All"} />}
          />
        </div>
        <div className="rounded-2xl p-5" style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)" }}>
          <p className="text-sm font-semibold text-foreground mb-3 flex items-center gap-2">
            <Workflow className="w-4 h-4" style={{ color: "oklch(0.45 0.14 260)" }} /> Configured Workflows
          </p>
          {definitions.isLoading ? (
            <p className="text-xs text-muted-foreground">Loading…</p>
          ) : (definitions.data ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground">No workflows configured yet.</p>
          ) : (
            <div className="space-y-3">
              {(definitions.data ?? []).map((wf) => (
                <div key={wf.id} className="pb-3 border-b border-border last:border-0 last:pb-0">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-medium text-foreground">{wf.name}</p>
                    <StatusChip status={wf.is_active ? "active" : "inactive"} size="sm" />
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5 capitalize">{wf.entity_type.replace(/_/g, " ")} · {wf.stages.length} stages</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
