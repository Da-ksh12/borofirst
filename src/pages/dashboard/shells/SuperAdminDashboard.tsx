/**
 * SuperAdmin Dashboard — full system overview.
 *
 * Wired to live sources in the Stabilization Sprint (BUG-06). Two tiles remain
 * intentionally empty; see the note above the KPI array.
 */
import { motion } from "motion/react";
import { Link } from "react-router-dom";
import {
  Target, Users, CreditCard, TrendingUp, FileCheck, Banknote,
  Building2, BarChart3, Shield, Activity, Bell, UserPlus, FileText,
  Download, InboxIcon, ArrowRight, Handshake, ClipboardList, UserCog,
} from "lucide-react";
import {
  KpiCard, SectionHeader, ChartPlaceholder, TablePlaceholder,
  FilterBar, QuickAction, DarkStatCard, OperationalPanel, AttentionPanel,
} from "@/components/dashboard/DashboardPrimitives.tsx";
import { exportMetrics } from "@/lib/export.ts";
import { notify } from "@/lib/toast.ts";
import { useLeadStats } from "@/data/leads.ts";
import { useUserStats, useRolesCount, useActiveSessionsCount } from "@/data/users.ts";
import { useFinanceDashboard } from "@/data/finance.ts";
import { useBankingDashboard } from "@/data/queues.ts";
import { usePartnerStats } from "@/data/partners.ts";
import { useAttentionSummary } from "@/data/attention.ts";
import { formatNumber, formatCurrencyCompact } from "@/data/client.ts";
import { useRealtime, useRealtimeTables } from "@/realtime/hooks.ts";

// BUG-06: this array carried labels and colours but no values, so all eight
// tiles rendered "No data yet" permanently. Each now reads a live source.
//
// Two tiles are deliberately left without one. "Transactions" and "KYC
// Approved" have no function that means what the label says — inventing a
// query to fill them would put a number on screen that nobody could defend.
// They keep the honest empty state until the metric is defined.
//
// "System Uptime" and "Alerts Today" (below) are the same situation: there is
// no uptime-monitoring table and no definition of what counts as an "alert"
// anywhere in the schema. "Active Sessions" and "Roles Defined" DO have real,
// unambiguous sources (`user_sessions.ended_at is null`, `roles.is_active`)
// and are wired below.

