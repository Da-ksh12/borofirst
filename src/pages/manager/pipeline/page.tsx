/**
 * Lead Pipeline (manager workspace).
 *
 * Rebuilt from a fully static shell to `useLeads()` — the exact bug the
 * client originally reported ("Dashboard: Total Leads = 3, Lead Pipeline: No
 * leads available") turned out not to be two queries disagreeing; Pipeline
 * never issued one. `can_access_case()` already scopes `leads` to "my team's"
 * for a manager-level role, so this is the same query `/leads` and
 * `/employee/leads` use — the database decides visibility, not this page.
 * See docs/RUNTIME_APPLICATION_AUDIT.md RC-4.
 */
import { useMemo, useState } from "react";
import { GitMerge, Download } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { useLeads, type Lead } from "@/data/leads.ts";
import { useRealtime } from "@/realtime/hooks.ts";
import { exportRows, type ExportColumn } from "@/lib/export.ts";
import { notify } from "@/lib/toast.ts";
import LeadDetailDrawer from "@/pages/leads/_components/LeadDetailDrawer.tsx";

const SCOPES = [
  { id: "All", label: "All" },
  { id: "new", label: "New" },
  { id: "contacted", label: "Contacted" },
  { id: "credit_review", label: "Credit Review" },
  { id: "sanctioned", label: "Sanctioned" },
  { id: "disbursed", label: "Disbursed" },
];

const TERMINAL = ["closed", "lost", "rejected", "disbursed"];

const EXPORT_COLUMNS: ExportColumn<Lead>[] = [
  { header: "Lead #", value: (l) => l.lead_number },
  { header: "Name", value: (l) => `${l.first_name} ${l.last_name ?? ""}`.trim() },
  { header: "Phone", value: (l) => l.phone },
  { header: "Status", value: (l) => l.status },
  { header: "Priority", value: (l) => l.priority },
  { header: "Assigned", value: (l) => (l.assigned_to_id ? "Yes" : "Unassigned") },
  { header: "Requested Amount", value: (l) => l.requested_amount },
  { header: "Created", value: (l) => l.created_at },
];

export default function ManagerPipelinePage() {
  useRealtime("leads");
  const [scope, setScope] = useState("All");
  const list = useLeads({ status: scope === "All" ? undefined : scope, limit: 200 });
  // Clicking a row opens the lead's profile. Keep the live row from the list so a
  // status change made inside the profile shows straight away.
  const [picked, setPicked] = useState<Lead | null>(null);
  const openLead = picked ? ((list.data ?? []).find((l) => l.id === picked.id) ?? picked) : null;

  const stats = useMemo(() => {
    const rows = list.data ?? [];
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    return {
      total: rows.length,
      inProgress: rows.filter((r) => r.status && !TERMINAL.includes(r.status)).length,
      unassigned: rows.filter((r) => !r.assigned_to_id && r.status && !TERMINAL.includes(r.status)).length,
      closedMtd: rows.filter((r) => r.status === "disbursed" && new Date(r.updated_at).getTime() >= monthStart).length,
    };
  }, [list.data]);

  const columns: Column<Lead>[] = [
    {
      id: "lead_number",
      header: "Lead",
      sortable: true,
      // Searched and sorted by name + number, so "search by name" really finds the person.
      value: (r) => `${r.first_name} ${r.last_name ?? ""} ${r.lead_number}`.replace(/\s+/g, " ").trim(),
      cell: (r) => (
        <div>
          <p className="font-medium">{r.first_name} {r.last_name ?? ""}</p>
          <p className="text-xs text-muted-foreground font-mono">{r.lead_number}</p>
        </div>
      ),
    },
    {
      id: "requested_amount",
      header: "Amount",
      sortable: true,
      align: "right",
      value: (r) => r.requested_amount,
      cell: (r) => (r.requested_amount ? <span className="font-medium">₹{r.requested_amount.toLocaleString("en-IN")}</span> : <Cell value={null} />),
    },
    {
      id: "assigned_to_id",
      header: "Assigned",
      hideOnMobile: true,
      value: (r) => (r.assigned_to_id ? "assigned" : "unassigned"),
      cell: (r) => <StatusChip status={r.assigned_to_id ? "assigned" : "unassigned"} size="sm" hideDot />,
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
      header: "Stage",
      sortable: true,
      value: (r) => r.status,
      cell: (r) => <StatusChip status={r.status ?? "new"} size="sm" />,
    },
  ];

  const handleExport = () => {
    const rows = list.data ?? [];
    exportRows(rows, EXPORT_COLUMNS, "team-pipeline");
    notify.success("Export ready", `${rows.length} leads downloaded`);
  };

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Lead Pipeline"
        subtitle="Manager view — complete pipeline of all leads visible to your team."
        icon={GitMerge}
        iconColor="oklch(0.45 0.14 260)"
        actions={
          <button
            type="button"
            onClick={handleExport}
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg px-3 py-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export Pipeline
          </button>
        }
      />

      {list.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Total Pipeline" value={stats.total} tone="info" />
          <StatCard label="In Progress" value={stats.inProgress} tone="progress" />
          <StatCard label="Unassigned" value={stats.unassigned} tone="warning" />
          <StatCard label="Disbursed (MTD)" value={stats.closedMtd} tone="success" />
        </div>
      )}

      <ScopeTabs scopes={SCOPES} value={scope} onChange={setScope} />

      <DataTable
        data={list.data}
        columns={columns}
        getRowId={(r) => r.id}
        onRowClick={(r) => setPicked(r)}
        isLoading={list.isLoading}
        error={list.error as Error | null}
        onRetry={() => void list.refetch()}
        caption="Team pipeline"
        searchPlaceholder="Search pipeline by name, phone, lead #…"
        exportFileName="team-pipeline"
        emptyState={<PresetEmptyState preset="leads" filtered={scope !== "All"} />}
      />

      <LeadDetailDrawer lead={openLead} onClose={() => setPicked(null)} />
    </div>
  );
}
