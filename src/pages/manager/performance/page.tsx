/**
 * Performance — team leaderboard.
 *
 * Rebuilt from a fully static shell to `report_employee_productivity()`
 * (migration 0036, wrapped as `useProductivityReport()` in data/queues.ts) —
 * a real, tested function with no prior UI caller. See
 * docs/RUNTIME_APPLICATION_AUDIT.md RC-4.
 */
import { useMemo } from "react";
import { UserCheck, Download } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { useProductivityReport, type ProductivityReportRow } from "@/data/queues.ts";

type RankedRow = ProductivityReportRow & { rank: number };

export default function ManagerPerformancePage() {
  const report = useProductivityReport();

  const ranked: RankedRow[] = useMemo(() => {
    const rows = [...(report.data ?? [])];
    rows.sort((a, b) => b.credit_approved - a.credit_approved);
    return rows.map((r, i) => ({ ...r, rank: i + 1 }));
  }, [report.data]);

  const stats = useMemo(() => {
    const rows = report.data ?? [];
    const totalApproved = rows.reduce((a, r) => a + r.credit_approved, 0);
    const totalAssessed = rows.reduce((a, r) => a + r.credit_assessed, 0);
    const avgTat = rows.filter((r) => r.avg_credit_tat_hours !== null);
    const avgTatHours = avgTat.length ? avgTat.reduce((a, r) => a + (r.avg_credit_tat_hours ?? 0), 0) / avgTat.length : null;
    return { totalApproved, totalAssessed, avgTatHours, members: rows.length };
  }, [report.data]);

  const columns: Column<RankedRow>[] = [
    {
      id: "rank",
      header: "Rank",
      align: "right",
      value: (r) => r.rank,
      cell: (r) => <span className="font-bold text-muted-foreground">#{r.rank}</span>,
    },
    {
      id: "employee_name",
      header: "Employee",
      sortable: true,
      value: (r) => r.employee_name,
      cell: (r) => (
        <div>
          <p className="font-medium">{r.employee_name}</p>
          <p className="text-xs text-muted-foreground">{r.department_name ?? "—"}</p>
        </div>
      ),
    },
    {
      id: "credit_assessed",
      header: "Assessed",
      sortable: true,
      align: "right",
      value: (r) => r.credit_assessed,
      cell: (r) => <Cell value={r.credit_assessed} />,
    },
    {
      id: "credit_approved",
      header: "Approved",
      sortable: true,
      align: "right",
      value: (r) => r.credit_approved,
      cell: (r) => <span className="font-medium text-success">{r.credit_approved}</span>,
    },
    {
      id: "queries_resolved",
      header: "Queries Resolved",
      sortable: true,
      align: "right",
      value: (r) => r.queries_resolved,
      cell: (r) => <Cell value={r.queries_resolved} />,
    },
    {
      id: "avg_credit_tat_hours",
      header: "Avg. Time",
      sortable: true,
      align: "right",
      value: (r) => r.avg_credit_tat_hours,
      cell: (r) => (r.avg_credit_tat_hours === null ? <Cell value={null} /> : <span>{r.avg_credit_tat_hours.toFixed(1)}h</span>),
    },
  ];

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Performance"
        subtitle="Team leaderboard — Credit, Banking and Operations activity, last 30 days."
        icon={UserCheck}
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

      {report.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Team Members" value={stats.members} tone="info" />
          <StatCard label="Files Assessed" value={stats.totalAssessed} tone="progress" />
          <StatCard label="Files Approved" value={stats.totalApproved} tone="success" />
          <StatCard label="Avg. Turnaround" value={stats.avgTatHours ? `${stats.avgTatHours.toFixed(1)}h` : "—"} tone="info" />
        </div>
      )}

      <DataTable
        data={ranked}
        columns={columns}
        getRowId={(r) => r.employee_code}
        isLoading={report.isLoading}
        error={report.error as Error | null}
        onRetry={() => void report.refetch()}
        caption="Performance leaderboard"
        searchPlaceholder="Search by employee…"
        exportFileName="team-performance"
        emptyState={<PresetEmptyState preset="reports" />}
      />
    </div>
  );
}
