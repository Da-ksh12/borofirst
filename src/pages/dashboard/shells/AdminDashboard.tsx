import { Link } from "react-router-dom";
import { motion } from "motion/react";
import { Users, TrendingUp, CreditCard, AlertCircle, Download, Plus, FileCheck, Building2, Banknote, Activity, ArrowRight } from "lucide-react";
import {
  KpiCard, SectionHeader, ChartPlaceholder, TablePlaceholder,
  FilterBar, QuickAction, OperationalPanel, StatusBadge,
} from "@/components/dashboard/DashboardPrimitives.tsx";
import { exportMetrics } from "@/lib/export.ts";
import { notify } from "@/lib/toast.ts";
import { useUserStats, useUsers } from "@/data/users.ts";
import { useFinanceDashboard } from "@/data/finance.ts";
import { useActivityLog } from "@/data/activity-log.ts";
import { useKycQueue } from "@/data/kyc.ts";
import { formatNumber, formatCurrencyCompact } from "@/data/client.ts";
import { useRealtime } from "@/realtime/hooks.ts";

import { useCanExport } from "@/permissions/exports.ts";
// BUG-06: values are read from live sources now. "Transactions" and "Open
// Tickets" have no function that means what the label says, so they keep the
// honest "No data yet" state rather than a fabricated figure.

