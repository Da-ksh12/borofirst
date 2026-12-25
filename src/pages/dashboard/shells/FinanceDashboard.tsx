import { Link } from "react-router-dom";
import {
  TrendingUp, CreditCard, Clock, CheckCircle, Download, Plus,
  FileClock, FileSearch, Wallet, BarChart3, ArrowRight,
} from "lucide-react";
import {
  KpiCard, SectionHeader, ChartPlaceholder, TablePlaceholder,
  QuickAction, OperationalPanel, StatusBadge,
} from "@/components/dashboard/DashboardPrimitives.tsx";
import { exportMetrics } from "@/lib/export.ts";
import { notify } from "@/lib/toast.ts";
import { motion } from "motion/react";
import { AlertCircle } from "lucide-react";
import { useFinanceDashboard } from "@/data/finance.ts";
import { usePayouts } from "@/data/payouts.ts";
import { useCommissions } from "@/data/commissions.ts";
import { formatCurrencyCompact, formatNumber, formatPercent, formatCurrency } from "@/data/client.ts";
import { useRealtime } from "@/realtime/hooks.ts";

import { useCanExport } from "@/permissions/exports.ts";
const QUICK_LINKS = [
  { label: "Verification Queue", href: "/finance/verification", icon: FileClock,  color: "oklch(0.54 0.15 155)" },
  { label: "Eligibility Review", href: "/finance/eligibility",  icon: FileSearch, color: "oklch(0.38 0.12 245)" },
  { label: "Pending Cases",      href: "/finance/pending",       icon: Clock,     color: "oklch(0.65 0.18 30)"  },
  { label: "Payouts",            href: "/payouts",               icon: Wallet,    color: "oklch(0.65 0.14 65)"  },
];

