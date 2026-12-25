/**
 * Dashboard kit — the building blocks every role dashboard is made from.
 *
 *   Panel          a titled card (leaf corners) that enters with the stagger
 *   KpiTile        one headline number: count-up, change vs before, optional sparkline
 *   AttentionRow   "what needs me now" — chips that link to the work
 *   BarList        horizontal bars that grow in
 *   MonthBars      vertical bars for a short time series
 *   SegmentStrip   a row of stage counts (partner onboarding, recruitment…)
 *   Feed           recent-activity list
 *
 * Colour comes only from theme tokens, so everything here is correct in light
 * and dark with no per-mode code. A value of `undefined` means "still loading"
 * (shimmer), `null` means "not measurable" (—): a missing number is never
 * shown as a zero.
 */
import { Link } from "react-router-dom";
import { motion } from "motion/react";
import { ArrowUpRight, Inbox, TrendingDown, TrendingUp, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils.ts";
import { useMotion } from "@/lib/motion.ts";
import { CountUp, Lift, Reveal } from "@/components/motion/primitives.tsx";

const EASE = [0.16, 1, 0.3, 1] as const;

// ── Panel ────────────────────────────────────────────────────────────────────

export function Panel({
  title, sub, action, children, className, index = 0, bodyClassName,
}: {
  title: string;
  sub?: string;
  action?: { label: string; to: string };
  children: React.ReactNode;
  className?: string;
  index?: number;
  bodyClassName?: string;
}) {
  return (
    <Reveal index={index} className={cn("h-full", className)}>
      <section className="elevation-1 flex h-full flex-col rounded-leaf border border-border bg-card p-5">
        <header className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold leading-tight text-foreground">{title}</h2>
            {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
          </div>
          {action && (
            <Link to={action.to} className="group inline-flex flex-shrink-0 items-center gap-1 rounded-md text-xs font-medium text-primary hover:underline">
              {action.label}
              <ArrowUpRight className="size-3 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </Link>
          )}
        </header>
        <div className={cn("min-h-0 flex-1", bodyClassName)}>{children}</div>
      </section>
    </Reveal>
  );
}

export function Empty({ icon: Icon = Inbox, title, hint }: { icon?: LucideIcon; title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-8 text-center">
      <div className="mb-1 flex size-11 items-center justify-center rounded-leaf-sm bg-muted text-muted-foreground">
        <Icon className="size-5" aria-hidden="true" />
      </div>
      <p className="text-sm font-semibold text-foreground">{title}</p>
      {hint && <p className="max-w-[26ch] text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

// ── KPI tile ─────────────────────────────────────────────────────────────────

function Spark({ series }: { series: number[] }) {
  const m = useMotion();
  const max = Math.max(...series, 1);
  const pts = series.map((v, i) => `${(i / (series.length - 1)) * 100},${30 - (v / max) * 26 - 2}`);
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="h-8 w-24 overflow-visible" aria-hidden="true">
      <motion.polyline
        points={pts.join(" ")}
        fill="none"
        stroke="var(--chart-2)"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        initial={m.off ? false : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1.1 * m.scale, ease: EASE, delay: 0.25 * m.scale }}
      />
    </svg>
  );
}

export function KpiTile({
  label, value, format, unit, sub, change, icon: Icon, to, index = 0, series, goodWhenDown,
}: {
  label: string;
  value: number | null | undefined;
  format?: (n: number) => string;
  unit?: string;
  /** Plain-language context under the number, e.g. "₹ 4.2 L in 12 payouts". */
  sub?: string;
  /** Percent change vs the previous period. null/undefined → not shown. */
  change?: number | null;
  icon?: LucideIcon;
  to?: string;
  index?: number;
  series?: number[];
  /** A fall is good news (e.g. pending items). */
  goodWhenDown?: boolean;
}) {
  const up = (change ?? 0) >= 0;
  const good = goodWhenDown ? !up : up;
  const body = (
    <div className="elevation-1 relative flex h-full flex-col rounded-leaf border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-medium text-muted-foreground">{label}</span>
        {Icon && (
          <span className="flex size-8 items-center justify-center rounded-leaf-sm bg-accent text-primary" aria-hidden="true">
            <Icon className="size-4" />
          </span>
        )}
      </div>
      <div className="mt-2 flex items-end justify-between gap-2">
        <div className="min-w-0">
          <span className="text-[1.75rem] font-bold leading-none tracking-tight text-foreground">
            <CountUp value={value} format={format} />
            {unit && <span className="ml-1 text-sm font-semibold text-muted-foreground">{unit}</span>}
          </span>
        </div>
        {series && series.length > 1 && series.some((v) => v > 0) && <Spark series={series} />}
      </div>
      <div className="mt-2 min-h-[1.1rem] text-xs">
        {typeof change === "number" ? (
          <span className={cn("inline-flex items-center gap-1 font-semibold", good ? "text-success" : "text-danger")}>
            {up ? <TrendingUp className="size-3.5" aria-hidden="true" /> : <TrendingDown className="size-3.5" aria-hidden="true" />}
            <span className="num">{up ? "+" : "−"}{Math.abs(change).toFixed(1)}%</span>
            <span className="font-normal text-muted-foreground">{sub ?? "vs previous"}</span>
          </span>
        ) : (
          sub && <span className="text-muted-foreground">{sub}</span>
        )}
      </div>
    </div>
  );
  const inner = to ? (
    <Link to={to} className="block h-full rounded-leaf outline-none focus-visible:ring-2 focus-visible:ring-ring">{body}</Link>
  ) : body;
  return (
    <Reveal index={index} className="h-full">
      <Lift className="h-full">{inner}</Lift>
    </Reveal>
  );
}

// ── Attention ────────────────────────────────────────────────────────────────

export function AttentionRow({
  items, loading,
}: {
  items: Array<{ label: string; count: number | undefined; to: string }>;
  loading?: boolean;
}) {
  const live = items.filter((i) => (i.count ?? 0) > 0);
  if (!loading && live.length === 0) {
    return (
      <span className="inline-flex items-center gap-2 rounded-full border border-success-border bg-success-bg px-3 py-1.5 text-sm font-medium text-success-fg">
        <span className="size-2 rounded-full bg-success" aria-hidden="true" /> All clear — nothing is waiting on you
      </span>
    );
  }
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Needs your attention">
      {(loading ? [] : live).map((i, n) => (
        <li key={i.label}>
          <Reveal index={n + 2}>
            <Link
              to={i.to}
              className="group inline-flex items-center gap-2.5 rounded-full border border-border bg-card py-1.5 pl-1.5 pr-3.5 text-[13px] font-medium text-foreground transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
            >
              <span className="num flex min-w-6 items-center justify-center rounded-full bg-primary px-1.5 py-0.5 text-xs font-bold text-primary-foreground">{i.count}</span>
              {i.label}
              <ArrowUpRight className="size-3.5 text-muted-foreground transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
            </Link>
          </Reveal>
        </li>
      ))}
    </ul>
  );
}

// ── Bars ─────────────────────────────────────────────────────────────────────

export function BarList({
  rows,
}: {
  rows: Array<{ label: string; value: number; color: string; to?: string }>;
}) {
  const m = useMotion();
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3">
      {rows.map((r, i) => {
        const row = (
          <div className="grid grid-cols-[8.5rem_1fr_3rem] items-center gap-3 text-[13px]">
            <span className="truncate text-muted-foreground transition-colors group-hover:text-foreground">{r.label}</span>
            <span className="h-2.5 overflow-hidden rounded-full bg-muted">
              <motion.span
                className="block h-full origin-left rounded-full"
                style={{ background: r.color, width: `${(r.value / max) * 100}%` }}
                initial={m.off ? false : { scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 0.9 * m.scale, ease: EASE, delay: (0.15 + i * 0.07) * m.scale }}
              />
            </span>
            <span className="num text-right font-semibold text-foreground">{r.value.toLocaleString("en-IN")}</span>
          </div>
        );
        return (
          <li key={r.label}>
            {r.to ? <Link to={r.to} className="group block rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">{row}</Link> : <div className="group">{row}</div>}
          </li>
        );
      })}
    </ul>
  );
}

export function MonthBars({ points, format }: { points: Array<{ key: string; label: string; amount: number }>; format: (n: number) => string }) {
  const m = useMotion();
  const max = Math.max(1, ...points.map((p) => p.amount));
  const last = points.length - 1;
  return (
    <div>
      <ul className="flex h-40 items-end gap-2.5" aria-label="Disbursed per month">
        {points.map((p, i) => (
          <li key={p.key} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5" title={`${p.label}: ${format(p.amount)}`}>
            <span className="num text-[11px] font-semibold text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100">{format(p.amount)}</span>
            <motion.span
              className="w-full origin-bottom rounded-t-lg"
              style={{
                height: `${Math.max(3, (p.amount / max) * 100)}%`,
                background: i === last ? "var(--chart-2)" : "color-mix(in oklch, var(--chart-1) 55%, transparent)",
              }}
              initial={m.off ? false : { scaleY: 0 }}
              animate={{ scaleY: 1 }}
              whileHover={{ filter: "brightness(1.1)" }}
              transition={{ duration: 0.8 * m.scale, ease: EASE, delay: (0.1 + i * 0.07) * m.scale }}
            />
          </li>
        ))}
      </ul>
      <ul className="mt-2 flex gap-2.5">
        {points.map((p, i) => (
          <li key={p.key} className={cn("flex-1 text-center text-[11px]", i === last ? "font-semibold text-foreground" : "text-muted-foreground")}>{p.label}</li>
        ))}
      </ul>
    </div>
  );
}

// ── Segment strip ────────────────────────────────────────────────────────────

export function SegmentStrip({
  segments,
}: {
  segments: Array<{ label: string; value: number; to?: string; hot?: boolean }>;
}) {
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      {segments.map((s, i) => {
        const tile = (
          <div className={cn("rounded-leaf-sm border px-3 py-2.5 transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-md", s.hot && s.value > 0 ? "border-primary/30 bg-accent" : "border-border bg-muted/50")}>
            <div className="text-xl font-bold leading-none text-foreground"><CountUp value={s.value} duration={0.8 + i * 0.05} /></div>
            <div className="mt-1.5 text-[11.5px] leading-tight text-muted-foreground">{s.label}</div>
          </div>
        );
        return <li key={s.label}>{s.to ? <Link to={s.to} className="block rounded-leaf-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">{tile}</Link> : tile}</li>;
      })}
    </ul>
  );
}

// ── Feed ─────────────────────────────────────────────────────────────────────

export function Feed({ items }: { items: Array<{ id: string | number; title: string; meta: string; to?: string }> }) {
  return (
    <ol className="relative space-y-3.5 border-l border-border pl-5">
      {items.map((it) => {
        const content = (
          <>
            <span className="absolute -left-[1.4rem] mt-1.5 size-2.5 rounded-full border-2 border-card bg-primary" aria-hidden="true" />
            <p className="text-[13px] font-medium leading-snug text-foreground">{it.title}</p>
            <p className="mt-0.5 text-[11.5px] text-muted-foreground">{it.meta}</p>
          </>
        );
        return (
          <li key={it.id} className="relative">
            {it.to ? <Link to={it.to} className="block rounded-md outline-none hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring">{content}</Link> : content}
          </li>
        );
      })}
    </ol>
  );
}

// ── helpers ──────────────────────────────────────────────────────────────────

export function timeAgo(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}
