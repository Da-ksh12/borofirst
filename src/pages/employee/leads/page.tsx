/**
 * My Leads (employee workspace).
 *
 * Rebuilt from a fully static shell (`OperationalTable` with no `rows` prop —
 * it has no capability to render data at all) to `useLeads()`, which already
 * exists and is fully RLS-aware: `can_access_case()` scopes the same query to
 * "leads I'm assigned" for this caller, so no client-side ownership filter is
 * needed here — see docs/RUNTIME_APPLICATION_AUDIT.md RC-4.
 */
import { useMemo, useState } from "react";
import { PackageCheck, Download } from "lucide-react";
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

import { useCanExport } from "@/permissions/exports.ts";
const SCOPES = [
  { id: "All", label: "All" },
  { id: "new", label: "New" },
  { id: "contacted", label: "Contacted" },
  { id: "follow_up", label: "Follow-up" },
  { id: "documents_pending", label: "Docs Pending" },
];

const EXPORT_COLUMNS: ExportColumn<Lead>[] = [
  { header: "Lead #", value: (l) => l.lead_number },
  { header: "Name", value: (l) => `${l.first_name} ${l.last_name ?? ""}`.trim() },
  { header: "Phone", value: (l) => l.phone },
  { header: "Status", value: (l) => l.status },
  { header: "Priority", value: (l) => l.priority },
  { header: "Requested Amount", value: (l) => l.requested_amount },
  { header: "Created", value: (l) => l.created_at },
];

export default function EmployeeLeadsPage() {
  useRealtime("leads");
  const [scope, setScope] = useState("All");
  const list = useLeads({ status: scope === "All" ? undefined : scope, limit: 200 });
  // Clicking a row opens the lead's profile. Keep the live row from the list so a
  // status change made inside the profile shows straight away.
  const [picked, setPicked] = useState<Lead | null>(null);
  const openLead = picked ? ((list.data ?? []).find((l) => l.id === picked.id) ?? picked) : null;

  const stats = useMemo(() => {
    const rows = list.data ?? [];
    const todayStart = new Date().setHours(0, 0, 0, 0);
    return {
      total: rows.length,
      inProgress: rows.filter((r) => r.status && !["closed", "lost", "rejected", "disbursed"].includes(r.status)).length,
      pendingDocs: rows.filter((r) => r.status === "documents_pending").length,
      completedToday: rows.filter((r) => r.status === "disbursed" && new Date(r.updated_at).getTime() >= todayStart).length,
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
      id: "phone",
      header: "Contact",
      hideOnMobile: true,
      value: (r) => r.phone,
      cell: (r) => <Cell value={r.phone} />,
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
      cell: (r) => <StatusChip status={r.status ?? "new"} size="sm" />,
    },
  ];

  const canExport = useCanExport();
  const handleExport = () => {
    const rows = list.data ?? [];
    exportRows(rows, EXPORT_COLUMNS, "my-leads");
    notify.success("Export ready", `${rows.length} leads downloaded`);
  };

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Assigned Leads"
        subtitle="Employee workspace — leads assigned to you for processing and follow-up."
        icon={PackageCheck}
        iconColor="oklch(0.60 0.10 220)"
        actions={canExport && (<button
            type="button"
            onClick={handleExport}
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg px-3 py-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export My Leads
          </button>)}
      />

      {list.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Assigned" value={stats.total} tone="info" />
          <StatCard label="In Progress" value={stats.inProgress} tone="progress" />
          <StatCard label="Pending Docs" value={stats.pendingDocs} tone="warning" />
          <StatCard label="Disbursed Today" value={stats.completedToday} tone="success" />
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
        caption="Assigned leads"
        searchPlaceholder="Search assigned leads by name, phone, lead #…"
        exportFileName="my-leads"
        emptyState={<PresetEmptyState preset="leads" filtered={scope !== "All"} />}
      />

      <LeadDetailDrawer lead={openLead} onClose={() => setPicked(null)} />
    </div>
  );
}