export default function FinanceDashboard() {
  useRealtime("dashboard");
  // BUG-06: `finance_dashboard()` has returned live figures in production since
  // Phase 10 and had no caller until now. The tiles below previously passed no
  // `value` at all, so every one rendered "No data yet" regardless of what the
  // database held.
  const { data: d, isLoading } = useFinanceDashboard();
  const pendingPayouts = usePayouts("pending_approval", 6);
  const commissionLedger = useCommissions(undefined, 6);

  // `value` is deliberately left undefined while loading and on a null figure.
  // KpiCard renders its own empty state for that, which is honest — a null
  // approval_rate means "no decisions in this period", and coercing it to 0%
  // would report a real failure rate the business does not have.
  const KPIS = [
    {
      label: "Pending Commission",
      icon: FileClock,
      color: "oklch(0.54 0.15 155)",
      value: isLoading ? undefined : formatCurrencyCompact(d?.pending_commission),
      sub: d ? `${formatNumber(d.pending_commission_count)} awaiting approval` : undefined,
    },
    {
      label: "Pending Payouts",
      icon: Clock,
      color: "oklch(0.65 0.18 30)",
      value: isLoading ? undefined : formatCurrencyCompact(d?.pending_payout),
      sub: d ? `${formatNumber(d.pending_payout_count)} in queue` : undefined,
    },
    {
      label: "Disbursed (period)",
      icon: TrendingUp,
      color: "oklch(0.38 0.12 245)",
      value: isLoading ? undefined : formatCurrencyCompact(d?.disbursed_amount),
      sub: d ? `${d.period.from} to ${d.period.to}` : undefined,
    },
    {
      label: "Approval Rate",
      icon: CheckCircle,
      color: "oklch(0.60 0.10 220)",
      value:
        isLoading || d?.approval_rate == null
          ? undefined
          : formatPercent(d.approval_rate),
      sub: d?.approval_rate == null ? "No decisions in period" : undefined,
    },
  ];

  // The Export button used to have no handler at all. It exports exactly what
  // is on screen — a tile with no value exports blank, not 0, so "not
  // measured" does not silently become "zero" in a spreadsheet.
  const canExport = useCanExport();
  const handleExport = () => {
    const rows = KPIS.map((k) => ({
      metric: k.label,
      value: k.value ?? "",
      detail: k.sub ?? "",
    }));
    exportMetrics(rows, "finance-dashboard");
    notify.success("Export ready", `${rows.length} metrics downloaded`);
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <SectionHeader
        title="Finance Dashboard"
        subtitle="Verification queue, eligibility review, payouts, and financial oversight."
        actions={
          <>
            {canExport && (<button
              type="button"
              onClick={handleExport}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg px-3 py-1.5 transition-colors cursor-pointer">
              <Download className="w-3.5 h-3.5" /> Export
            </button>)}
            <Link
              to="/finance/verification"
              className="flex items-center gap-1.5 text-xs font-semibold text-white px-3 py-1.5 rounded-lg cursor-pointer"
              style={{ background: "linear-gradient(135deg, var(--brand-blue), var(--brand-navy))" }}
            >
              <FileClock className="w-3.5 h-3.5" /> Verification Queue
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {KPIS.map((k, i) => (
          <KpiCard
            key={k.label}
            label={k.label}
            icon={k.icon}
            value={k.value}
            sub={k.sub}
            iconColor={k.color}
            delay={0.05 * i}
          />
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

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <ChartPlaceholder title="Revenue Trend" subtitle="Monthly financial performance" type="area" height="h-52" delay={0.35} />
        </div>
        <ChartPlaceholder title="Payout Distribution" subtitle="By category" type="donut" height="h-52" delay={0.40} />
      </div>

      <OperationalPanel
        title="Verification Pipeline"
        subtitle="Financial records awaiting review"
        message="No items pending verification"
        detail="Loans and disbursements awaiting finance verification will appear here."
        icon={AlertCircle}
        iconColor="oklch(0.65 0.14 65)"
        delay={0.42}
        actions={
          <Link to="/finance/verification" className="text-xs font-semibold flex items-center gap-1 cursor-pointer" style={{ color: "oklch(0.54 0.15 155)" }}>
            View Queue <ArrowRight className="w-3 h-3" />
          </Link>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {pendingPayouts.data && pendingPayouts.data.length > 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.48 }}
            className="rounded-2xl overflow-hidden bg-card border border-border shadow-sm"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <div>
                <p className="text-sm font-semibold text-foreground">Pending Payouts</p>
                <p className="text-xs text-muted-foreground mt-0.5">Awaiting approval and processing</p>
              </div>
              <Link to="/payouts" className="text-xs text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer">
                All Payouts <ArrowRight className="w-3 h-3" />
              </Link>
            </div>
            <div className="divide-y divide-border">
              {pendingPayouts.data.map((p) => (
                <Link key={p.id} to="/payouts" className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-secondary/50 transition-colors cursor-pointer">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{p.partner_name ?? p.beneficiary_type}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{p.payout_number}{p.net_amount ? ` · ${formatCurrency(p.net_amount)}` : ""}</p>
                  </div>
                  <StatusBadge status={p.status} />
                </Link>
              ))}
            </div>
          </motion.div>
        ) : (
          <TablePlaceholder
            title="Pending Payouts"
            subtitle="Awaiting approval and processing"
            columns={["Recipient", "Amount", "Type", "Scheduled", "Status"]}
            emptyMessage={pendingPayouts.isLoading ? "Loading…" : "No payouts pending"}
            emptyDetail={pendingPayouts.isLoading ? undefined : "Payout requests will appear here once submitted."}
            delay={0.48}
          />
        )}
        {commissionLedger.data && commissionLedger.data.length > 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.52 }}
            className="rounded-2xl overflow-hidden bg-card border border-border shadow-sm"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <div>
                <p className="text-sm font-semibold text-foreground">Commission Ledger</p>
                <p className="text-xs text-muted-foreground mt-0.5">Earned commission records</p>
              </div>
              <Link to="/commissions" className="text-xs text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer">
                All Commissions <ArrowRight className="w-3 h-3" />
              </Link>
            </div>
            <div className="divide-y divide-border">
              {commissionLedger.data.map((c) => (
                <Link key={c.id} to="/commissions" className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-secondary/50 transition-colors cursor-pointer">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{c.partner_name ?? c.application_number ?? "—"}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{c.period ?? "—"}{c.net_amount ? ` · ${formatCurrency(c.net_amount)}` : ""}</p>
                  </div>
                  <StatusBadge status={c.status} />
                </Link>
              ))}
            </div>
          </motion.div>
        ) : (
          <TablePlaceholder
            title="Commission Ledger"
            subtitle="Earned commission records"
            columns={["Earner", "Amount", "Rate", "Period", "Status"]}
            emptyMessage={commissionLedger.isLoading ? "Loading…" : "No commission records yet"}
            emptyDetail={commissionLedger.isLoading ? undefined : "Commission entries will appear once leads are closed."}
            delay={0.52}
          />
        )}
      </div>

      <div className="rounded-2xl p-5" style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)" }}>
        <p className="text-sm font-semibold text-foreground mb-4">Quick Actions</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            { icon: FileClock,  label: "Verify Queue",  iconColor: "oklch(0.54 0.15 155)" },
            { icon: CheckCircle,label: "Approve Batch", iconColor: "oklch(0.38 0.12 245)" },
            { icon: Download,   label: "Export Report", iconColor: "oklch(0.60 0.10 220)" },
            { icon: BarChart3,  label: "Analytics",     iconColor: "oklch(0.70 0.12 175)" },
          ].map((a) => <QuickAction key={a.label} {...a} />)}
        </div>
      </div>
    </div>
  );
}
