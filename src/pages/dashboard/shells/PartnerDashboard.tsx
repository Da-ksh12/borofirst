import { Link } from "react-router-dom";
import { useCommissionStats } from "@/data/commissions.ts";
import { usePayoutStats } from "@/data/payouts.ts";
import { useLeadStats, useLeads } from "@/data/leads.ts";
import {
  Handshake, Target, Banknote, PiggyBank, Download, Plus, BarChart3,
  Receipt, HeartHandshake, ArrowRight, TrendingUp, CheckCircle,
} from "lucide-react";
import {
  KpiCard, SectionHeader, ChartPlaceholder, TablePlaceholder,
  QuickAction, OperationalPanel, StatusBadge,
} from "@/components/dashboard/DashboardPrimitives.tsx";
import { motion } from "motion/react";
import { exportMetrics } from "@/lib/export.ts";
import { notify } from "@/lib/toast.ts";
import { Clock } from "lucide-react";
import { useRealtime } from "@/realtime/hooks.ts";

import { useCanExport } from "@/permissions/exports.ts";
function fmt(amount: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(amount);
}

const QUICK_LINKS = [
  { label: "Submit Lead",     href: "/onboarding/customer",  icon: Plus,           color: "oklch(0.38 0.12 245)" },
  { label: "My Leads",        href: "/partner-hub",          icon: HeartHandshake, color: "oklch(0.65 0.14 65)"  },
  { label: "Commissions",     href: "/partner/commissions",  icon: Banknote,       color: "oklch(0.54 0.15 155)" },
  { label: "Payouts",         href: "/partner/payouts",      icon: Receipt,        color: "oklch(0.60 0.10 220)" },
];

