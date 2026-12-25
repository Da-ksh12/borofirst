/**
 * Analytics — platform-wide trends.
 *
 * Rebuilt from a fully static shell (every metric a literal em-dash, no
 * query at all) into a real composite dashboard. No single RPC covers
 * "analytics" — this composes already-real, already-tested sources
 * (`useLeadStats`, `useUserStats`, `useFinanceDashboard`, `useRevenueReport`,
 * `useCreditDashboard`, `useBankingDashboard`) rather than inventing a new
 * one. See docs/RUNTIME_APPLICATION_AUDIT.md RC-4.
 */
import { useMemo } from "react";
import { BarChart3, Download } from "lucide-react";
import {
  PieChart, Pie, Cell as PieCell, ResponsiveContainer, Tooltip,
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
} from "recharts";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { useLeadStats } from "@/data/leads.ts";
import { useUserStats } from "@/data/users.ts";
import { useFinanceDashboard, useRevenueReport } from "@/data/finance.ts";
import { useCreditDashboard, useBankingDashboard } from "@/data/queues.ts";
import { formatCurrencyCompact, formatNumber, formatPercent } from "@/data/client.ts";
import { leadStatusConfig, type LeadStatus } from "@/lib/lead-status.ts";
import { exportMetrics } from "@/lib/export.ts";
import { notify } from "@/lib/toast.ts";

import { useCanExport } from "@/permissions/exports.ts";
const PIE_COLORS = [
  "oklch(0.38 0.12 245)", "oklch(0.54 0.15 155)", "oklch(0.65 0.18 30)",
  "oklch(0.65 0.14 65)", "oklch(0.48 0.16 290)", "oklch(0.60 0.10 220)",
  "oklch(0.42 0.18 245 / 70%)", "oklch(0.70 0.12 175)",
];

function ChartCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl p-5" style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)", boxShadow: "0 2px 10px oklch(0.38 0.12 245 / 4%)" }}>
      <p className="text-sm font-semibold text-foreground">{title}</p>
      {subtitle && <p className="text-xs text-muted-foreground mt-0.5 mb-3">{subtitle}</p>}
      {children}
    </div>
  );
}

