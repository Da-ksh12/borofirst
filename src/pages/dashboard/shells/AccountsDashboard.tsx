import { useState } from "react";
import { useCommissions, useCommissionStats, useUpdateCommissionStatus } from "@/data/commissions.ts";
import { usePayouts, usePayoutStats, useUpdatePayoutStatus } from "@/data/payouts.ts";
import { useAccountsDashboard } from "@/data/finance.ts";
import { Authenticated } from "@/providers/auth-gates.tsx";
import { useRealtime } from "@/realtime/hooks.ts";
import { Link } from "react-router-dom";
import {
  BookOpen, Wallet, ArrowLeftRight, CheckCircle, Download, Plus,
  RefreshCw, Clock, AlertTriangle, XCircle, IndianRupee,
  TrendingUp, PlayCircle, Check, X, ArrowRight, Banknote,
} from "lucide-react";
import {
  KpiCard, SectionHeader, ChartPlaceholder, QuickAction,
} from "@/components/dashboard/DashboardPrimitives.tsx";
import { motion } from "motion/react";
import { format } from "date-fns";
import { toast } from "sonner";
import { toAppError } from "@/lib/errors.ts";
import { exportMetrics } from "@/lib/export.ts";
import { notify } from "@/lib/toast.ts";

import { useCanExport } from "@/permissions/exports.ts";
// ── Helpers ───────────────────────────────────────────────────────────────────

function fmt(amount: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(amount);
}

// ── Payout queue section ──────────────────────────────────────────────────────

// This widget styles with inline oklch values (`style={{}}`), not Tailwind
// classes, so it keeps its own color map rather than the shared
// `payoutStatusConfig()` in lib/payout-status.ts (which returns class-name
// strings for the pages that use `className`) — the two must still agree on
// the real enum values, which is the part that was actually wrong here: this
// map used to be keyed by `pending`/`paid`, not the real
// `pending_approval`/`completed`, so "Process" never appeared for a
// genuinely pending_approval payout — the equality check could never match.
// See RC-3, docs/RUNTIME_APPLICATION_AUDIT.md.
const PAYOUT_STATUS_STYLE = {
  draft:             { label: "Draft",            bg: "oklch(0.94 0.01 230)", color: "oklch(0.55 0.04 230)", icon: Clock          },
  pending_approval:  { label: "Pending",           bg: "oklch(0.96 0.02 50)",  color: "oklch(0.58 0.16 50)",  icon: Clock          },
  approved:          { label: "Approved",          bg: "oklch(0.96 0.02 265)", color: "oklch(0.45 0.14 265)", icon: CheckCircle    },
  processing:        { label: "Processing",        bg: "oklch(0.96 0.02 245)", color: "oklch(0.38 0.12 245)", icon: AlertTriangle  },
  on_hold:           { label: "On Hold",           bg: "oklch(0.96 0.03 65)",  color: "oklch(0.58 0.14 65)",  icon: AlertTriangle  },
  completed:         { label: "Paid",              bg: "oklch(0.96 0.04 155)", color: "oklch(0.54 0.15 155)", icon: CheckCircle    },
  failed:            { label: "Failed",            bg: "oklch(0.96 0.03 20)",  color: "oklch(0.55 0.18 25)",  icon: XCircle        },
  cancelled:         { label: "Cancelled",         bg: "oklch(0.94 0.01 230)", color: "oklch(0.55 0.04 230)", icon: XCircle        },
} as const;

type PayStatus = keyof typeof PAYOUT_STATUS_STYLE;

