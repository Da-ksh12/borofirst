/**
 * Branches — `org_units` filtered to `unit_type = 'branch'`. See
 * `data/branches.ts` for why this reads `org_units` rather than a
 * dedicated table.
 */
import { useState } from "react";
import { Building2, Plus } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { Button } from "@/components/ui/button.tsx";
import { usePermissions } from "@/hooks/use-iam.ts";
import { useBranches, type Branch } from "@/data/branches.ts";
import CreateBranchDialog from "./_components/CreateBranchDialog.tsx";
import BranchDetailDrawer from "./_components/BranchDetailDrawer.tsx";

export default function BranchesPage() {
  const perms = usePermissions();
  const canWrite = perms.isSuperAdmin || perms.can("settings", "configure") || perms.can("org_units", "create");
  const branches = useBranches();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [focusBranchId, setFocusBranchId] = useState<string | null>(null);

  // Derived from the live query, not a snapshot of the row that was clicked —
  // the drawer edits and activates/deactivates in place, so it must pick up
  // its own mutations' refetch instead of showing stale data until reopened.
  const selected = branches.data?.find((b) => b.id === selectedId) ?? null;

  const columns: Column<Branch>[] = [
    {
      id: "name",
      header: "Branch",
      sortable: true,
      value: (r) => r.name,
      cell: (r) => (
        <div>
          <p className="font-medium">{r.name}</p>
          <p className="text-xs text-muted-foreground font-mono">{r.code}</p>
        </div>
      ),
    },
    {
      id: "parent_name",
      header: "Reports to",
      sortable: true,
      value: (r) => r.parent_name,
      cell: (r) => <Cell value={r.parent_name} />,
    },
    {
      id: "state_name",
      header: "State",
      sortable: true,
      hideOnMobile: true,
      value: (r) => r.state_name,
      cell: (r) => <Cell value={r.state_name} />,
    },
    {
      id: "employee_count",
      header: "Employees",
      sortable: true,
      align: "right",
      value: (r) => r.employee_count,
      cell: (r) => <span className="font-medium">{r.employee_count}</span>,
    },
    {
      id: "phone",
      header: "Phone",
      hideOnMobile: true,
      value: (r) => r.phone,
      cell: (r) => <Cell value={r.phone} />,
    },
    {
      id: "is_active",
      header: "Status",
      sortable: true,
      value: (r) => (r.is_active ? "active" : "inactive"),
      cell: (r) => <StatusChip status={r.is_active ? "active" : "inactive"} size="sm" />,
    },
  ];

  const activeCount = (branches.data ?? []).filter((b) => b.is_active).length;
  const totalEmployees = (branches.data ?? []).reduce((a, b) => a + b.employee_count, 0);
  const stateCount = new Set((branches.data ?? []).map((b) => b.state_name).filter(Boolean)).size;

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Branches"
        subtitle="Branch network — organisation, contact details and headcount."
        icon={Building2}
        iconColor="oklch(0.45 0.14 260)"
        actions={
          canWrite && (
            <Button size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => setCreateOpen(true)}>
              <Plus className="w-3.5 h-3.5" /> New Branch
            </Button>
          )
        }
      />

      {branches.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Total Branches" value={branches.data?.length ?? 0} tone="info" />
          <StatCard label="Active" value={activeCount} tone="success" />
          <StatCard label="States" value={stateCount} tone="neutral" />
          <StatCard label="Employees" value={totalEmployees} tone="progress" />
        </div>
      )}

      <DataTable
        data={branches.data}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={branches.isLoading}
        error={branches.error as Error | null}
        onRetry={() => void branches.refetch()}
        caption="Branches"
        searchPlaceholder="Search branches…"
        exportFileName="branches"
        onRowClick={(row) => setSelectedId(row.id)}
        emptyState={<PresetEmptyState preset="search" />}
        focusRowId={focusBranchId}
      />

      <BranchDetailDrawer branch={selected} onClose={() => setSelectedId(null)} />
      <CreateBranchDialog open={createOpen} onClose={() => setCreateOpen(false)} onCreated={setFocusBranchId} />
    </div>
  );
}