export default function AnalyticsPage() {
  const leadStats = useLeadStats();
  const userStats = useUserStats();
  const finance = useFinanceDashboard();
  const revenue = useRevenueReport("product");
  const credit = useCreditDashboard();
  const banking = useBankingDashboard();

  const leadPie = useMemo(() => {
    if (!leadStats.data) return [];
    return Object.entries(leadStats.data)
      .filter(([key]) => key !== "total")
      .filter(([, count]) => count > 0)
      .map(([status, count]) => ({
        name: leadStatusConfig(status as LeadStatus).label,
        value: count,
      }));
  }, [leadStats.data]);

  const conversionRate = useMemo(() => {
    if (!leadStats.data || !leadStats.data.total) return null;
    const disbursed = leadStats.data.disbursed ?? 0;
    return (disbursed / leadStats.data.total) * 100;
  }, [leadStats.data]);

  const revenueBars = (revenue.data ?? [])
    .filter((r) => r.dimension_value)
    .slice(0, 8)
    .map((r) => ({ name: r.dimension_value, revenue: r.revenue ?? 0 }));

  const loading = leadStats.isLoading || userStats.isLoading || finance.isLoading;

  // Exports exactly what's on screen — a tile with no value exports blank,
  // not 0, so "not measured" does not silently become "zero" in a spreadsheet.
  const canExport = useCanExport();
  const handleExport = () => {
    const rows = [
      { metric: "Total Leads", value: formatNumber(leadStats.data?.total) },
      { metric: "Lead → Disbursed", value: conversionRate === null ? "" : formatPercent(conversionRate) },
      { metric: "Active Users", value: formatNumber(userStats.data?.active) },
      { metric: "Disbursed This Month", value: formatCurrencyCompact(finance.data?.disbursed_amount ?? 0) },
      { metric: "Credit — Pending", value: formatNumber(credit.data?.pending), detail: "Credit Department" },
      { metric: "Credit — Approved", value: formatNumber(credit.data?.approved), detail: "Credit Department" },
      { metric: "Credit — Overdue", value: formatNumber(credit.data?.overdue), detail: "Credit Department" },
      { metric: "Credit — Approval Rate", value: credit.data?.approval_rate == null ? "" : formatPercent(credit.data.approval_rate), detail: "Credit Department" },
      { metric: "Banking — Pending Login", value: formatNumber(banking.data?.pending_submission), detail: "Banking Department" },
      { metric: "Banking — Sanctioned", value: formatNumber(banking.data?.sanctioned), detail: "Banking Department" },
      { metric: "Banking — Overdue", value: formatNumber(banking.data?.overdue_at_lender), detail: "Banking Department" },
      { metric: "Banking — Disbursed", value: formatNumber(banking.data?.disbursed_count), detail: "Banking Department" },
      { metric: "Finance — Pending Commission", value: formatCurrencyCompact(finance.data?.pending_commission ?? 0), detail: "Finance" },
      { metric: "Finance — Pending Payouts", value: formatCurrencyCompact(finance.data?.pending_payout ?? 0), detail: "Finance" },
      { metric: "Finance — Today's Revenue", value: formatCurrencyCompact(finance.data?.today_revenue ?? 0), detail: "Finance" },
      { metric: "Finance — Recovery", value: formatCurrencyCompact(finance.data?.recovery ?? 0), detail: "Finance" },
      ...leadPie.map((p) => ({ metric: p.name, value: String(p.value), detail: "Lead Status Distribution" })),
      ...revenueBars.map((r) => ({ metric: String(r.name), value: formatCurrencyCompact(r.revenue), detail: "Revenue by Product" })),
    ];
    exportMetrics(rows, "analytics");
    notify.success("Export ready", `${rows.length} metrics downloaded`);
  };

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Analytics"
        subtitle="Platform-wide analytics, trends, and performance insights."
        icon={BarChart3}
        iconColor="oklch(0.38 0.12 245)"
        actions={canExport && (<button
            type="button"
            onClick={handleExport}
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg px-3 py-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export
          </button>)}
      />

      {loading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Total Leads" value={formatNumber(leadStats.data?.total)} tone="info" />
          <StatCard label="Lead → Disbursed" value={conversionRate === null ? "—" : formatPercent(conversionRate)} tone="success" />
          <StatCard label="Active Users" value={formatNumber(userStats.data?.active)} tone="progress" />
          <StatCard label="Disbursed This Month" value={formatCurrencyCompact(finance.data?.disbursed_amount ?? 0)} tone="success" />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title="Lead Status Distribution" subtitle="Current pipeline, all leads">
          {leadPie.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-sm text-muted-foreground">No leads yet</div>
          ) : (
            <ResponsiveContainer width="100%" height={208}>
              <PieChart>
                <Pie data={leadPie} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={50} outerRadius={80} paddingAngle={2}>
                  {leadPie.map((_, i) => <PieCell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        <ChartCard title="Revenue by Product" subtitle="Last 30 days">
          {revenueBars.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-sm text-muted-foreground">No revenue recorded yet</div>
          ) : (
            <ResponsiveContainer width="100%" height={208}>
              <BarChart data={revenueBars}>
                <CartesianGrid strokeDasharray="3 3" stroke="oklch(0.93 0.01 230)" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => formatCurrencyCompact(v)} />
                <Tooltip formatter={(v: number) => formatCurrencyCompact(v)} />
                <Bar dataKey="revenue" fill="oklch(0.38 0.12 245)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <ChartCard title="Credit Department" subtitle="Last 30 days">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div><p className="text-2xl font-bold">{formatNumber(credit.data?.pending)}</p><p className="text-xs text-muted-foreground">Pending</p></div>
            <div><p className="text-2xl font-bold text-success">{formatNumber(credit.data?.approved)}</p><p className="text-xs text-muted-foreground">Approved</p></div>
            <div><p className="text-2xl font-bold text-danger">{formatNumber(credit.data?.overdue)}</p><p className="text-xs text-muted-foreground">Overdue</p></div>
            <div><p className="text-2xl font-bold">{credit.data?.approval_rate === null || credit.data?.approval_rate === undefined ? "—" : formatPercent(credit.data.approval_rate)}</p><p className="text-xs text-muted-foreground">Approval Rate</p></div>
          </div>
        </ChartCard>
        <ChartCard title="Banking Department" subtitle="Live snapshot">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div><p className="text-2xl font-bold">{formatNumber(banking.data?.pending_submission)}</p><p className="text-xs text-muted-foreground">Pending Login</p></div>
            <div><p className="text-2xl font-bold text-success">{formatNumber(banking.data?.sanctioned)}</p><p className="text-xs text-muted-foreground">Sanctioned</p></div>
            <div><p className="text-2xl font-bold text-danger">{formatNumber(banking.data?.overdue_at_lender)}</p><p className="text-xs text-muted-foreground">Overdue</p></div>
            <div><p className="text-2xl font-bold">{formatNumber(banking.data?.disbursed_count)}</p><p className="text-xs text-muted-foreground">Disbursed</p></div>
          </div>
        </ChartCard>
        <ChartCard title="Finance" subtitle="Live snapshot">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div><p className="text-2xl font-bold">{formatCurrencyCompact(finance.data?.pending_commission ?? 0)}</p><p className="text-xs text-muted-foreground">Pending Commission</p></div>
            <div><p className="text-2xl font-bold">{formatCurrencyCompact(finance.data?.pending_payout ?? 0)}</p><p className="text-xs text-muted-foreground">Pending Payouts</p></div>
            <div><p className="text-2xl font-bold">{formatCurrencyCompact(finance.data?.today_revenue ?? 0)}</p><p className="text-xs text-muted-foreground">Today's Revenue</p></div>
            <div><p className="text-2xl font-bold">{formatCurrencyCompact(finance.data?.recovery ?? 0)}</p><p className="text-xs text-muted-foreground">Recovery</p></div>
          </div>
        </ChartCard>
      </div>
    </div>
  );
}