function PayoutQueueRow({ payout }: { payout: { _id: string; reference?: string; recipientName: string; recipientRole: string; amount: number; netAmount?: number; fee?: number; status: string; processedAt?: string; scheduledAt?: string } }) {
  const updateStatus = useUpdatePayoutStatus();
  const [loading, setLoading] = useState<string | null>(null);
  const sc = PAYOUT_STATUS_STYLE[payout.status as PayStatus] ?? PAYOUT_STATUS_STYLE.pending_approval;

  const doUpdate = async (status: "pending_approval" | "processing" | "completed" | "failed" | "cancelled") => {
    setLoading(status);
    try {
      await updateStatus.mutateAsync({ id: payout._id, status });
      toast.success(`Payout ${status === "completed" ? "marked as paid" : `set to ${status}`}`);
    } catch (err) {
      toast.error("Action failed", { description: toAppError(err).message });
    } finally {
      setLoading(null);
    }
  };

  return (
    <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl hover:bg-muted/20 transition-colors" style={{ borderBottom: "1px solid oklch(0.96 0.005 230)" }}>
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: "oklch(0.54 0.15 155 / 10%)" }}>
          <Wallet className="w-4 h-4" style={{ color: "oklch(0.54 0.15 155)" }} />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold text-foreground truncate">{payout.recipientName}</p>
            <span className="text-[10px] capitalize px-1.5 py-0.5 rounded-md flex-shrink-0" style={{ background: "oklch(0.96 0.005 230)", color: "oklch(0.45 0.04 230)" }}>{payout.recipientRole.replace("_", " ")}</span>
          </div>
          <p className="text-xs text-muted-foreground">{payout.reference ?? "—"}</p>
        </div>
      </div>
      <div className="flex items-center gap-3 flex-shrink-0">
        <div className="text-right">
          <p className="text-sm font-bold" style={{ color: "oklch(0.54 0.15 155)" }}>{fmt(payout.netAmount ?? payout.amount)}</p>
          <p className="text-[10px] text-muted-foreground">{payout.processedAt ? format(new Date(payout.processedAt), "dd MMM yy") : "Pending"}</p>
        </div>
        <div className="flex items-center gap-1 px-2 py-0.5 rounded-lg" style={{ background: sc.bg }}>
          <sc.icon className="w-3 h-3" style={{ color: sc.color }} />
          <span className="text-[11px] font-semibold" style={{ color: sc.color }}>{sc.label}</span>
        </div>
        {payout.status === "pending_approval" && (
          <button onClick={() => doUpdate("processing")} disabled={loading !== null}
            className="text-[11px] font-semibold px-2 py-1 rounded-lg text-white disabled:opacity-50 cursor-pointer hover:-translate-y-0.5 transition-all"
            style={{ background: "linear-gradient(135deg, var(--brand-blue), var(--brand-navy))" }}>
            {loading === "processing" ? "…" : "Process"}
          </button>
        )}
        {payout.status === "processing" && (
          <button onClick={() => doUpdate("completed")} disabled={loading !== null}
            className="text-[11px] font-semibold px-2 py-1 rounded-lg text-white disabled:opacity-50 cursor-pointer hover:-translate-y-0.5 transition-all"
            style={{ background: "linear-gradient(135deg, var(--brand-green), var(--brand-green-deep))" }}>
            {loading === "completed" ? "…" : "Mark Paid"}
          </button>
        )}
      </div>
    </div>
  );
}

// ── Commission queue section ──────────────────────────────────────────────────

function CommissionQueueRow({ commission }: { commission: { _id: string; earnerName: string; leadRef: string; amount: number; status: string; period?: string } }) {
  const updateStatus = useUpdateCommissionStatus();
  const [loading, setLoading] = useState<string | null>(null);

  const doUpdate = async (status: "approved" | "paid" | "cancelled") => {
    setLoading(status);
    try {
      await updateStatus.mutateAsync({ id: commission._id, status });
      toast.success(`Commission ${status}`);
    } catch (err) {
      toast.error("Action failed");
    } finally {
      setLoading(null);
    }
  };

  return (
    <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl hover:bg-muted/20 transition-colors" style={{ borderBottom: "1px solid oklch(0.96 0.005 230)" }}>
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: "oklch(0.54 0.15 155 / 10%)" }}>
          <Banknote className="w-4 h-4" style={{ color: "oklch(0.54 0.15 155)" }} />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground truncate">{commission.earnerName}</p>
          <p className="text-xs text-muted-foreground font-mono">{commission.leadRef} · {commission.period ?? "—"}</p>
        </div>
      </div>
      <div className="flex items-center gap-3 flex-shrink-0">
        <p className="text-sm font-bold" style={{ color: "oklch(0.65 0.14 65)" }}>{fmt(commission.amount)}</p>
        {commission.status === "pending_approval" && (
          <button onClick={() => doUpdate("approved")} disabled={loading !== null}
            className="text-[11px] font-semibold px-2 py-1 rounded-lg text-white disabled:opacity-50 cursor-pointer hover:-translate-y-0.5 transition-all"
            style={{ background: "linear-gradient(135deg, var(--brand-green), var(--brand-green-deep))" }}>
            {loading === "approved" ? "…" : "Approve"}
          </button>
        )}
      </div>
    </div>
  );
}

