import { Link } from "react-router-dom";
import {
  Landmark, CreditCard, FileCheck, Wallet, Download, BadgeCheck,
  ListChecks, DollarSign, ArrowRight, Building2, Clock,
} from "lucide-react";
import {
  KpiCard, SectionHeader, ChartPlaceholder, TablePlaceholder,
  QuickAction, OperationalPanel, StatusBadge,
} from "@/components/dashboard/DashboardPrimitives.tsx";
import { exportMetrics } from "@/lib/export.ts";
import { notify } from "@/lib/toast.ts";
import { motion } from "motion/react";
import { useBankingDashboard, useBankingQueue, useDisbursements } from "@/data/queues.ts";
import { formatNumber, formatCurrencyCompact, formatCurrency } from "@/data/client.ts";
import { useRealtime } from "@/realtime/hooks.ts";

import { useCanExport } from "@/permissions/exports.ts";
// BUG-06: every tile below maps to a field `banking_dashboard()` has been
// returning in production since Phase 08, with no caller until now.

const QUICK_LINKS = [
  { label: "Eligible Leads",  href: "/bank/eligible",      icon: ListChecks,  color: "oklch(0.42 0.18 245)" },
  { label: "Approvals",       href: "/bank/approvals",     icon: BadgeCheck,  color: "oklch(0.54 0.15 155)" },
  { label: "Disbursement",    href: "/bank/disbursement",  icon: DollarSign,  color: "oklch(0.65 0.14 65)"  },
  { label: "Bank Queue",      href: "/bank-process",       icon: Building2,   color: "oklch(0.38 0.12 245)" },
];

