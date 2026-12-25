/**
 * The visual side of Goals & Targets: an overall progress ring, and one live card per target.
 *
 * Every card shows how far along the target is (animated ring), the actual against the target, how much time is
 * left, and whether the result is ahead of or behind the pace the calendar asks for ("pace" = the share of the
 * period already used). Nothing is computed that the database does not give: the percentages come from
 * list_targets_with_achievement(); only the elapsed-time share is worked out here from the period dates.
 */
import { useEffect, useRef, useState } from "react";
import {
  BadgeCheck, CalendarClock, ClipboardCheck, Gauge, Handshake, IndianRupee, Landmark, LineChart, Package, PhoneCall, Target,
} from "lucide-react";
import { cn } from "@/lib/utils.ts";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import type { TargetCategory, TargetStatusBand, TargetWithAchievement } from "@/data/targets.ts";

export const CATEGORY_META: Record<TargetCategory, { label: string; icon: React.ElementType; hue: number }> = {
  leads: { label: "Leads", icon: PhoneCall, hue: 245 },
  logins: { label: "Logins", icon: ClipboardCheck, hue: 200 },
  sanctions: { label: "Sanctions", icon: BadgeCheck, hue: 165 },
  disbursements: { label: "Disbursements", icon: Landmark, hue: 150 },
  revenue: { label: "Revenue", icon: IndianRupee, hue: 85 },
  active_partners: { label: "Active Partners", icon: Handshake, hue: 300 },
  products: { label: "Product-wise", icon: Package, hue: 40 },
  quality: { label: "Quality", icon: Gauge, hue: 330 },
  tat: { label: "TAT", icon: CalendarClock, hue: 20 },
};

/** The colour that goes with how a target is doing. */
export function bandColor(band: TargetStatusBand | string): string {
  switch (band) {
    case "exceeded": case "achieved": return "oklch(0.62 0.15 155)";
    case "on_track": return "oklch(0.58 0.14 245)";
    case "at_risk": return "oklch(0.68 0.15 75)";
    case "critical": return "oklch(0.58 0.2 25)";
    default: return "oklch(0.65 0.02 250)";
  }
}

/** A number that counts up to its value when it first appears (and follows it when it changes). */
export function useCountUp(value: number, ms = 800): number {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { setShown(value); from.current = value; return; }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(a + (value - a) * eased);
      if (p < 1) raf = requestAnimationFrame(tick); else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return shown;
}

/** A circular progress ring whose arc grows to the value. */
export function ProgressRing({
  percent, color, size = 96, stroke = 9, children,
}: { percent: number; color: string; size?: number; stroke?: number; children?: React.ReactNode }) {
  const [grown, setGrown] = useState(0);
  useEffect(() => { const id = requestAnimationFrame(() => setGrown(Math.max(0, Math.min(100, percent)))); return () => cancelAnimationFrame(id); }, [percent]);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-muted" />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - grown / 100)}
          style={{ transition: "stroke-dashoffset 900ms cubic-bezier(0.22,1,0.36,1)", filter: `drop-shadow(0 0 4px color-mix(in oklch, ${color} 45%, transparent))` }}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">{children}</div>
    </div>
  );
}

const DAY = 86400000;
/** How much of the period has passed (0–100), and the days left. */
export function periodProgress(start: string, end: string, now = Date.now()): { elapsed: number; daysLeft: number; over: boolean; notStarted: boolean } {
  const s = Date.parse(start), e = Date.parse(end) + DAY - 1;
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return { elapsed: 0, daysLeft: 0, over: false, notStarted: false };
  const elapsed = Math.max(0, Math.min(100, ((now - s) / (e - s)) * 100));
  return { elapsed, daysLeft: Math.max(0, Math.ceil((e - now) / DAY)), over: now > e, notStarted: now < s };
}

