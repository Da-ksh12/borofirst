/**
 * Assignments — the unassigned leads queue.
 *
 * Rebuilt from a fully static shell. There is no `assignment_rules` table or
 * rule-evaluation engine in the backend — building a rule editor here would
 * be exactly the "fully-designed empty state with zero backing query"
 * pattern this pass exists to remove. What IS real: `leads.assigned_to_id`,
 * and the existing `useAssignLead()` mutation (`reassign_lead()`, migration
 * 0055) that already powers assignment from Lead Detail. This page is that
 * same real action, surfaced as a queue instead of buried per-lead. See
 * docs/RUNTIME_APPLICATION_AUDIT.md RC-4.
 */
import { useMemo, useState } from "react";
import { ListChecks } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useLeads, type Lead } from "@/data/leads.ts";
import { useRealtime } from "@/realtime/hooks.ts";
import { usePermissions } from "@/hooks/use-iam.ts";
import AssignLeadModal from "@/pages/leads/_components/AssignLeadModal.tsx";
import LeadDetailDrawer from "@/pages/leads/_components/LeadDetailDrawer.tsx";

const TERMINAL = ["closed", "lost", "rejected", "disbursed"];

function AssignAction({ lead, canAssign }: { lead: Lead; canAssign: boolean }) {
  const [open, setOpen] = useState(false);
  if (!canAssign) return null;
  return (
    <>
      <Button size="sm" className="text-xs cursor-pointer" onClick={() => setOpen(true)}>
        Assign
      </Button>
      {open && <AssignLeadModal lead={lead} open={open} onClose={() => setOpen(false)} />}
    </>
  );
}

export default function AdminAssignmentsPage() {
  useRealtime("leads");
  const perms = usePermissions();
  const canAssign = perms.can("leads", "assign");
  const list = useLeads({ limit: 300 });
  // Clicking a row opens the lead's profile (kept even after it gets assigned and leaves this queue).
  const [picked, setPicked] = useState<Lead | null>(null);
  const openLead = picked ? ((list.data ?? []).find((l) => l.id === picked.id) ?? picked) : null;

  const unassigned = useMemo(
    () => (list.data ?? []).filter((l) => !l.assigned_to_id && l.status && !TERMINAL.includes(l.status)),
    [list.data],
  );

  const stats = useMemo(() => {
    const rows = list.data ?? [];
    const active = rows.filter((r) => r.status && !TERMINAL.includes(r.status));
    return {
      unassigned: unassigned.length,
      totalActive: active.length,
      assignedActive: active.length - unassigned.length,
    };
  }, [list.data, unassigned]);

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
      id: "created_at",
      header: "Created",
      sortable: true,
      value: (r) => r.created_at,
      cell: (r) => <span className="text-xs">{new Date(r.created_at).toLocaleDateString("en-IN", { dateStyle: "medium" })}</span>,
    },
    {
      id: "status",
      header: "Status",
      value: (r) => r.status,
      cell: (r) => <StatusChip status={r.status ?? "new"} size="sm" />,
    },
  ];

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Assignments"
        subtitle="Admin view — leads awaiting assignment to an employee."
        icon={ListChecks}
        iconColor="oklch(0.45 0.14 260)"
      />

      {list.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
          <StatCard label="Unassigned" value={stats.unassigned} tone="danger" />
          <StatCard label="Assigned (Active)" value={stats.assignedActive} tone="success" />
          <StatCard label="Total Active Leads" value={stats.totalActive} tone="info" />
        </div>
      )}

      <DataTable
        data={unassigned}
        columns={columns}
        getRowId={(r) => r.id}
        onRowClick={(r) => setPicked(r)}
        isLoading={list.isLoading}
        error={list.error as Error | null}
        onRetry={() => void list.refetch()}
        caption="Unassigned leads"
        searchPlaceholder="Search unassigned leads…"
        exportFileName="unassigned-leads"
        rowActions={(row) => <AssignAction lead={row} canAssign={canAssign} />}
        emptyState={<PresetEmptyState preset="queue" />}
      />

      <LeadDetailDrawer lead={openLead} onClose={() => setPicked(null)} />
    </div>
  );
}