// ── Dashboard main ────────────────────────────────────────────────────────────

function AccountsDashboardInner() {
  const { data: payoutStats } = usePayoutStats();
  const { data: commStats } = useCommissionStats();

  // The status filter moves into the query; RLS scopes the rows.
  const { data: payoutRows } = usePayouts("pending_approval", 8);
  const pendingPayouts = (payoutRows ?? []).map((p) => ({
    _id: p.id,
    reference: p.payout_number,
    recipientName: p.partner_name ?? p.beneficiary_type,
    recipientRole: p.beneficiary_type,
    amount: p.gross_amount ?? 0,
    netAmount: p.net_amount ?? undefined,
    status: p.status,
  }));

  const { data: commissionRows } = useCommissions("pending_approval", 8);
  const pendingCommissions = (commissionRows ?? []).map((c) => ({
    _id: c.id,
    earnerName: c.partner_name ?? "—",
    leadRef: c.application_number ?? "—",
    amount: c.net_amount ?? 0,
    status: c.status,
    period: c.period ?? undefined,
  }));

  // BUG-06: Ledger Balance was the literal string "—". `accounts_dashboard()`
  // has been returning the real ledger since Phase 10 with no caller.
  const { data: acct } = useAccountsDashboard();

  // The ledger is double-entry and immutable by trigger, so debits and credits
  // must sum to exactly zero. Any other value means the books are broken —
  // that is an alarm for a human, not a number on a tile.
  const booksBalance = acct ? Math.abs(acct.trial_balance_check) < 0.005 : true;

  const kpis = [
    {
      // Adding every account together (money in the bank + GST owed + income earned) means nothing, so this
      // shows the one balance that is a real amount: the money in the company bank account.
      label: "Bank Balance",
      icon: BookOpen,
      iconColor: "oklch(0.38 0.12 245)",
      value: acct ? fmt(acct.ledger_summary.find((a) => a.code === "1000")?.balance ?? 0) : undefined,
      sub: acct
        ? `${fmt(acct.ledger_summary.find((a) => a.code === "1100")?.balance ?? 0)} still due from banks · as of ${acct.as_of}`
        : undefined,
    },
    { label: "Pending Payouts",   icon: Wallet,         iconColor: "oklch(0.54 0.15 155)", value: payoutStats ? fmt(payoutStats.pendingAmount) : undefined },
    { label: "Commissions to Approve", icon: Banknote,  iconColor: "oklch(0.65 0.14 65)",  value: commStats ? fmt(commStats.pendingAmount) : undefined },
    { label: "Paid This Month",   icon: CheckCircle,    iconColor: "oklch(0.70 0.12 175)", value: payoutStats ? fmt(payoutStats.paidThisMonthAmount) : undefined },
  ];

  return (
    <div className="space-y-6">
      {/* Trial balance is the integrity check on the whole ledger. It is shown
          only when it FAILS — a permanently green "books balance" badge trains
          people to stop reading it. */}
      {!booksBalance && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-danger-border bg-danger-bg p-4"
        >
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold text-danger">Ledger does not balance</p>
            <p className="text-xs text-muted-foreground">
              Trial balance is {fmt(acct?.trial_balance_check ?? 0)}, expected ₹0.
              Double-entry integrity has been violated — escalate to Finance
              before processing further payouts.
            </p>
          </div>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {kpis.map((k, i) => <KpiCard key={k.label} {...k} delay={0.05 * i} />)}
      </div>

      {/* Action needed banner */}
      {((payoutStats?.pending ?? 0) + (commStats?.pending ?? 0)) > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.22 }}
          className="flex items-center gap-3 px-4 py-3 rounded-xl"
          style={{ background: "oklch(0.96 0.02 50)", border: "1px solid oklch(0.90 0.04 50)" }}
        >
          <Clock className="w-4 h-4 flex-shrink-0" style={{ color: "oklch(0.58 0.16 50)" }} />
          <p className="text-sm text-foreground">
            <span className="font-bold" style={{ color: "oklch(0.58 0.16 50)" }}>Action required: </span>
            {payoutStats?.pending ?? 0} payout{(payoutStats?.pending ?? 0) !== 1 ? "s" : ""} and {commStats?.pending ?? 0} commission{(commStats?.pending ?? 0) !== 1 ? "s" : ""} are pending your review.
          </p>
        </motion.div>
      )}

      {/* Payout queue + commission queue side by side */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Payout queue */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.28 }}
          className="rounded-2xl overflow-hidden"
          style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)" }}
        >
          <div className="px-5 py-4 border-b flex items-center justify-between" style={{ borderColor: "oklch(0.93 0.01 230)" }}>
            <div>
              <p className="text-sm font-semibold text-foreground">Payout Queue</p>
              <p className="text-xs text-muted-foreground">{payoutStats?.pending ?? 0} pending · {payoutStats?.approved ?? 0} processing</p>
            </div>
            <Link to="/payouts" className="text-xs font-semibold flex items-center gap-1 cursor-pointer" style={{ color: "oklch(0.38 0.12 245)" }}>
              View all <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="p-4 space-y-1">
            {pendingPayouts.length === 0 ? (
              <div className="text-center py-8">
                <CheckCircle className="w-8 h-8 mx-auto mb-2" style={{ color: "oklch(0.54 0.15 155)" }} />
                <p className="text-sm font-medium text-foreground">All clear</p>
                <p className="text-xs text-muted-foreground">No pending payouts</p>
              </div>
            ) : (
              pendingPayouts.slice(0, 6).map((p) => (
                <PayoutQueueRow key={p._id} payout={p as typeof p & { recipientName: string; recipientRole: string }} />
              ))
            )}
          </div>
        </motion.div>

        {/* Commission queue */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.34 }}
          className="rounded-2xl overflow-hidden"
          style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)" }}
        >
          <div className="px-5 py-4 border-b flex items-center justify-between" style={{ borderColor: "oklch(0.93 0.01 230)" }}>
            <div>
              <p className="text-sm font-semibold text-foreground">Commission Approvals</p>
              <p className="text-xs text-muted-foreground">{commStats?.pending ?? 0} pending approval</p>
            </div>
            <Link to="/commissions" className="text-xs font-semibold flex items-center gap-1 cursor-pointer" style={{ color: "oklch(0.38 0.12 245)" }}>
              View all <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="p-4 space-y-1">
            {pendingCommissions.length === 0 ? (
              <div className="text-center py-8">
                <CheckCircle className="w-8 h-8 mx-auto mb-2" style={{ color: "oklch(0.54 0.15 155)" }} />
                <p className="text-sm font-medium text-foreground">All clear</p>
                <p className="text-xs text-muted-foreground">No pending commissions</p>
              </div>
            ) : (
              pendingCommissions.slice(0, 6).map((c) => (
                <CommissionQueueRow key={c._id} commission={c} />
              ))
            )}
          </div>
        </motion.div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartPlaceholder title="Transaction Volume" subtitle="Daily payout flow" type="bar" height="h-52" delay={0.4} />
        <ChartPlaceholder title="Commission Trend" subtitle="Monthly commissions processed" type="area" height="h-52" delay={0.45} />
      </div>

      {/* Summary stats */}
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.5 }}
        className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-2xl"
        style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)" }}
      >
        {[
          { label: "Processing Payouts", value: payoutStats?.approved ?? 0, color: "oklch(0.38 0.12 245)" },
          { label: "Failed Payouts",     value: payoutStats?.failed ?? 0,     color: "oklch(0.55 0.18 25)"  },
          { label: "Commissions Paid",   value: fmt(commStats?.paidNet ?? 0),          color: "oklch(0.54 0.15 155)" },
          { label: "Total Payouts",      value: payoutStats?.total ?? 0,       color: "oklch(0.65 0.14 65)"  },
        ].map((item) => (
          <div key={item.label} className="text-center p-3 rounded-xl" style={{ background: "oklch(0.98 0.003 230)" }}>
            <p className="text-lg font-black" style={{ color: item.color }}>{payoutStats === undefined || commStats === undefined ? "—" : item.value}</p>
            <p className="text-xs text-muted-foreground mt-0.5">{item.label}</p>
          </div>
        ))}
      </motion.div>

      {/* Quick Actions */}
      <div className="rounded-2xl p-5" style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)" }}>
        <p className="text-sm font-semibold text-foreground mb-4">Quick Actions</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            { icon: Wallet,      label: "Manage Payouts",    iconColor: "oklch(0.54 0.15 155)", href: "/payouts" },
            { icon: Banknote,    label: "Commissions",       iconColor: "oklch(0.65 0.14 65)",  href: "/commissions" },
            { icon: ArrowLeftRight, label: "Transactions",  iconColor: "oklch(0.38 0.12 245)", href: "/transactions" },
            { icon: Download,    label: "Export Ledger",     iconColor: "oklch(0.70 0.12 175)", href: "/ledger" },
          ].map((a) => (
            <Link key={a.label} to={a.href}>
              <QuickAction {...a} />
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Main export ───────────────────────────────────────────────────────────────

export default function AccountsDashboard() {
  useRealtime("dashboard");
  // Same query as the inner panel; TanStack dedupes by key, so this costs
  // nothing and keeps the export in the component that owns the button.
  const { data: acct } = useAccountsDashboard();

  const canExport = useCanExport();
  const handleExport = () => {
    const rows = [
      ...(acct?.ledger_summary ?? []).map((a) => ({
        metric: `Ledger — ${a.name}`,
        value: String(a.balance ?? 0),
        detail: a.code,
      })),
      { metric: "Payments pending", value: String(acct?.payment_status.pending ?? 0) },
      { metric: "Payments completed", value: String(acct?.payment_status.completed ?? 0) },
      { metric: "Payments failed", value: String(acct?.payment_status.failed ?? 0) },
      { metric: "Settlements overdue", value: String(acct?.settlement_status.overdue ?? 0) },
      { metric: "Pending adjustments", value: String(acct?.pending_adjustments ?? 0) },
      { metric: "Trial balance check", value: String(acct?.trial_balance_check ?? 0) },
    ];
    exportMetrics(rows, "accounts-dashboard");
    notify.success("Export ready", `${rows.length} rows downloaded`);
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <SectionHeader
        title="Accounts Dashboard"
        subtitle="Payout approvals, commission processing, and financial records."
        actions={
          <>
            {canExport && (<button
              type="button"
              onClick={handleExport}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg px-3 py-1.5 transition-colors cursor-pointer">
              <Download className="w-3.5 h-3.5" /> Export
            </button>)}
            <Link
              to="/payouts"
              className="flex items-center gap-1.5 text-xs font-semibold text-white px-3 py-1.5 rounded-lg cursor-pointer"
              style={{ background: "linear-gradient(135deg, var(--brand-blue), var(--brand-navy))" }}
            >
              <Wallet className="w-3.5 h-3.5" /> Payout Queue
            </Link>
          </>
        }
      />
      <Authenticated>
        <AccountsDashboardInner />
      </Authenticated>
    </div>
  );
}