export default function BankDashboard() {
  useRealtime("dashboard");
  const { data: d, isLoading } = useBankingDashboard();
  const eligibleQueue = useBankingQueue("department", 6);
  const approvalQueue = useBankingQueue("department", 50);
  const pendingApprovals = (approvalQueue.data ?? [])
    .filter((r) => r.bank_status === "approval_committee")
    .slice(0, 6);
  const disbursements = useDisbursements(6);

  const KPIs = [
    { label: "Pending Submission", icon: ListChecks, color: "oklch(0.42 0.18 245)",
      value: isLoading ? undefined : formatNumber(d?.pending_submission) },
    { label: "Submitted",          icon: Clock,      color: "oklch(0.65 0.18 30)",
      value: isLoading ? undefined : formatNumber(d?.submitted) },
    { label: "Sanctioned",         icon: FileCheck,  color: "oklch(0.60 0.10 220)",
      value: isLoading ? undefined : formatNumber(d?.sanctioned) },
    { label: "Disbursed (MTD)",    icon: DollarSign, color: "oklch(0.54 0.15 155)",
      value: isLoading ? undefined : formatCurrencyCompact(d?.disbursed_amount),
      sub: d ? `${formatNumber(d.disbursed_count)} files` : undefined },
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
    exportMetrics(rows, "bank-dashboard");
    notify.success("Export ready", `${rows.length} metrics downloaded`);
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <SectionHeader
        title="Bank Operations"
        subtitle="Banking processes, eligible leads, approvals, and disbursement."
        actions={canExport && (<button
              type="button"
              onClick={handleExport}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg px-3 py-1.5 transition-colors cursor-pointer">
            <Download className="w-3.5 h-3.5" /> Export
          </button>)}
      />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {KPIs.map((k, i) => (
          <KpiCard key={k.label} label={k.label} icon={k.icon} value={k.value}
                   sub={k.sub} iconColor={k.color} delay={0.05 * i} />
        ))}
      </div>

      {/* Operational Quick Links */}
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
            style={{
              background: "oklch(1 0 0)",
              border: `1.5px solid ${link.color}20`,
            }}
          >
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center"
              style={{ background: `${link.color}15` }}
            >
              <link.icon className="w-5 h-5 transition-transform group-hover:scale-110" style={{ color: link.color }} />
            </div>
            <span className="text-xs font-semibold text-foreground text-center leading-tight">{link.label}</span>
            <ArrowRight className="w-3 h-3 text-muted-foreground group-hover:text-foreground transition-colors" />
          </Link>
        ))}
      </motion.div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <ChartPlaceholder title="Disbursement Trend" subtitle="Monthly disbursement volume" type="bar" height="h-52" delay={0.35} />
        </div>
        <ChartPlaceholder title="Approval Rate" subtitle="Approved vs Rejected" type="donut" height="h-52" delay={0.40} />
      </div>

      {eligibleQueue.data && eligibleQueue.data.length > 0 ? (
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.42 }}
          className="bg-card rounded-2xl border border-border shadow-sm p-5"
        >
          <div className="flex items-center justify-between mb-4">
            <div>
              <p className="text-sm font-bold text-foreground">Eligible Leads — Ready for Processing</p>
              <p className="text-xs text-muted-foreground mt-0.5">Finance-verified leads awaiting bank decision</p>
            </div>
            <Link to="/bank/eligible" className="text-xs font-semibold flex items-center gap-1 cursor-pointer" style={{ color: "oklch(0.42 0.18 245)" }}>
              View Queue <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="space-y-1.5">
            {eligibleQueue.data.map((r) => (
              <Link key={r.application_id} to="/bank/eligible" className="flex items-center justify-between gap-3 p-3 rounded-xl hover:bg-secondary/70 transition-all cursor-pointer">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground truncate">{r.customer_name}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{r.application_number}{r.lender_name ? ` · ${r.lender_name}` : ""}</p>
                </div>
                {r.status && <StatusBadge status={r.status} />}
              </Link>
            ))}
          </div>
        </motion.div>
      ) : (
        <OperationalPanel
          title="Eligible Leads — Ready for Processing"
          subtitle="Finance-verified leads awaiting bank decision"
          message={eligibleQueue.isLoading ? "Loading…" : "No eligible leads in queue"}
          detail={eligibleQueue.isLoading ? undefined : "Leads that have completed verification will appear here for bank review."}
          icon={ListChecks}
          iconColor="oklch(0.42 0.18 245)"
          delay={0.42}
          actions={
            <Link to="/bank/eligible" className="text-xs font-semibold flex items-center gap-1 cursor-pointer" style={{ color: "oklch(0.42 0.18 245)" }}>
              View Queue <ArrowRight className="w-3 h-3" />
            </Link>
          }
        />
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {pendingApprovals.length > 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.48 }}
            className="rounded-2xl overflow-hidden bg-card border border-border shadow-sm"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <div>
                <p className="text-sm font-semibold text-foreground">Pending Approvals</p>
                <p className="text-xs text-muted-foreground mt-0.5">Applications awaiting bank approval</p>
              </div>
              <Link to="/bank/approvals" className="text-xs text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer">
                View all <ArrowRight className="w-3 h-3" />
              </Link>
            </div>
            <div className="divide-y divide-border">
              {pendingApprovals.map((r) => (
                <Link key={r.application_id} to="/bank/approvals" className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-secondary/50 transition-colors cursor-pointer">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{r.customer_name}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{r.application_number}{r.sanctioned_amount ? ` · ${formatCurrency(r.sanctioned_amount)}` : ""}</p>
                  </div>
                  {r.status && <StatusBadge status={r.status} />}
                </Link>
              ))}
            </div>
          </motion.div>
        ) : (
          <TablePlaceholder
            title="Pending Approvals"
            subtitle="Applications awaiting bank approval"
            columns={["Application", "Customer", "Amount", "Product", "Finance Score", "Status"]}
            emptyMessage={approvalQueue.isLoading ? "Loading…" : "No approvals pending"}
            emptyDetail={approvalQueue.isLoading ? undefined : "Sanctioned applications requiring final approval will appear here."}
            delay={0.48}
          />
        )}
        {disbursements.data && disbursements.data.length > 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.52 }}
            className="rounded-2xl overflow-hidden bg-card border border-border shadow-sm"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <div>
                <p className="text-sm font-semibold text-foreground">Recent Disbursements</p>
                <p className="text-xs text-muted-foreground mt-0.5">Loans disbursed in this period</p>
              </div>
              <Link to="/bank/disbursement" className="text-xs text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer">
                View all <ArrowRight className="w-3 h-3" />
              </Link>
            </div>
            <div className="divide-y divide-border">
              {disbursements.data.map((d2) => (
                <Link key={d2.id} to="/bank/disbursement" className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-secondary/50 transition-colors cursor-pointer">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{d2.customer_name}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{d2.application_number} · {formatCurrency(d2.amount)}</p>
                  </div>
                  <span className="text-xs text-muted-foreground">{new Date(d2.disbursed_on).toLocaleDateString("en-IN")}</span>
                </Link>
              ))}
            </div>
          </motion.div>
        ) : (
          <TablePlaceholder
            title="Recent Disbursements"
            subtitle="Loans disbursed in this period"
            columns={["Loan ID", "Customer", "Amount", "Account", "Method", "Date"]}
            emptyMessage={disbursements.isLoading ? "Loading…" : "No disbursements yet"}
            emptyDetail={disbursements.isLoading ? undefined : "Disbursed loans will be tracked here."}
            delay={0.52}
          />
        )}
      </div>

      <div className="rounded-2xl p-5" style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)" }}>
        <p className="text-sm font-semibold text-foreground mb-4">Quick Actions</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            { icon: ListChecks, label: "Eligible Leads", iconColor: "oklch(0.42 0.18 245)" },
            { icon: BadgeCheck, label: "Approvals",      iconColor: "oklch(0.54 0.15 155)" },
            { icon: DollarSign, label: "Disbursement",   iconColor: "oklch(0.65 0.14 65)"  },
            { icon: Download,   label: "Export Report",  iconColor: "oklch(0.70 0.12 175)" },
          ].map((a) => <QuickAction key={a.label} {...a} />)}
        </div>
      </div>
    </div>
  );
}