export function TargetCard({
  item, scope, format, onOpen,
}: {
  item: TargetWithAchievement;
  scope: string;
  format: (value: number | null, unit: string) => string;
  onOpen: () => void;
}) {
  const t = item.target, a = item.achievement;
  const meta = CATEGORY_META[t.category];
  const Icon = meta.icon;
  const pct = a.achieved_percent ?? 0;
  const color = bandColor(a.status_band);
  const shown = useCountUp(pct);
  const per = periodProgress(t.period_start, t.period_end);
  const pace = per.over || per.notStarted ? null : pct - per.elapsed;
  const label = pace === null ? null : pace >= 5 ? "Ahead of pace" : pace <= -15 ? "Behind pace" : "On pace";

  return (
    <button
      type="button" onClick={onOpen} data-testid="target-card"
      className="group relative flex w-full cursor-pointer flex-col gap-4 overflow-hidden rounded-2xl border border-border bg-card p-4 text-left shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
    >
      <span aria-hidden="true" className="pointer-events-none absolute -right-10 -top-10 size-32 rounded-full opacity-[0.12] transition-opacity duration-300 group-hover:opacity-25" style={{ background: color }} />
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl text-white shadow-sm" style={{ background: `linear-gradient(135deg, oklch(0.62 0.14 ${meta.hue}), oklch(0.48 0.14 ${meta.hue}))` }}>
            <Icon className="size-4.5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{meta.label}</p>
            <p className="truncate text-xs text-muted-foreground">{scope}</p>
          </div>
        </div>
        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{t.level}</span>
      </div>

      <div className="flex items-center gap-4">
        <ProgressRing percent={pct} color={color} size={92}>
          <div className="text-center leading-none">
            <span className="text-xl font-bold tabular-nums">{a.achieved_percent === null ? "—" : Math.round(shown)}</span>
            {a.achieved_percent !== null && <span className="text-[10px] font-semibold text-muted-foreground">%</span>}
          </div>
        </ProgressRing>
        <div className="min-w-0 flex-1 space-y-1.5">
          <div>
            <p className="text-[11px] text-muted-foreground">Achieved</p>
            <p className="truncate text-base font-bold tabular-nums">{format(a.actual_value, t.unit)}</p>
          </div>
          <div>
            <p className="text-[11px] text-muted-foreground">Target</p>
            <p className="truncate text-sm font-semibold tabular-nums text-foreground/80">{format(t.target_value, t.unit)}</p>
          </div>
        </div>
      </div>

      {/* time used vs result: the marker is where the result should be by now */}
      <div className="space-y-1.5">
        <div className="relative h-2 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full transition-[width] duration-1000 ease-out motion-reduce:transition-none" style={{ width: `${Math.min(100, Math.max(0, pct))}%`, background: color }} />
          {!per.over && !per.notStarted && <span aria-hidden="true" className="absolute top-0 h-full w-0.5 bg-foreground/60" style={{ left: `${per.elapsed}%` }} title="Where the result should be by now" />}
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1"><LineChart className="size-3" aria-hidden="true" />
            {per.over ? "Period ended" : per.notStarted ? "Not started" : `${per.daysLeft} day${per.daysLeft === 1 ? "" : "s"} left`}
          </span>
          {label && <span className={cn("font-semibold", pace! >= 5 ? "text-success" : pace! <= -15 ? "text-danger" : "text-foreground/70")}>{label}</span>}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <StatusChip status={a.status_band} size="sm" />
        <span className="text-[11px] text-muted-foreground">{t.period_start} → {t.period_end}</span>
      </div>
    </button>
  );
}

/** The hero: overall progress of the targets on screen, with the headline numbers beside it. */
export function TargetsHero({
  rows, children,
}: { rows: TargetWithAchievement[]; children?: React.ReactNode }) {
  const live = rows.filter((r) => r.achievement.achieved_percent !== null && r.target.status !== "cancelled");
  const avg = live.length ? live.reduce((a, r) => a + Math.min(150, r.achievement.achieved_percent ?? 0), 0) / live.length : 0;
  const shown = useCountUp(avg);
  const color = avg >= 100 ? bandColor("achieved") : avg >= 75 ? bandColor("on_track") : avg >= 50 ? bandColor("at_risk") : bandColor("critical");
  const met = rows.filter((r) => (r.achievement.achieved_percent ?? 0) >= 100).length;
  const risk = rows.filter((r) => ["critical", "at_risk"].includes(r.achievement.status_band)).length;
  const active = rows.filter((r) => r.target.status === "active").length;
  const tiles = [
    { k: "Targets", v: rows.length, tone: "oklch(0.58 0.14 245)" },
    { k: "Active", v: active, tone: "oklch(0.6 0.14 200)" },
    { k: "Met or exceeded", v: met, tone: bandColor("achieved") },
    { k: "At risk / critical", v: risk, tone: risk ? bandColor("critical") : "oklch(0.65 0.02 250)" },
  ];
  return (
    <section data-testid="targets-hero" className="relative overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <div aria-hidden="true" className="absolute inset-0 opacity-[0.07]" style={{ background: "radial-gradient(circle at 12% 20%, var(--brand-blue), transparent 55%), radial-gradient(circle at 90% 80%, var(--brand-green), transparent 50%)" }} />
      <div className="relative flex flex-wrap items-center gap-6 p-5 sm:p-6">
        <div className="flex items-center gap-4">
          <ProgressRing percent={avg} color={color} size={120} stroke={11}>
            <div className="text-center leading-none">
              <span className="text-3xl font-bold tabular-nums" data-testid="overall-percent">{Math.round(shown)}</span><span className="text-sm font-semibold text-muted-foreground">%</span>
              <p className="mt-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">overall</p>
            </div>
          </ProgressRing>
          <div className="max-w-[14rem]">
            <p className="flex items-center gap-1.5 text-sm font-semibold"><Target className="size-4 text-primary" aria-hidden="true" /> Overall achievement</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {live.length ? `The average across ${live.length} target${live.length === 1 ? "" : "s"} with results so far.` : "Results appear here as soon as targets have data."}
            </p>
          </div>
        </div>
        <div className="grid min-w-[16rem] flex-1 grid-cols-2 gap-3 sm:grid-cols-4">
          {tiles.map((x) => <Tile key={x.k} label={x.k} value={x.v} tone={x.tone} />)}
        </div>
      </div>
      {children}
    </section>
  );
}

function Tile({ label, value, tone }: { label: string; value: number; tone: string }) {
  const shown = useCountUp(value, 700);
  return (
    <div className="relative overflow-hidden rounded-xl border border-border/70 bg-background/70 px-3.5 py-3 backdrop-blur">
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1" style={{ background: tone }} />
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-2xl font-bold tabular-nums">{Math.round(shown)}</p>
    </div>
  );
}
