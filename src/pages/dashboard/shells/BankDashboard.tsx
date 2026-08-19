import { Link } from "react-router-dom";
import {
  Landmark, CreditCard, FileCheck, Wallet, Download, BadgeCheck,
  ListChecks, DollarSign, ArrowRight, Building2, Clock,
} from "lucide-react";
import {
  KpiCard, SectionHeader, ChartPlaceholder, TablePlaceholder,
  QuickAction, OperationalPanel,
} from "@/components/dashboard/DashboardPrimitives.tsx";
import { exportMetrics } from "@/lib/export.ts";
import { notify } from "@/lib/toast.ts";
import { motion } from "motion/react";
import { useBankingDashboard } from "@/data/queues.ts";
import { formatNumber, formatCurrencyCompact } from "@/data/client.ts";
import { useRealtime } from "@/realtime/hooks.ts";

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
        actions={
          <button
              type="button"
              onClick={handleExport}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg px-3 py-1.5 transition-colors cursor-pointer">
            <Download className="w-3.5 h-3.5" /> Export
          </button>
        }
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

      <OperationalPanel
        title="Eligible Leads — Ready for Processing"
        subtitle="Finance-verified leads awaiting bank decision"
        message="No eligible leads in queue"
        detail="Leads that have completed verification will appear here for bank review."
        icon={ListChecks}
        iconColor="oklch(0.42 0.18 245)"
        delay={0.42}
        actions={
          <Link to="/bank/eligible" className="text-xs font-semibold flex items-center gap-1 cursor-pointer" style={{ color: "oklch(0.42 0.18 245)" }}>
            View Queue <ArrowRight className="w-3 h-3" />
          </Link>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <TablePlaceholder
          title="Pending Approvals"
          subtitle="Applications awaiting bank approval"
          columns={["Application", "Customer", "Amount", "Product", "Finance Score", "Status"]}
          emptyMessage="No approvals pending"
          emptyDetail="Sanctioned applications requiring final approval will appear here."
          delay={0.48}
        />
        <TablePlaceholder
          title="Recent Disbursements"
          subtitle="Loans disbursed in this period"
          columns={["Loan ID", "Customer", "Amount", "Account", "Method", "Date"]}
          emptyMessage="No disbursements yet"
          emptyDetail="Disbursed loans will be tracked here."
          delay={0.52}
        />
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
