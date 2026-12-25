/**
 * Super Admin dashboard.
 *
 * Every number on this page has a defined source (see docs/ui-redesign/NUMBERS.md):
 *
 *   Total leads            leads (non-deleted); change = last 4 weeks vs the 4 before
 *   Disbursed this month   finance_dashboard().disbursed_amount, month to date
 *   Commissions due        finance_dashboard().pending_commission
 *   Pending payouts        finance_dashboard().pending_payout
 *   Active users/partners  users.status / partners.status
 *   Awaiting bank login    banking_dashboard().pending_submission
 *   Open lender queries    banking_dashboard().open_queries
 *   Partner onboarding     onboarding_dashboard()      (0078)
 *   Recruitment            hr_dashboard()              (0079)
 *   Monthly disbursements  disbursements.amount by disbursed_on, 6 calendar months
 *
 * Tiles that never had a defensible definition (Transactions, KYC Approved,
 * System Uptime, Alerts Today) were removed rather than faked. A value still
 * loading shows a shimmer, a value that cannot be computed shows "—" — neither
 * is ever drawn as a zero.
 */
import { Link } from "react-router-dom";
import {
  Banknote, Briefcase, Building2, ClipboardCheck, Download, FileCheck, Handshake,
  History, Landmark, MessagesSquare, Target, UserPlus, Users, Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { useAuthContext } from "@/hooks/use-iam.ts";
import { useLeadStats, useLeads } from "@/data/leads.ts";
import { useUserStats } from "@/data/users.ts";
import { useFinanceDashboard } from "@/data/finance.ts";
import { useBankingDashboard } from "@/data/queues.ts";
import { usePartnerStats } from "@/data/partners.ts";
import { useAttentionSummary } from "@/data/attention.ts";
import { useActivityLog } from "@/data/activity-log.ts";
import { useKycQueue } from "@/data/kyc.ts";
import { useOnboardingDashboard } from "@/data/onboarding.ts";
import { useHrDashboard } from "@/data/hr-recruitment.ts";
import { useCreatedTrend, useMonthlyDisbursements } from "@/data/trends.ts";
import { formatCurrencyCompact, formatNumber } from "@/data/client.ts";
import { useRealtime, useRealtimeTables } from "@/realtime/hooks.ts";
import { exportMetrics } from "@/lib/export.ts";
import { notify } from "@/lib/toast.ts";
import { Reveal } from "@/components/motion/primitives.tsx";
import { useCanExport } from "@/permissions/exports.ts";
import {
  AttentionRow, BarList, Empty, Feed, KpiTile, MonthBars, Panel, SegmentStrip, timeAgo,
} from "@/components/dashboard/kit.tsx";

const LEAD_GROUPS = [
  { label: "New & assigned", statuses: ["new", "assigned"], color: "var(--chart-3)" },
  { label: "In contact", statuses: ["contacted", "follow_up", "interested"], color: "var(--chart-1)" },
  { label: "Documents & credit", statuses: ["documents_pending", "documents_received", "credit_review"], color: "var(--chart-4)" },
  { label: "Login & sanction", statuses: ["login_ready", "logged_in", "sanctioned"], color: "var(--chart-5)" },
  { label: "Disbursed", statuses: ["disbursed"], color: "var(--chart-2)" },
  { label: "Closed", statuses: ["closed"], color: "var(--muted-foreground)" },
  { label: "Lost / rejected", statuses: ["lost", "rejected"], color: "var(--destructive)" },
];

/** undefined = loading, null = unavailable, number = the value. */
function pick<T>(q: { isLoading: boolean; isError: boolean; data?: T }, f: (d: T) => number | null | undefined): number | null | undefined {
  if (q.isError) return null;
  if (q.isLoading || q.data === undefined) return undefined;
  const v = f(q.data);
  return v === undefined ? null : v;
}

const humanize = (code: string) => {
  const t = code.replace(/[._]/g, " ").trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default function SuperAdminDashboard() {
  useRealtime("dashboard");
  useRealtime("onboarding");
  useRealtime("hrRecruitment");
  useRealtimeTables(["roles", "role_permissions"]);

  const ctx = useAuthContext();
  const leadStats = useLeadStats();
  const trend = useCreatedTrend("leads");
  const userStats = useUserStats();
  const finance = useFinanceDashboard();
  const banking = useBankingDashboard();
  const partnerStats = usePartnerStats();
  const attention = useAttentionSummary();
  const onboarding = useOnboardingDashboard();
  const hr = useHrDashboard();
  const monthly = useMonthlyDisbursements();
  const recentLeads = useLeads({ limit: 5 });
  const activity = useActivityLog({ limit: 6 });
  const kyc = useKycQueue(undefined, 50);

  const first = ctx?.user.full_name.split(" ")[0] ?? "there";
  const today = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });

  const groups = LEAD_GROUPS.map((g) => ({
    label: g.label,
    color: g.color,
    value: g.statuses.reduce((n, s) => n + (leadStats.data?.[s] ?? 0), 0),
  })).filter((g) => g.value > 0);

  const kyc_pending = (kyc.data ?? []).filter((r) => r.status === "submitted" || r.status === "under_review").slice(0, 5);

  const attentionItems = [
    { label: "partner applications to move on", count: onboarding.data ? onboarding.data.pending_reviews + onboarding.data.clarification : undefined, to: "/team/partner-onboarding" },
    { label: "manpower requests in approval", count: hr.data?.requests_open, to: "/hr/recruitment" },
    { label: "unassigned leads", count: attention.data?.unassignedLeads, to: "/leads" },
    { label: "overdue tasks", count: attention.data?.overdueTasks, to: "/tasks" },
  ];
  const attentionLoading = attention.isLoading;

  const canExport = useCanExport();
  const handleExport = () => {
    const rows = [
      ["Total leads", leadStats.data?.total],
      ["Disbursed this month (₹)", finance.data?.disbursed_amount],
      ["Commissions due (₹)", finance.data?.pending_commission],
      ["Pending payouts (₹)", finance.data?.pending_payout],
      ["Active users", userStats.data?.active],
      ["Active partners", partnerStats.data?.active],
      ["Awaiting bank login", banking.data?.pending_submission],
      ["Open lender queries", banking.data?.open_queries],
    ].map(([metric, value]) => ({ metric: String(metric), value: value === undefined ? "" : String(value), detail: "" }));
    exportMetrics(rows, "system-overview");
    notify.success("Export ready", `${rows.length} metrics downloaded`);
  };

  return (
    <div className="paper-grain min-h-full">
      <div className="mx-auto max-w-[1500px] space-y-6 p-4 sm:p-6 lg:p-8">
        {/* Hero */}
        <Reveal index={0}>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-muted-foreground">{today}</p>
              <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-foreground sm:text-[1.9rem]">
                {greeting()}, {first}
              </h1>
            </div>
            <div className="flex items-center gap-2">
              {canExport && (<Button variant="outline" size="sm" onClick={handleExport} className="gap-1.5">
                <Download className="size-3.5" aria-hidden="true" /> Export
              </Button>)}
              <Button asChild size="sm" className="gap-1.5">
                <Link to="/leads"><Target className="size-3.5" aria-hidden="true" /> View leads</Link>
              </Button>
            </div>
          </div>
        </Reveal>

        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Needs you now</p>
          <AttentionRow items={attentionItems} loading={attentionLoading} />
        </div>

        {/* Headline numbers */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiTile index={1} label="Total leads" icon={Target} to="/leads"
            value={pick(leadStats, (d) => d.total)} change={trend.data?.changePct}
            sub={trend.data?.changePct == null ? (trend.data ? "not enough history to compare" : undefined) : "vs the previous 4 weeks"}
            series={trend.data?.weekly} />
          <KpiTile index={2} label="Disbursed this month" icon={Landmark} to="/bank/disbursement"
            value={pick(finance, (d) => d.disbursed_amount)} format={formatCurrencyCompact} sub="month to date" />
          <KpiTile index={3} label="Commissions due" icon={Banknote} to="/commissions"
            value={pick(finance, (d) => d.pending_commission)} format={formatCurrencyCompact}
            sub={finance.data ? `${formatNumber(finance.data.pending_commission_count)} awaiting approval` : undefined} />
          <KpiTile index={4} label="Pending payouts" icon={Wallet} to="/payouts"
            value={pick(finance, (d) => d.pending_payout)} format={formatCurrencyCompact}
            sub={finance.data ? `${formatNumber(finance.data.pending_payout_count)} in the queue` : undefined} />
        </div>

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <KpiTile index={5} label="Active users" icon={Users} to="/users" value={pick(userStats, (d) => d.active)}
            sub={userStats.data ? `${formatNumber(userStats.data.total)} accounts in total` : undefined} />
          <KpiTile index={6} label="Active partners" icon={Handshake} to="/partners" value={pick(partnerStats, (d) => d.active)}
            sub={partnerStats.data ? `${formatNumber(partnerStats.data.pending)} still onboarding` : undefined} />
          <KpiTile index={7} label="Awaiting bank login" icon={Building2} to="/bank-process" value={pick(banking, (d) => d.pending_submission)} />
          <KpiTile index={8} label="Open lender queries" icon={MessagesSquare} to="/bank-process" goodWhenDown value={pick(banking, (d) => d.open_queries)} />
        </div>

        {/* Pipeline + money */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
          <Panel index={9} className="lg:col-span-3" title="Where leads are now" sub="Every open lead, by stage" action={{ label: "All leads", to: "/leads" }}>
            {leadStats.isLoading ? (
              <div className="space-y-3" aria-hidden="true">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="bf-skeleton-inline h-3 rounded-full" />)}</div>
            ) : groups.length ? (
              <BarList rows={groups.map((g) => ({ ...g, value: g.value, to: "/leads" }))} />
            ) : (
              <Empty icon={Target} title="No leads yet" hint="They appear here as soon as the first lead is created." />
            )}
          </Panel>
          <Panel index={10} className="lg:col-span-2" title="Disbursed per month" sub="Last 6 months, all lenders">
            {monthly.isLoading ? (
              <div className="bf-skeleton-inline h-40 rounded-lg" aria-hidden="true" />
            ) : monthly.data && monthly.data.some((p) => p.amount > 0) ? (
              <MonthBars points={monthly.data} format={formatCurrencyCompact} />
            ) : (
              <Empty icon={Landmark} title="No disbursements yet" hint="Each disbursement recorded by the banking team is added here." />
            )}
          </Panel>
        </div>

        {/* Partners + hiring */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
          {!onboarding.isError && (
            <Panel index={11} className="lg:col-span-3" title="Partner onboarding" sub="Where every application is right now" action={{ label: "Open queue", to: "/team/partner-onboarding" }}>
              {onboarding.data ? (
                <SegmentStrip
                  segments={[
                    { label: "Drafts", value: onboarding.data.draft },
                    { label: "In verification", value: onboarding.data.in_verification, to: "/team/partner-onboarding" },
                    { label: "Review & approval", value: onboarding.data.pending_reviews, to: "/team/partner-onboarding", hot: true },
                    { label: "Agreement & joining", value: onboarding.data.pending_agreements, to: "/team/partner-onboarding" },
                    { label: "Need clarification", value: onboarding.data.clarification, to: "/team/partner-onboarding", hot: true },
                    { label: "Active partners", value: onboarding.data.active },
                  ]}
                />
              ) : (
                <div className="bf-skeleton-inline h-16 rounded-lg" aria-hidden="true" />
              )}
            </Panel>
          )}
          {!hr.isError && (
            <Panel index={12} className={onboarding.isError ? "lg:col-span-5" : "lg:col-span-2"} title="Recruitment" sub="Branch hiring pipeline" action={{ label: "Open", to: "/hr/recruitment" }}>
              {hr.data ? (
                <SegmentStrip
                  segments={[
                    { label: "Requests in approval", value: hr.data.requests_open, to: "/hr/recruitment", hot: true },
                    { label: "Open vacancies", value: hr.data.vacancies_open, to: "/hr/recruitment" },
                    { label: "Candidates in pipeline", value: hr.data.in_pipeline, to: "/hr/recruitment" },
                    { label: "Hired", value: hr.data.active },
                  ]}
                />
              ) : (
                <div className="bf-skeleton-inline h-16 rounded-lg" aria-hidden="true" />
              )}
            </Panel>
          )}
        </div>

        {/* Activity */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Panel index={13} title="Recent activity" sub="Across the whole system" action={{ label: "Audit log", to: "/activity" }}>
            {activity.isLoading ? (
              <div className="space-y-4" aria-hidden="true">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="bf-skeleton-inline h-9 rounded-md" />)}</div>
            ) : (activity.data ?? []).length ? (
              <Feed items={(activity.data ?? []).map((e) => ({ id: e.id, title: humanize(e.event_code), meta: `${e.actor_name ?? e.actor_role ?? "System"} · ${timeAgo(e.occurred_at)}` }))} />
            ) : (
              <Empty icon={History} title="No activity yet" />
            )}
          </Panel>
          <Panel index={14} title="Latest leads" sub="Most recent submissions" action={{ label: "View all", to: "/leads" }}>
            {recentLeads.isLoading ? (
              <div className="space-y-4" aria-hidden="true">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="bf-skeleton-inline h-9 rounded-md" />)}</div>
            ) : (recentLeads.data ?? []).length ? (
              <Feed items={(recentLeads.data ?? []).slice(0, 5).map((l) => ({ id: l.id, title: `${l.first_name} ${l.last_name ?? ""}`.trim(), meta: `${l.lead_number} · ${(l.status ?? "new").replace(/_/g, " ")} · ${timeAgo(l.created_at)}`, to: `/leads?lead=${l.id}` }))} />
            ) : (
              <Empty icon={Target} title="No leads yet" />
            )}
          </Panel>
          <Panel index={15} title="Waiting for KYC review" sub="Submitted, not yet decided" action={{ label: "KYC queue", to: "/kyc" }}>
            {kyc.isLoading ? (
              <div className="space-y-4" aria-hidden="true">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="bf-skeleton-inline h-9 rounded-md" />)}</div>
            ) : kyc_pending.length ? (
              <Feed items={kyc_pending.map((r) => ({ id: r.id, title: r.customer_name, meta: `${r.customer_code} · ${r.status.replace(/_/g, " ")}`, to: "/kyc" }))} />
            ) : (
              <Empty icon={FileCheck} title="Nothing waiting" hint="KYC submissions that need a decision show up here." />
            )}
          </Panel>
        </div>

        {/* Shortcuts */}
        <Reveal index={16}>
          <div className="flex flex-wrap gap-2">
            {[
              { to: "/users", icon: UserPlus, label: "Add a user" },
              { to: "/team/partner-onboarding", icon: ClipboardCheck, label: "Review partners" },
              { to: "/hr/recruitment", icon: Briefcase, label: "Recruitment" },
              { to: "/activity", icon: History, label: "Audit log" },
            ].map((a) => (
              <Link key={a.to} to={a.to} className="group inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-[13px] font-medium text-foreground transition-[transform,box-shadow,background-color] duration-200 hover:-translate-y-0.5 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground hover:shadow-md">
                <a.icon className="size-4 text-primary transition-colors group-hover:text-sidebar-primary" aria-hidden="true" />
                {a.label}
              </Link>
            ))}
          </div>
        </Reveal>
      </div>
    </div>
  );
}
