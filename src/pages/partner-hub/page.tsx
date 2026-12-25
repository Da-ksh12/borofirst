/**
 * My Leads (partner hub).
 *
 * Rebuilt from a fully static shell to `useLeads()` — `can_access_case()`
 * already scopes `leads` to "what this partner sourced" for a partner-role
 * caller, so no client-side filter is needed. See
 * docs/RUNTIME_APPLICATION_AUDIT.md RC-4.
 */
import { useMemo, useState } from "react";
import { HeartHandshake, Plus, Download } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { Button } from "@/components/ui/button.tsx";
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
import CreateLeadModal from "@/pages/leads/_components/CreateLeadModal.tsx";

const SCOPES = [
  { id: "All", label: "All" },
  { id: "new", label: "New" },
  { id: "credit_review", label: "Under Review" },
  { id: "sanctioned", label: "Sanctioned" },
  { id: "disbursed", label: "Disbursed" },
  { id: "rejected", label: "Rejected" },
];

const TERMINAL = ["closed", "lost", "rejected", "disbursed"];

const EXPORT_COLUMNS: ExportColumn<Lead>[] = [
  { header: "Lead #", value: (l) => l.lead_number },
  { header: "Name", value: (l) => `${l.first_name} ${l.last_name ?? ""}`.trim() },
  { header: "Phone", value: (l) => l.phone },
  { header: "Status", value: (l) => l.status },
  { header: "Requested Amount", value: (l) => l.requested_amount },
  { header: "Submitted", value: (l) => l.created_at },
];

export default function PartnerHubPage() {
  useRealtime("leads");
  const [scope, setScope] = useState("All");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const list = useLeads({ status: scope === "All" ? undefined : scope, limit: 200 });

  const stats = useMemo(() => {
    const rows = list.data ?? [];
    return {
      total: rows.length,
      inProgress: rows.filter((r) => r.status && !TERMINAL.includes(r.status)).length,
      approved: rows.filter((r) => r.status === "sanctioned" || r.status === "disbursed").length,
      disbursed: rows.filter((r) => r.status === "disbursed").length,
    };
  }, [list.data]);

  const columns: Column<Lead>[] = [
    {
      id: "lead_number",
      header: "Lead",
      sortable: true,
      value: (r) => r.lead_number,
      cell: (r) => (
        <div>
          <p className="font-medium">{r.first_name} {r.last_name ?? ""}</p>
          <p className="text-xs text-muted-foreground font-mono">{r.lead_number}</p>
        </div>
      ),
    },
    {
      id: "review",
      header: "Branch review",
      value: (r) => r.referral_decision ?? "pending",
      cell: (r) => (
        <div>
          <StatusChip status={r.referral_decision ?? "pending"} size="sm" label={r.referral_decision === "returned" ? "Returned to you" : r.referral_decision ?? "Awaiting review"} />
          {r.referral_note && <p className="mt-0.5 max-w-56 text-xs text-muted-foreground">{r.referral_note}</p>}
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
      id: "created_at",
      header: "Submitted",
      sortable: true,
      hideOnMobile: true,
      value: (r) => r.created_at,
      cell: (r) => <span className="text-xs">{new Date(r.created_at).toLocaleDateString("en-IN", { dateStyle: "medium" })}</span>,
    },
    {
      id: "status",
      header: "Status",
      sortable: true,
      value: (r) => r.status,
      cell: (r) => <StatusChip status={r.status ?? "new"} size="sm" />,
    },
  ];

  const handleExport = () => {
    const rows = list.data ?? [];
    exportRows(rows, EXPORT_COLUMNS, "my-submitted-leads");
    notify.success("Export ready", `${rows.length} leads downloaded`);
  };

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="My Leads"
        subtitle="Partner hub — all leads you have submitted on behalf of customers."
        icon={HeartHandshake}
        iconColor="oklch(0.65 0.14 65)"
        actions={
          <>
            <button
              type="button"
              onClick={handleExport}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg px-3 py-1.5 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Export
            </button>
            <Button size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => setShowCreateModal(true)}>
              <Plus className="w-3.5 h-3.5" /> Submit Lead
            </Button>
          </>
        }
      />

      {list.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Total Submitted" value={stats.total} tone="info" />
          <StatCard label="In Progress" value={stats.inProgress} tone="progress" />
          <StatCard label="Approved" value={stats.approved} tone="success" />
          <StatCard label="Disbursed" value={stats.disbursed} tone="success" />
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
        caption="My submitted leads"
        searchPlaceholder="Search your submitted leads…"
        exportFileName="my-submitted-leads"
        emptyState={
          <PresetEmptyState
            preset="leads"
            filtered={scope !== "All"}
            onAction={() => setShowCreateModal(true)}
          />
        }
      />

      <CreateLeadModal open={showCreateModal} onClose={() => setShowCreateModal(false)} />
    </div>
  );
}
