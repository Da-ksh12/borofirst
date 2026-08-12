/**
 * Skeletons.
 *
 * Two rules govern everything here:
 *
 *  1. A skeleton must have the SHAPE of what it replaces. A generic grey block
 *     where a table will appear causes a layout jump on arrival, which is worse
 *     than a spinner. Each composite below mirrors a real component's metrics.
 *
 *  2. Nothing appears before ~400ms. Fast responses that flash a skeleton read
 *     as jank; the delay is handled by callers via `<Delayed>`.
 *
 * The shimmer is a travelling highlight rather than an opacity pulse — a pulse
 * reads as "disabled", a sweep reads as "working".
 */
import * as React from "react";
import { cn } from "@/lib/utils.ts";

// ── Primitive ────────────────────────────────────────────────────────────────

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn(
        "rounded-md bg-muted-foreground/10",
        // Shimmer. `motion-safe:` so prefers-reduced-motion gets a flat block.
        "motion-safe:bg-[linear-gradient(90deg,transparent_25%,var(--color-muted-foreground)/8%_50%,transparent_75%)]",
        "motion-safe:bg-[length:200%_100%]",
        "motion-safe:animate-[bf-shimmer_1.6s_ease-in-out_infinite]",
        className,
      )}
      {...props}
    />
  );
}

// ── Delay wrapper ────────────────────────────────────────────────────────────

/**
 * Renders children only after `delay` ms. Wrap loading states in this so a
 * 90ms query never flashes a skeleton.
 */
export function Delayed({
  delay = 400,
  children,
}: {
  delay?: number;
  children: React.ReactNode;
}) {
  const [show, setShow] = React.useState(false);
  React.useEffect(() => {
    const t = window.setTimeout(() => setShow(true), delay);
    return () => window.clearTimeout(t);
  }, [delay]);
  return show ? <>{children}</> : null;
}

/**
 * Wraps any loading region so assistive tech announces it once, rather than
 * reading out dozens of decorative skeleton nodes.
 */
function LoadingRegion({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

// ── Composites ───────────────────────────────────────────────────────────────

/** Mirrors `<StatCard>`: label, value, delta. */
export function StatCardSkeleton() {
  return (
    <div className="rounded-2xl border bg-card p-4 elevation-1">
      <div className="flex items-start justify-between gap-3">
        <Skeleton className="h-3.5 w-24" />
        <Skeleton className="size-9 rounded-xl" />
      </div>
      <Skeleton className="mt-3 h-7 w-20" />
      <Skeleton className="mt-2 h-3 w-28" />
    </div>
  );
}

export function StatGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <LoadingRegion
      label="Loading statistics"
      className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
    >
      {Array.from({ length: count }).map((_, i) => (
        <StatCardSkeleton key={i} />
      ))}
    </LoadingRegion>
  );
}

/**
 * Mirrors `<DataTable>`, including the toolbar and the 48px row height, so the
 * real table drops in without shifting anything.
 */
export function TableSkeleton({
  rows = 8,
  columns = 5,
  showToolbar = true,
}: {
  rows?: number;
  columns?: number;
  showToolbar?: boolean;
}) {
  return (
    <LoadingRegion
      label="Loading table data"
      className="overflow-hidden rounded-2xl border bg-card elevation-1"
    >
      {showToolbar && (
        <div className="flex items-center gap-3 border-b p-3">
          <Skeleton className="h-9 w-full max-w-xs rounded-lg" />
          <div className="flex-1" />
          <Skeleton className="h-9 w-24 rounded-lg" />
          <Skeleton className="h-9 w-9 rounded-lg" />
        </div>
      )}

      {/* Header */}
      <div
        className="grid gap-4 border-b bg-muted/40 px-4 py-3"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0,1fr))` }}
      >
        {Array.from({ length: columns }).map((_, i) => (
          <Skeleton key={i} className="h-3.5 w-20" />
        ))}
      </div>

      {/* Rows — widths vary per cell so it reads as data, not a grid of bars. */}
      {Array.from({ length: rows }).map((_, r) => (
        <div
          key={r}
          className="grid items-center gap-4 border-b px-4 py-3 last:border-0"
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0,1fr))` }}
        >
          {Array.from({ length: columns }).map((_, c) => (
            <Skeleton
              key={c}
              className="h-4"
              style={{ width: `${[85, 60, 72, 45, 66, 78][(r + c) % 6]}%` }}
            />
          ))}
        </div>
      ))}
    </LoadingRegion>
  );
}