export default function AdminDashboard() {
  useRealtime("dashboard");
  const userStats = useUserStats();
  const finance = useFinanceDashboard();
  const recentActivity = useActivityLog({ limit: 6 });
  const allUsers = useUsers();
  const recentUsers = [...(allUsers.data ?? [])]
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    .slice(0, 6);
  // kyc_status has no literal "pending" value — "awaiting approval" means
  // submitted or already under review, not yet approved/rejected.
  const kycQueue = useKycQueue(undefined, 50);
  const pendingKycRows = (kycQueue.data ?? [])
    .filter((r) => r.status === "submitted" || r.status === "under_review")
    .slice(0, 6);

  const KPIs = [
    { label: "Active Users", icon: Users, color: "oklch(0.38 0.12 245)",
      value: userStats.isLoading ? undefined : formatNumber(userStats.data?.active),
      sub: userStats.data ? `${formatNumber(userStats.data.total)} total` : undefined },
    { label: "Revenue (period)", icon: TrendingUp, color: "oklch(0.54 0.15 155)",
      value: finance.isLoading ? undefined : formatCurrencyCompact(finance.data?.today_revenue) },
    { label: "Transactions", icon: CreditCard, color: "oklch(0.60 0.10 220)" },
    { label: "Open Tickets", icon: AlertCircle, color: "oklch(0.70 0.18 65)" },
  ];

  // The Export button used to have no handler at all. It exports exactly what
  // is on screen — a tile with no value exports blank, not 0, so "not
  // measured" does not silently become "zero" in a spreadsheet.
  const canExport = useCanExport();
  const handleExport = () => {
    const rows = KPIs.map((k) => ({
      metric: k.label,
      value: k.value ?? "",
      detail: k.sub ?? "",
    }));
    exportMetrics(rows, "admin-dashboard");
    notify.success("Export ready", `${rows.length} metrics downloaded`);
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <SectionHeader
        title="Admin Dashboard"
        subtitle="Manage users, operations, and system configuration."
        actions={
          <>
            {canExport && (<button
              type="button"
              onClick={handleExport}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg px-3 py-1.5 transition-colors cursor-pointer">
              <Download className="w-3.5 h-3.5" /> Export
            </button>)}
            {/* Was a <button> with no handler. A control that navigates
                should be a link: it gets middle-click, open-in-new-tab and
                the correct role for a screen reader for free. */}
            <Link
              to="/users"
              className="flex items-center gap-1.5 text-xs font-semibold text-white px-3 py-1.5 rounded-lg cursor-pointer"
              style={{ background: "linear-gradient(135deg, var(--brand-blue), var(--brand-navy))" }}
            >
              <Plus className="w-3.5 h-3.5" /> Add User
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {KPIs.map((k, i) => <KpiCard key={k.label} {...k} iconColor={k.color} delay={0.05 * i} />)}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <ChartPlaceholder title="User Growth" subtitle="New registrations over time" type="line" height="h-52" delay={0.2} />
        </div>
        <ChartPlaceholder title="Process Status" subtitle="Workflow distribution" type="donut" height="h-52" delay={0.25} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {recentActivity.data && recentActivity.data.length > 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.3 }}
            className="bg-card rounded-2xl border border-border shadow-sm p-5"
          >
            <div className="flex items-center justify-between mb-4">
              <div>
                <p className="text-sm font-bold text-foreground">System Activity</p>
                <p className="text-xs text-muted-foreground mt-0.5">Recent administrative events</p>
              </div>
              <Link to="/activity" className="text-xs text-blue-600 hover:text-blue-800 cursor-pointer">View logs</Link>
            </div>
            <div className="space-y-1.5">
              {recentActivity.data.map((e) => (
                <div key={e.id} className="flex items-center justify-between gap-3 p-2.5 rounded-xl">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{e.event_code}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {e.actor_name ?? "System"} · {new Date(e.occurred_at).toLocaleString()}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        ) : (
          <OperationalPanel
            title="System Activity"
            subtitle="Recent administrative events"
            message={recentActivity.isLoading ? "Loading…" : "No recent activity"}
            detail={recentActivity.isLoading ? undefined : "Admin actions, role changes, and system events will appear here."}
            icon={Activity}
            iconColor="oklch(0.38 0.12 245)"
            delay={0.3}
            actions={<Link to="/activity" className="text-xs text-blue-600 hover:text-blue-800 cursor-pointer">View logs</Link>}
          />
        )}
        {pendingKycRows.length > 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.35 }}
            className="bg-card rounded-2xl border border-border shadow-sm p-5"
          >
            <div className="flex items-center justify-between mb-4">
              <div>
                <p className="text-sm font-bold text-foreground">Pending KYC Approvals</p>
                <p className="text-xs text-muted-foreground mt-0.5">Users awaiting KYC verification</p>
              </div>
              <Link to="/kyc" className="text-xs text-blue-600 hover:text-blue-800 cursor-pointer flex items-center gap-1">
                KYC Queue <ArrowRight className="w-3 h-3" />
              </Link>
            </div>
            <div className="space-y-1.5">
              {pendingKycRows.map((r) => (
                <Link
                  key={r.id}
                  to="/kyc"
                  className="flex items-center justify-between gap-3 p-3 rounded-xl hover:bg-secondary/70 transition-all cursor-pointer group"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{r.customer_name}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{r.customer_code}</p>
                  </div>
                  <StatusBadge status={r.status} />
                </Link>
              ))}
            </div>
          </motion.div>
        ) : (
          <OperationalPanel
            title="Pending KYC Approvals"
            subtitle="Users awaiting KYC verification"
            message={kycQueue.isLoading ? "Loading…" : "No pending approvals"}
            detail={kycQueue.isLoading ? undefined : "Submitted KYC requests awaiting admin approval will appear here."}
            icon={FileCheck}
            iconColor="oklch(0.54 0.15 155)"
            delay={0.35}
            actions={
              <Link to="/kyc" className="text-xs text-blue-600 hover:text-blue-800 cursor-pointer flex items-center gap-1">
                KYC Queue <ArrowRight className="w-3 h-3" />
              </Link>
            }
          />
        )}
      </div>

      <FilterBar filters={["All", "Today", "This Week", "This Month"]} delay={0.4} />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {recentUsers.length > 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.42 }}
            className="rounded-2xl overflow-hidden bg-card border border-border shadow-sm"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <div>
                <p className="text-sm font-semibold text-foreground">User Management</p>
                <p className="text-xs text-muted-foreground mt-0.5">Most recently added users</p>
              </div>
              <Link to="/users" className="text-xs text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer">
                All Users <ArrowRight className="w-3 h-3" />
              </Link>
            </div>
            <div className="divide-y divide-border">
              {recentUsers.map((u) => (
                <Link
                  key={u.id}
                  to="/users"
                  className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-secondary/50 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{u.full_name}</p>
                    <p className="text-xs text-muted-foreground mt-0.5 truncate">{u.email ?? u.phone ?? "—"}</p>
                  </div>
                  <StatusBadge status={u.status} />
                </Link>
              ))}
            </div>
          </motion.div>
        ) : (
          <TablePlaceholder
            title="User Management"
            subtitle="All registered users"
            columns={["User", "Email", "Role", "Status", "Joined", "Actions"]}
            emptyMessage={allUsers.isLoading ? "Loading…" : "No users registered yet"}
            emptyDetail={allUsers.isLoading ? undefined : "Users will appear here once they sign up and are assigned roles."}
            delay={0.42}
          />
        )}
        <TablePlaceholder
          title="Recent Transactions"
          subtitle="Financial activity log"
          columns={["Reference", "User", "Amount", "Date", "Status"]}
          emptyMessage="No transactions recorded"
          emptyDetail="Financial transactions will appear here once processed."
          delay={0.45}
        />
      </div>

      <div className="rounded-2xl p-5" style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)" }}>
        <p className="text-sm font-semibold text-foreground mb-4">Quick Actions</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            { icon: Users,     label: "Manage Users",    iconColor: "oklch(0.38 0.12 245)" },
            { icon: FileCheck, label: "Approve KYC",     iconColor: "oklch(0.54 0.15 155)" },
            { icon: Banknote,  label: "Process Payouts", iconColor: "oklch(0.65 0.14 65)"  },
            { icon: Building2, label: "Bank Processes",  iconColor: "oklch(0.60 0.10 220)" },
          ].map((a) => <QuickAction key={a.label} {...a} />)}
        </div>
      </div>
    </div>
  );
}
