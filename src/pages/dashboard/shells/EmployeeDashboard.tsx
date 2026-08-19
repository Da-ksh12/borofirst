import { Link } from "react-router-dom";
import {
  Target, CheckSquare, Clock, PackageCheck, Plus, FileText,
  ArrowRight, GitMerge, UserCheck,
} from "lucide-react";
import {
  KpiCard, SectionHeader, TablePlaceholder, OperationalPanel, QuickAction,
} from "@/components/dashboard/DashboardPrimitives.tsx";
import { useLeadStats } from "@/data/leads.ts";
import { useTaskStats, useDocsSubmittedToday } from "@/data/tasks.ts";
import { formatNumber } from "@/data/client.ts";
import { useAuthContext } from "@/hooks/use-iam.ts";
import { motion } from "motion/react";
import { useRealtime } from "@/realtime/hooks.ts";

// BUG-06: "Assigned Leads" reads the live lead count, already scoped to this
// employee by RLS — no client-side filtering, and no way to widen it.
//
// The task/document tiles now read real counts too (data/tasks.ts). Task CRUD
// itself is still not built, but "how many of MY tasks are due today" is a
// genuine, narrow, real query against a table that already exists — showing
// the true current answer (0, right now, since nothing has been assigned)
// is what the real-data rule asks for. A "No data yet" skeleton was a
// reasonable-looking placeholder that was actually just as unverified as a
// fabricated number — neither was the real count.

const QUICK_LINKS = [
  { label: "Task Queue",     href: "/employee/tasks",   icon: CheckSquare,  color: "oklch(0.38 0.12 245)" },
  { label: "Assigned Leads", href: "/employee/leads",   icon: PackageCheck, color: "oklch(0.65 0.14 65)"  },
  { label: "Status Updates", href: "/employee/status",  icon: GitMerge,     color: "oklch(0.54 0.15 155)" },
  { label: "New Application",href: "/onboarding/customer", icon: Plus,      color: "oklch(0.60 0.10 220)" },
];

export default function EmployeeDashboard() {
  useRealtime("dashboard");
  const context = useAuthContext();
  const leadStats = useLeadStats();
  const taskStats = useTaskStats(context?.employee?.id);
  const docsToday = useDocsSubmittedToday(context?.user.id);

  const KPIs = [
    { label: "Assigned Leads", icon: PackageCheck, color: "oklch(0.38 0.12 245)",
      value: leadStats.isLoading ? undefined : formatNumber(leadStats.data?.total) },
    { label: "Tasks Due Today", icon: Clock, color: "oklch(0.65 0.18 30)",
      value: taskStats.isLoading ? undefined : formatNumber(taskStats.data?.dueToday),
      sub: taskStats.data?.overdue ? `${taskStats.data.overdue} overdue` : undefined },
    { label: "Completed Today", icon: CheckSquare, color: "oklch(0.54 0.15 155)",
      value: taskStats.isLoading ? undefined : formatNumber(taskStats.data?.completedToday) },
    { label: "Docs Submitted", icon: FileText, color: "oklch(0.70 0.12 175)",
      value: docsToday.isLoading ? undefined : formatNumber(docsToday.data) },
  ];

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1200px] mx-auto">
      <SectionHeader
        title="My Workspace"
        subtitle="Assigned leads, task queue, and daily work priorities."
        actions={
          <Link
            to="/employee/tasks"
            className="flex items-center gap-1.5 text-xs font-semibold text-white px-3 py-1.5 rounded-lg cursor-pointer"
            style={{ background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.30 0.12 255))" }}
          >
            View Tasks
          </Link>
        }
      />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {KPIs.map((k, i) => <KpiCard key={k.label} {...k} iconColor={k.color} delay={0.05 * i} />)}
      </div>

      {/* Quick Links */}
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, delay: 0.22 }}
        className="grid grid-cols-2 sm:grid-cols-4 gap-3"
      >
        {QUICK_LINKS.map((link) => (
          <Link
            key={link.href}
            to={link.href}
            className="flex flex-col items-center gap-2 p-4 rounded-2xl hover:shadow-md transition-all group cursor-pointer"
            style={{ background: "oklch(1 0 0)", border: `1.5px solid ${link.color}20` }}
          >
            <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: `${link.color}15` }}>
              <link.icon className="w-5 h-5 transition-transform group-hover:scale-110" style={{ color: link.color }} />
            </div>
            <span className="text-xs font-semibold text-foreground text-center leading-tight">{link.label}</span>
            <ArrowRight className="w-3 h-3 text-muted-foreground group-hover:text-foreground transition-colors" />
          </Link>
        ))}
      </motion.div>

      <OperationalPanel
        title="My Task Queue"
        subtitle="Tasks assigned to you by your manager"
        message="No tasks assigned yet"
        detail="Tasks will appear here once your manager assigns leads or actions to you."
        icon={Clock}
        iconColor="oklch(0.38 0.12 245)"
        delay={0.28}
        actions={
          <Link to="/employee/tasks" className="text-xs font-semibold flex items-center gap-1 cursor-pointer" style={{ color: "oklch(0.38 0.12 245)" }}>
            All Tasks <ArrowRight className="w-3 h-3" />
          </Link>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <TablePlaceholder
          title="My Assigned Leads"
          subtitle="Leads assigned to me for processing"
          columns={["Lead ID", "Customer", "Product", "Priority", "Status"]}
          emptyMessage="No leads assigned yet"
          emptyDetail="Leads assigned by your manager will appear here."
          delay={0.32}
        />
        <TablePlaceholder
          title="Status Updates Log"
          subtitle="Recent status changes I've recorded"
          columns={["Lead", "Change", "Updated On", "Note"]}
          emptyMessage="No status updates yet"
          emptyDetail="Status changes you record will be tracked here."
          delay={0.37}
        />
      </div>

      <div className="rounded-2xl p-5" style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)" }}>
        <p className="text-sm font-semibold text-foreground mb-4">Quick Actions</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            { icon: CheckSquare, label: "Task Queue",     iconColor: "oklch(0.38 0.12 245)" },
            { icon: FileText,    label: "Upload Doc",     iconColor: "oklch(0.54 0.15 155)" },
            { icon: GitMerge,    label: "Status Update",  iconColor: "oklch(0.60 0.10 220)" },
            { icon: UserCheck,   label: "My Performance", iconColor: "oklch(0.70 0.12 175)" },
          ].map((a) => <QuickAction key={a.label} {...a} />)}
        </div>
      </div>
    </div>
  );
}