export default function SuperAdminDashboard() {
  useRealtime("dashboard");
  useRealtimeTables(["roles", "role_permissions"]);
  const leadStats = useLeadStats();
  const userStats = useUserStats();
  const finance = useFinanceDashboard();
  const banking = useBankingDashboard();
  const rolesCount = useRolesCount();
  const activeSessions = useActiveSessionsCount();
  const partnerStats = usePartnerStats();
  const attention = useAttentionSummary();

  const ATTENTION_ITEMS = [
    { label: "Pending partner approvals", count: partnerStats.data?.pending ?? 0,
      href: "/partners", icon: Handshake, iconColor: "oklch(0.65 0.14 65)" },
    { label: "Unassigned leads", count: attention.data?.unassignedLeads ?? 0,
      href: "/leads", icon: Target, iconColor: "oklch(0.42 0.18 245)" },
    { label: "Overdue tasks", count: attention.data?.overdueTasks ?? 0,
      href: "/tasks", icon: ClipboardList, iconColor: "oklch(0.55 0.18 30)" },
  ];
  const attentionLoading = partnerStats.isLoading || attention.isLoading;

  // DarkStatCard treats `value` as falsy-checked (`value ? … : skeleton`), so
  // a genuine zero must arrive as the non-empty string "0", not the number 0
  // — formatNumber() always returns a string, which is what makes this safe.
  const DARK_STATS = [
    { label: "System Uptime",   icon: Activity, value: undefined },
    { label: "Active Sessions", icon: Users,
      value: activeSessions.isLoading ? undefined : formatNumber(activeSessions.data) },
    { label: "Alerts Today",    icon: Bell,     value: undefined },
    { label: "Roles Defined",   icon: Shield,
      value: rolesCount.isLoading ? undefined : formatNumber(rolesCount.data) },
  ];

  const KPIs = [
    { label: "Total Leads", icon: Target, color: "oklch(0.42 0.18 245)",
      value: leadStats.isLoading ? undefined : formatNumber(leadStats.data?.total) },
    { label: "Active Users", icon: Users, color: "oklch(0.54 0.15 155)",
      value: userStats.isLoading ? undefined : formatNumber(userStats.data?.active),
      sub: userStats.data ? `${formatNumber(userStats.data.total)} total` : undefined },
    { label: "Disbursed (₹)", icon: TrendingUp, color: "oklch(0.38 0.12 245)",
      value: finance.isLoading ? undefined : formatCurrencyCompact(finance.data?.disbursed_amount) },
    { label: "Transactions", icon: CreditCard, color: "oklch(0.60 0.10 220)" },
    { label: "KYC Approved", icon: FileCheck, color: "oklch(0.50 0.14 260)" },
    { label: "Pending Payouts", icon: Banknote, color: "oklch(0.65 0.14 65)",
      value: finance.isLoading ? undefined : formatCurrencyCompact(finance.data?.pending_payout),
      sub: finance.data ? `${formatNumber(finance.data.pending_payout_count)} in queue` : undefined },
    { label: "Bank Processes", icon: Building2, color: "oklch(0.38 0.12 245)",
      value: banking.isLoading ? undefined : formatNumber(banking.data?.pending_submission) },
    { label: "Commissions Due", icon: BarChart3, color: "oklch(0.54 0.15 155)",
      value: finance.isLoading ? undefined : formatCurrencyCompact(finance.data?.pending_commission),
      sub: finance.data ? `${formatNumber(finance.data.pending_commission_count)} pending` : undefined },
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
    exportMetrics(rows, "system-overview");
    notify.success("Export ready", `${rows.length} metrics downloaded`);
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1600px] mx-auto">
      <SectionHeader
        title="System Overview"
        subtitle="Complete operational visibility across leads, users, and financial flows."
        delay={0}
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
              <Target className="w-3.5 h-3.5" /> View Leads
            </Link>
          </>
        }
      />

      {/* KPI Grid — all empty */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-3">
        {KPIs.map((k, i) => (
          <KpiCard key={k.label} {...k} iconColor={k.color} delay={0.04 * i} />
        ))}
      </div>

      {/* Needs Your Attention — real, actionable items, not a static empty state */}
      <AttentionPanel
        title="Needs Your Attention"
        subtitle="Items waiting on a decision"
        items={ATTENTION_ITEMS}
        isLoading={attentionLoading}
        delay={0.15}
      />

      {/* Lead Pipeline + Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Lead pipeline — empty state */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.2 }}
          className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm p-5"
        >
          <div className="flex items-center justify-between mb-4">
            <div>
              <p className="text-sm font-bold text-slate-800">Lead Pipeline</p>
              <p className="text-xs text-slate-500">Status distribution across all stages</p>
            </div>
            <Link to="/leads" className="text-xs text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer">
              View all <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="flex flex-col items-center py-10">
            <div className="w-11 h-11 rounded-2xl bg-secondary flex items-center justify-center mb-3">
              <InboxIcon className="w-5 h-5 text-muted-foreground" />
            </div>
            <p className="text-sm font-semibold text-foreground mb-1">No leads available yet</p>
            <p className="text-xs text-muted-foreground text-center max-w-[220px]">
              Once leads are created, the pipeline stages will appear here.
            </p>
          </div>
        </motion.div>
        <ChartPlaceholder title="Lead Status Distribution" subtitle="Current pipeline" type="donut" height="h-auto" delay={0.25} />
      </div>

      {/* Charts row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartPlaceholder title="Monthly Disbursements" subtitle="Loan disbursals over time" type="bar" height="h-48" delay={0.28} />
        <ChartPlaceholder title="Revenue Trend" subtitle="Income & commission flow" type="area" height="h-48" delay={0.3} />
      </div>

      {/* Dark stat row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {DARK_STATS.map((s, i) => (
          <DarkStatCard key={s.label} {...s} delay={0.35 + i * 0.05} />
        ))}
      </div>

      {/* Activity + Verifications */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <OperationalPanel
          title="Recent Activity"
          subtitle="System-wide operational events"
          message="No recent activities"
          detail="System events, lead updates, and user actions will appear here."
          icon={Activity}
          iconColor="oklch(0.42 0.18 245)"
          delay={0.4}
          actions={<Link to="/activity" className="text-xs text-blue-600 hover:text-blue-800 cursor-pointer">View all</Link>}
        />
        <OperationalPanel
          title="Pending Verifications"
          subtitle="KYC and document review queue"
          message="Verification queue is empty"
          detail="KYC and document verification requests will appear here when submitted."
          icon={FileCheck}
          iconColor="oklch(0.54 0.15 155)"
          delay={0.44}
          actions={
            <Link to="/kyc" className="text-xs text-blue-600 hover:text-blue-800 cursor-pointer flex items-center gap-1">
              KYC Queue <ArrowRight className="w-3 h-3" />
            </Link>
          }
        />
      </div>

      {/* Tables */}
      <FilterBar filters={["All", "Today", "This Week", "This Month", "Custom"]} delay={0.5} />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <TablePlaceholder
          title="Recent Leads"
          subtitle="Latest lead submissions"
          columns={["Lead", "Product", "Amount", "Status", "Assigned", "Date"]}
          emptyMessage="No leads available yet"
          emptyDetail="Leads will appear here once created or assigned."
          delay={0.52}
          actions={
            <Link to="/leads" className="text-xs text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer">
              All Leads <ArrowRight className="w-3 h-3" />
            </Link>
          }
        />
        <TablePlaceholder
          title="Recent Documents"
          subtitle="Latest uploads pending review"
          columns={["Document", "Owner", "Category", "Size", "Status"]}
          emptyMessage="No documents uploaded yet"
          emptyDetail="Document submissions will appear here once uploaded by users."
          delay={0.55}
          actions={
            <Link to="/documents" className="text-xs text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer">
              All Docs <ArrowRight className="w-3 h-3" />
            </Link>
          }
        />
      </div>

      {/* Quick Actions */}
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.58 }}
        className="rounded-2xl p-5"
        style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)" }}
      >
        <p className="text-sm font-semibold text-foreground mb-4">Quick Actions</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {[
            { icon: UserPlus,  label: "New Application", iconColor: "oklch(0.42 0.18 245)", href: "/onboarding/customer" },
            { icon: Target,    label: "Add Lead",         iconColor: "oklch(0.38 0.12 245)", href: "/leads" },
            { icon: FileCheck, label: "Review KYC",       iconColor: "oklch(0.54 0.15 155)", href: "/kyc" },
            { icon: FileText,  label: "Documents",        iconColor: "oklch(0.50 0.14 260)", href: "/documents" },
            { icon: Banknote,  label: "Payouts",          iconColor: "oklch(0.65 0.14 65)",  href: "/payouts" },
            { icon: BarChart3, label: "Reports",          iconColor: "oklch(0.70 0.12 175)", href: "/reports" },
            { icon: UserCog,   label: "Create User",      iconColor: "oklch(0.38 0.12 245)", href: "/users" },
            { icon: Shield,    label: "Manage Roles",     iconColor: "oklch(0.48 0.16 290)", href: "/roles" },
            { icon: Handshake, label: "Review Partners",  iconColor: "oklch(0.65 0.14 65)",  href: "/partners" },
            { icon: Activity,  label: "Activity Logs",    iconColor: "oklch(0.55 0.04 240)", href: "/activity" },
          ].map((a) => (
            <Link key={a.label} to={a.href}>
              <QuickAction icon={a.icon} label={a.label} iconColor={a.iconColor} />
            </Link>
          ))}
        </div>
      </motion.div>
    </div>
  );
}