export default function PartnerDashboard() {
  useRealtime("leads");
  // RLS scopes each of these to the partner's own rows, so there is no
  // separate "my stats" query — see the note in data/commissions.ts.
  const { data: commStats } = useCommissionStats();
  const { data: payStats } = usePayoutStats();
  const { data: leadStats } = useLeadStats();
  const myLeads = useLeads({ limit: 5 });

  // The Export button had no handler. It exports the partner's own figures —
  // RLS already scopes every query above, so there is nothing to filter here.
  const canExport = useCanExport();
  const handleExport = () => {
    const rows = [
      { metric: "Leads submitted", value: String(leadStats?.total ?? 0) },
      { metric: "Commission pending", value: String(commStats?.pendingAmount ?? 0) },
      { metric: "Commission net", value: String(commStats?.netAmount ?? 0) },
      { metric: "Commissions paid (count)", value: String(commStats?.paid ?? 0) },
      { metric: "Payouts pending", value: String(payStats?.pendingAmount ?? 0) },
      { metric: "Payouts paid", value: String(payStats?.paidAmount ?? 0) },
    ];
    exportMetrics(rows, "partner-summary");
    notify.success("Export ready", `${rows.length} metrics downloaded`);
  };

  const kpis = [
    {
      label: "My Leads",
      icon: Target,
      iconColor: "oklch(0.38 0.12 245)",
      value: leadStats?.total != null ? String(leadStats.total) : undefined,
    },
    {
      label: "Commission Earned",
      icon: Banknote,
      iconColor: "oklch(0.65 0.14 65)",
      value: commStats?.netAmount != null ? fmt(commStats.netAmount) : undefined,
    },
    {
      label: "Pending Payout",
      icon: PiggyBank,
      iconColor: "oklch(0.54 0.15 155)",
      value: payStats?.pendingAmount != null ? fmt(payStats.pendingAmount) : undefined,
    },
    {
      label: "Paid Out",
      icon: CheckCircle,
      iconColor: "oklch(0.70 0.12 175)",
      value: payStats?.paidAmount != null ? fmt(payStats.paidAmount) : undefined,
    },
  ];

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1200px] mx-auto">
      <SectionHeader
        title="Partner Hub"
        subtitle="Submitted leads, commissions, and payout status."
        actions={
          <>
            {canExport && (<button
              type="button"
              onClick={handleExport}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg px-3 py-1.5 transition-colors cursor-pointer">
              <Download className="w-3.5 h-3.5" /> Export
            </button>)}
            <Link
              to="/onboarding/customer"
              className="flex items-center gap-1.5 text-xs font-semibold text-white px-3 py-1.5 rounded-lg cursor-pointer"
              style={{ background: "linear-gradient(135deg, var(--brand-blue), var(--brand-navy))" }}
            >
              <Plus className="w-3.5 h-3.5" /> Submit Lead
            </Link>
          </>
        }
      />

      {/* KPIs with real data */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {kpis.map((k, i) => (
          <KpiCard key={k.label} {...k} delay={0.05 * i} />
        ))}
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

      {/* Commission summary strip */}
      {commStats && commStats.total > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: 0.28 }}
          className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-2xl"
          style={{ background: "linear-gradient(135deg, oklch(0.38 0.12 245 / 5%), oklch(0.54 0.15 155 / 5%))", border: "1px solid oklch(0.89 0.015 230)" }}
        >
          {[
            // `This Month` is gone rather than faked: the stats hook returns
            // lifetime figures and there is no month-to-date aggregate to read.
            // Showing a lifetime number under a "This Month" label would be
            // wrong in a way nobody would notice.
            { label: "Total Earned", value: fmt(commStats?.netAmount ?? 0),     color: "oklch(0.38 0.12 245)" },
            { label: "Pending",      value: fmt(commStats?.pendingAmount ?? 0), color: "oklch(0.58 0.16 50)"  },
            { label: "Approved",     value: String(commStats?.approved ?? 0),   color: "oklch(0.65 0.14 65)"  },
            { label: "Paid",         value: String(commStats?.paid ?? 0),       color: "oklch(0.54 0.15 155)" },
          ].map((item) => (
            <div key={item.label} className="text-center">
              <p className="text-xs text-muted-foreground mb-0.5">{item.label}</p>
              <p className="text-sm font-bold" style={{ color: item.color }}>{item.value}</p>
            </div>
          ))}
        </motion.div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartPlaceholder title="Commission Trend" subtitle="Monthly earnings over time" type="area" height="h-52" delay={0.3} />
        <ChartPlaceholder title="Lead Outcomes" subtitle="Won vs Lost breakdown" type="donut" height="h-52" delay={0.35} />
      </div>

      {myLeads.data && myLeads.data.length > 0 ? (
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.38 }}
          className="bg-card rounded-2xl border border-border shadow-sm p-5"
        >
          <div className="flex items-center justify-between mb-4">
            <div>
              <p className="text-sm font-bold text-foreground">Lead Status Updates</p>
              <p className="text-xs text-muted-foreground mt-0.5">Progress of your submitted leads</p>
            </div>
            <Link to="/partner-hub" className="text-xs font-semibold flex items-center gap-1 cursor-pointer" style={{ color: "oklch(0.65 0.14 65)" }}>
              View My Leads <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="space-y-1.5">
            {myLeads.data.map((l) => (
              <Link
                key={l.id}
                to="/partner-hub"
                className="flex items-center justify-between gap-3 p-3 rounded-xl hover:bg-secondary/70 transition-all cursor-pointer group"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground truncate">{l.first_name} {l.last_name ?? ""}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{l.lead_number}</p>
                </div>
                {l.status && <StatusBadge status={l.status} />}
              </Link>
            ))}
          </div>
        </motion.div>
      ) : (
        <OperationalPanel
          title="Lead Status Updates"
          subtitle="Progress of your submitted leads"
          message={myLeads.isLoading ? "Loading…" : "No leads submitted yet"}
          detail={myLeads.isLoading ? undefined : "Once you submit leads, their processing status will appear here in real time."}
          icon={Clock}
          iconColor="oklch(0.38 0.12 245)"
          delay={0.38}
          actions={
            <Link to="/partner-hub" className="text-xs font-semibold flex items-center gap-1 cursor-pointer" style={{ color: "oklch(0.65 0.14 65)" }}>
              View My Leads <ArrowRight className="w-3 h-3" />
            </Link>
          }
        />
      )}
    </div>
  );
}
