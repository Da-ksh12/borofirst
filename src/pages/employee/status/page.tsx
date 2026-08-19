/**
 * My Status — a read-only log of status changes I've made.
 *
 * Rebuilt from a fully static shell (and a "Log Update" button that opened
 * nothing) to `status_history` — status changes are made through each
 * entity's own screen (e.g. the lead status control on Lead Detail); this is
 * the audit trail of that, not a second place to make them. See
 * docs/RUNTIME_APPLICATION_AUDIT.md RC-4.
 */
import { useMemo } from "react";
import { Activity } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { useAuthContext } from "@/hooks/use-iam.ts";
import { useMyStatusHistory, type StatusHistoryEntry } from "@/data/status-history.ts";

export default function EmployeeStatusPage() {
  const auth = useAuthContext();
  const list = useMyStatusHistory(auth?.user.id);

  const stats = useMemo(() => {
    const rows = list.data ?? [];
    const todayStart = new Date().setHours(0, 0, 0, 0);
    return {
      total: rows.length,
      today: rows.filter((r) => new Date(r.changed_at).getTime() >= todayStart).length,
      entities: new Set(rows.map((r) => `${r.entity_type}:${r.entity_id}`)).size,
    };
  }, [list.data]);

  const columns: Column<StatusHistoryEntry>[] = [
    {
      id: "entity_type",
      header: "Entity",
      sortable: true,
      value: (r) => r.entity_type,
      cell: (r) => <span className="font-medium capitalize">{r.entity_type.replace(/_/g, " ")}</span>,
    },
    {
      id: "from_status",
      header: "From",
      hideOnMobile: true,
      value: (r) => r.from_status,
      cell: (r) => (r.from_status ? <StatusChip status={r.from_status} size="sm" /> : <Cell value={null} />),
    },
    {
      id: "to_status",
      header: "To",
      value: (r) => r.to_status,
      cell: (r) => <StatusChip status={r.to_status} size="sm" />,
    },
    {
      id: "reason",
      header: "Note",
      value: (r) => r.reason ?? r.notes,
      cell: (r) => <Cell value={r.reason ?? r.notes} />,
    },
    {
      id: "changed_at",
      header: "Updated On",
      sortable: true,
      value: (r) => r.changed_at,
      cell: (r) => <span className="text-xs">{new Date(r.changed_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</span>,
    },
  ];

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="My Status Updates"
        subtitle="A log of status changes you've recorded, across leads, applications and tasks."
        icon={Activity}
        iconColor="oklch(0.60 0.10 220)"
      />

      {list.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
          <StatCard label="Total Updates" value={stats.total} tone="info" />
          <StatCard label="Updated Today" value={stats.today} tone="success" />
          <StatCard label="Records Touched" value={stats.entities} tone="progress" />
        </div>
      )}

      <DataTable
        data={list.data}
        columns={columns}
        getRowId={(r) => String(r.id)}
        isLoading={list.isLoading}
        error={list.error as Error | null}
        onRetry={() => void list.refetch()}
        caption="Status update log"
        searchPlaceholder="Search by entity or status…"
        exportFileName="my-status-updates"
        emptyState={<PresetEmptyState preset="search" />}
      />
    </div>
  );
}