/** Mirrors a queue/list row with avatar, two lines and a trailing chip. */
export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <LoadingRegion label="Loading list" className="space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="flex items-center gap-3 rounded-xl border bg-card p-3 elevation-1"
        >
          <Skeleton className="size-9 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4" style={{ width: `${[60, 45, 70, 52][i % 4]}%` }} />
            <Skeleton className="h-3" style={{ width: `${[35, 50, 28, 42][i % 4]}%` }} />
          </div>
          <Skeleton className="h-6 w-20 shrink-0 rounded-full" />
        </div>
      ))}
    </LoadingRegion>
  );
}

/** Mirrors a chart card: title, legend, plot area, axis. */
export function ChartSkeleton({ height = 260 }: { height?: number }) {
  return (
    <LoadingRegion
      label="Loading chart"
      className="rounded-2xl border bg-card p-4 elevation-1"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-3 w-52" />
        </div>
        <Skeleton className="h-8 w-28 rounded-lg" />
      </div>

      {/* Bars of varied height read as a chart; a solid block does not. */}
      <div
        className="mt-5 flex items-end gap-2"
        style={{ height }}
      >
        {[52, 68, 41, 84, 60, 92, 47, 76, 58, 88, 44, 70].map((h, i) => (
          <Skeleton key={i} className="flex-1 rounded-t-md" style={{ height: `${h}%` }} />
        ))}
      </div>
      <div className="mt-3 flex justify-between">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-3 w-8" />
        ))}
      </div>
    </LoadingRegion>
  );
}

/** Mirrors the timeline: rail, dots, entries. */
export function TimelineSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <LoadingRegion label="Loading timeline" className="space-y-4">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex gap-3">
          <div className="flex flex-col items-center gap-1">
            <Skeleton className="size-7 rounded-full" />
            {i < rows - 1 && <Skeleton className="h-10 w-px flex-1" />}
          </div>
          <div className="flex-1 space-y-2 pb-2">
            <Skeleton className="h-4" style={{ width: `${[55, 70, 44, 62, 50][i % 5]}%` }} />
            <Skeleton className="h-3 w-24" />
          </div>
        </div>
      ))}
    </LoadingRegion>
  );
}

/** Mirrors a form section: grouped label/control pairs. */
export function FormSkeleton({ fields = 6 }: { fields?: number }) {
  return (
    <LoadingRegion
      label="Loading form"
      className="space-y-5 rounded-2xl border bg-card p-5 elevation-1"
    >
      <Skeleton className="h-5 w-40" />
      <div className="grid gap-4 sm:grid-cols-2">
        {Array.from({ length: fields }).map((_, i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
        ))}
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <Skeleton className="h-10 w-24 rounded-lg" />
        <Skeleton className="h-10 w-28 rounded-lg" />
      </div>
    </LoadingRegion>
  );
}

/** Full-page shell used by route-level Suspense boundaries. */
export function PageSkeleton() {
  return (
    <LoadingRegion label="Loading page" className="space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex items-center gap-3">
        <Skeleton className="size-11 rounded-2xl" />
        <div className="space-y-2">
          <Skeleton className="h-6 w-52" />
          <Skeleton className="h-3.5 w-72" />
        </div>
      </div>
      <StatGridSkeleton />
      <TableSkeleton rows={6} />
    </LoadingRegion>
  );
}

export { Skeleton, LoadingRegion };
