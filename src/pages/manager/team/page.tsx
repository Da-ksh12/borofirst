/**
 * My Team — manager's roster and team lead activity.
 *
 * Rebuilt from a fully static shell to `useMyTeam()` (new, data/users.ts) for
 * the roster and `useLeads()`/`useLeadStats()` for team activity — both
 * already scope to "my team" via RLS (`auth_team_scope()`), reused rather
 * than reinvented. See docs/RUNTIME_APPLICATION_AUDIT.md RC-4.
 */
import { useMemo } from "react";
import { Users, Download } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { useMyTeam, type TeamMember } from "@/data/users.ts";
import { useLeads } from "@/data/leads.ts";

const TERMINAL = ["closed", "lost", "rejected", "disbursed"];

export default function ManagerTeamPage() {
  const team = useMyTeam();
  const leads = useLeads({ limit: 200 });

  const stats = useMemo(() => {
    const rows = leads.data ?? [];
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
    return {
      activeLeads: rows.filter((r) => r.status && !TERMINAL.includes(r.status)).length,
      closedThisWeek: rows.filter((r) => r.status === "disbursed" && new Date(r.updated_at).getTime() >= weekAgo).length,
      newJoiners: (team.data ?? []).filter((m) => new Date(m.joined_on).getTime() >= monthStart).length,
    };
  }, [leads.data, team.data]);

  const columns: Column<TeamMember>[] = [
    {
      id: "name",
      header: "Employee",
      sortable: true,
      value: (r) => r.name,
      cell: (r) => (
        <div>
          <p className="font-medium">{r.name}</p>
          <p className="text-xs text-muted-foreground">{r.email}</p>
        </div>
      ),
    },
    {
      id: "designation",
      header: "Role",
      value: (r) => r.designation,
      cell: (r) => <Cell value={r.designation} />,
    },
    {
      id: "department",
      header: "Department",
      hideOnMobile: true,
      value: (r) => r.department,
      cell: (r) => <Cell value={r.department} />,
    },
    {
      id: "joined_on",
      header: "Joined",
      sortable: true,
      hideOnMobile: true,
      value: (r) => r.joined_on,
      cell: (r) => <span className="text-xs">{new Date(r.joined_on).toLocaleDateString("en-IN", { dateStyle: "medium" })}</span>,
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
        title="My Team"
        subtitle="Manager view — your team's roster and lead activity."
        icon={Users}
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

      {team.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Team Members" value={team.data?.length ?? 0} tone="info" />
          <StatCard label="Active Leads" value={stats.activeLeads} tone="progress" />
          <StatCard label="Disbursed This Week" value={stats.closedThisWeek} tone="success" />
          <StatCard label="New Joiners (MTD)" value={stats.newJoiners} tone="info" />
        </div>
      )}

      <DataTable
        data={team.data}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={team.isLoading}
        error={team.error as Error | null}
        onRetry={() => void team.refetch()}
        caption="Team roster"
        searchPlaceholder="Search team members…"
        exportFileName="my-team"
        emptyState={<PresetEmptyState preset="search" />}
      />
    </div>
  );
}
