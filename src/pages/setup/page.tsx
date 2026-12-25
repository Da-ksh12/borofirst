/**
 * Setup & Readiness — a live checklist of what is configured and what is still
 * missing before the business can run on the software. Every line reads the
 * database, so it updates as the Admin fills things in.
 */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ClipboardCheck, CheckCircle2, AlertTriangle, OctagonX, UserRoundCog, RefreshCw, ArrowRight, Rocket } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { useSetupChecks, type CheckStatus, type SetupCheck } from "@/data/setup-readiness.ts";

const META: Record<CheckStatus, { label: string; icon: typeof CheckCircle2; cls: string }> = {
  ok: { label: "Done", icon: CheckCircle2, cls: "text-success" },
  attention: { label: "Needs attention", icon: AlertTriangle, cls: "text-warning" },
  blocked: { label: "Blocking", icon: OctagonX, cls: "text-danger" },
  client: { label: "Input needed from Borofirst", icon: UserRoundCog, cls: "text-info" },
};

const ORDER: CheckStatus[] = ["blocked", "attention", "client", "ok"];

export default function SetupReadinessPage() {
  const q = useSetupChecks();
  const [scope, setScope] = useState("all");
  const checks = q.data;

  const tally = useMemo(() => {
    const t: Record<CheckStatus, number> = { ok: 0, attention: 0, blocked: 0, client: 0 };
    for (const c of checks ?? []) t[c.status]++;
    return t;
  }, [checks]);
  const software = (checks ?? []).filter((c) => c.status !== "client");
  const pct = software.length ? Math.round((tally.ok / software.length) * 100) : 0;

  const visible = useMemo(() => (checks ?? []).filter((c) => scope === "all" || c.status === scope), [checks, scope]);
  const groups = useMemo(() => {
    const m = new Map<string, SetupCheck[]>();
    for (const c of visible) m.set(c.group, [...(m.get(c.group) ?? []), c]);
    return [...m.entries()].map(([g, items]) => [g, items.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status))] as const);
  }, [visible]);

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Setup & Readiness"
        subtitle="What is configured and what is still missing before Borofirst can run on the software — read live from the database."
        icon={ClipboardCheck}
        iconColor="oklch(0.52 0.13 155)"
        actions={<Button size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer" onClick={() => void q.refetch()} disabled={q.isFetching}><RefreshCw className={`size-3.5 ${q.isFetching ? "animate-spin" : ""}`} /> Re-check</Button>}
      />

      {q.isLoading ? <Skeleton className="h-32 w-full" /> : q.error ? (
        <EmptyState variant="error" title="Could not run the checks" description={(q.error as Error).message} action={{ label: "Try again", onClick: () => void q.refetch() }} />
      ) : (
        <>
          <section className="rounded-2xl border border-border bg-card p-5 shadow-sm" aria-label="Overall readiness">
            <div className="flex flex-wrap items-center gap-5">
              <div className="relative size-20 shrink-0" role="img" aria-label={`${pct}% ready`}>
                <svg viewBox="0 0 36 36" className="size-20 -rotate-90"><circle cx="18" cy="18" r="15.5" fill="none" strokeWidth="3.5" className="stroke-muted" /><circle cx="18" cy="18" r="15.5" fill="none" strokeWidth="3.5" strokeLinecap="round" className="stroke-primary transition-all" strokeDasharray={`${(pct / 100) * 97.4} 97.4`} /></svg>
                <span className="absolute inset-0 flex items-center justify-center text-lg font-bold tabular-nums">{pct}%</span>
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="flex items-center gap-2 text-base font-semibold"><Rocket className="size-4 text-primary" />{tally.blocked === 0 && tally.attention === 0 ? "The system is configured" : tally.blocked > 0 ? `${tally.blocked} blocking item${tally.blocked === 1 ? "" : "s"} to fix first` : `${tally.attention} item${tally.attention === 1 ? "" : "s"} need attention`}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {tally.ok} of {software.length} software checks are done. <strong className="text-foreground">Blocking</strong> items stop a real workflow from working at all;
                  {" "}<strong className="text-foreground">needs attention</strong> items work but are incomplete. {tally.client} item{tally.client === 1 ? "" : "s"} can only be supplied by Borofirst.
                </p>
              </div>
            </div>
          </section>

          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <StatCard label="Blocking" value={tally.blocked} tone={tally.blocked ? "danger" : "success"} icon={OctagonX} />
            <StatCard label="Needs attention" value={tally.attention} tone={tally.attention ? "warning" : "success"} icon={AlertTriangle} />
            <StatCard label="Input from Borofirst" value={tally.client} tone="info" icon={UserRoundCog} />
            <StatCard label="Done" value={tally.ok} tone="success" icon={CheckCircle2} />
          </div>

          <ScopeTabs
            scopes={[{ id: "all", label: "All", count: checks?.length }, { id: "blocked", label: "Blocking", count: tally.blocked }, { id: "attention", label: "Needs attention", count: tally.attention }, { id: "client", label: "Input needed", count: tally.client }, { id: "ok", label: "Done", count: tally.ok }]}
            value={scope} onChange={setScope}
          />

          {groups.length === 0 ? <EmptyState variant="all-clear" size="sm" title="Nothing here" description="No checks match this filter." /> : (
            <div className="space-y-5">
              {groups.map(([g, items]) => (
                <section key={g} aria-label={g} className="overflow-hidden rounded-xl border border-border bg-card">
                  <h3 className="border-b border-border bg-muted/40 px-4 py-2.5 text-sm font-semibold">{g}</h3>
                  <ul className="divide-y divide-border">
                    {items.map((c) => {
                      const m = META[c.status];
                      return (
                        <li key={c.id} className="flex items-start gap-3 px-4 py-3">
                          <m.icon className={`mt-0.5 size-5 shrink-0 ${m.cls}`} aria-label={m.label} />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium">{c.title}</p>
                            <p className="mt-0.5 text-sm text-muted-foreground">{c.detail}</p>
                          </div>
                          {c.to && c.status !== "ok" && (
                            <Link to={c.to} className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-muted">{c.action ?? "Open"} <ArrowRight className="size-3" /></Link>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
