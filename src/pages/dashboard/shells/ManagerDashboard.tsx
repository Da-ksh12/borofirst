import { Link } from "react-router-dom";
import { Target, Users, BarChart3, CheckCircle, Download, Plus, UserCheck, Briefcase, ArrowRight } from "lucide-react";
import {
  KpiCard, SectionHeader, ChartPlaceholder, TablePlaceholder,
  FilterBar, QuickAction, OperationalPanel,
} from "@/components/dashboard/DashboardPrimitives.tsx";
import { exportMetrics } from "@/lib/export.ts";
import { notify } from "@/lib/toast.ts";
import { useLeadStats } from "@/data/leads.ts";
import { useUserStats } from "@/data/users.ts";
import { formatNumber, formatPercent } from "@/data/client.ts";
import { useRealtime } from "@/realtime/hooks.ts";

// BUG-06: wired to live lead and team counts.
//
// Conversion is computed here from the same status counts the pipeline tiles
// use, rather than invented: converted / total. It is left EMPTY when there
// are no leads at all — 0/0 is undefined, and rendering "0%" would report a
// failure the business has not had.

export default function ManagerDashboard() {
  useRealtime("dashboard");
  const leadStats = useLeadStats();
  const userStats = useUserStats();

  const total = leadStats.data?.total ?? 0;
  const converted = leadStats.data?.converted ?? 0;

  const KPIs = [
    { label: "Total Leads", icon: Target, color: "oklch(0.38 0.12 245)",
      value: leadStats.isLoading ? undefined : formatNumber(total) },
    { label: "Team Members", icon: Users, color: "oklch(0.54 0.15 155)",
      value: userStats.isLoading ? undefined : formatNumber(userStats.data?.employees) },
    { label: "Conversion Rate", icon: BarChart3, color: "oklch(0.60 0.10 220)",
      value: leadStats.isLoading || total === 0 ? undefined : formatPercent((converted / total) * 100),
      sub: total === 0 ? "No leads yet" : `${formatNumber(converted)} of ${formatNumber(total)}` },
    { label: "Converted", icon: CheckCircle, color: "oklch(0.70 0.12 175)",
      value: leadStats.isLoading ? undefined : formatNumber(converted) },
  ];

  // The Export button used to have no handler at all. It exports exactly what
  // is on screen — a tile with no value exports blank, not 0, so "not
  // measured" does not silently become "zero" in a spreadsheet.
  const handleExport = () => {
    const rows = KPIs.map((k) => ({
      metric: k.label,
      value: k.value ?? "",
      detail: k.sub ?? "",
    }));
    exportMetrics(rows, "manager-dashboard");
    notify.success("Export ready", `${rows.length} metrics downloaded`);
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <SectionHeader
        title="Manager Dashboard"
        subtitle="Team performance, lead pipelines, and conversion analytics."
        actions={
          <>
            <button
              type="button"
              onClick={handleExport}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg px-3 py-1.5 transition-colors cursor-pointer">
              <Download className="w-3.5 h-3.5" /> Export
            </button>
            <Link
              to="/leads"
              className="flex items-center gap-1.5 text-xs font-semibold text-white px-3 py-1.5 rounded-lg cursor-pointer"
              style={{ background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.30 0.12 255))" }}
            >
              <Plus className="w-3.5 h-3.5" /> New Lead
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {KPIs.map((k, i) => <KpiCard key={k.label} {...k} iconColor={k.color} delay={0.05 * i} />)}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <ChartPlaceholder title="Lead Pipeline" subtitle="Leads by stage" type="bar" height="h-52" delay={0.2} />
        </div>
        <ChartPlaceholder title="Win Rate" subtitle="Won vs Lost leads" type="donut" height="h-52" delay={0.25} />
      </div>

      <FilterBar filters={["All Leads", "My Team", "High Priority", "This Month", "Won"]} delay={0.3} />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <TablePlaceholder
          title="Lead Pipeline"
          subtitle="Active leads assigned to your team"
          columns={["Lead", "Company", "Value", "Stage", "Assigned", "Status"]}
          emptyMessage="No leads in pipeline"
          emptyDetail="Leads assigned to your team will appear here."
          delay={0.35}
        />
        <OperationalPanel
          title="Team Performance"
          subtitle="Employee activity and metrics"
          message="No team performance data yet"
          detail="Employee conversion metrics and activity will appear once leads are processed."
          icon={Users}
          iconColor="oklch(0.54 0.15 155)"
          delay={0.4}
          actions={
            <Link to="/users" className="text-xs text-blue-600 hover:text-blue-800 cursor-pointer flex items-center gap-1">
              Team <ArrowRight className="w-3 h-3" />
            </Link>
          }
        />
      </div>

      <div className="rounded-2xl p-5" style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)" }}>
        <p className="text-sm font-semibold text-foreground mb-4">Quick Actions</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            { icon: Plus,      label: "Add Lead",        iconColor: "oklch(0.38 0.12 245)" },
            { icon: UserCheck, label: "Review Team",     iconColor: "oklch(0.54 0.15 155)" },
            { icon: Briefcase, label: "Manage Policies", iconColor: "oklch(0.60 0.10 220)" },
            { icon: BarChart3, label: "View Reports",    iconColor: "oklch(0.70 0.12 175)" },
          ].map((a) => <QuickAction key={a.label} {...a} />)}
        </div>
      </div>
    </div>
  );
}
