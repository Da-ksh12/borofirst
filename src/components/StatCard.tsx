/**
 * Dashboard stat tile.
 *
 * Replaces the per-page `QueueStat` that took a raw `oklch(…)` string — those
 * were invisible in dark mode and drifted between screens. Tone now comes from
 * the semantic status tokens.
 *
 * The delta is rendered with an arrow AND a sign, not colour alone: red-green
 * is the most common colour-vision deficiency, and "down 4%" must be readable
 * without it.
 */
import type { LucideIcon } from "lucide-react";
import { TrendingUp, TrendingDown, Minus } from "lucide-react";
import { cn } from "@/lib/utils.ts";
import type { StatusTone } from "@/components/ui/status-chip.tsx";

const TONE_BG: Record<StatusTone, string> = {
  success: "bg-success-bg text-success",
  warning: "bg-warning-bg text-warning",
  danger: "bg-danger-bg text-danger",
  info: "bg-info-bg text-info",
  neutral: "bg-neutral-bg text-neutral",
  progress: "bg-progress-bg text-progress",
};

export type StatCardProps = {
  label: string;
  value: string | number;
  /** Period-on-period change, as a percentage. */
  delta?: number | null;
  deltaLabel?: string;
  tone?: StatusTone;
  icon?: LucideIcon;
  /**
   * Set when a fall is good — ageing, overdue counts, rejection rate. Without
   * it, "overdue down 20%" would render as a negative signal.
   */
  invertDelta?: boolean;
  className?: string;
};

export function StatCard({
  label,
  value,
  delta,
  deltaLabel = "vs last period",
  tone = "info",
  icon: Icon,
  invertDelta = false,
  className,
}: StatCardProps) {
  const hasDelta = delta !== null && delta !== undefined && Number.isFinite(delta);
  const isUp = hasDelta && delta! > 0;
  const isFlat = hasDelta && delta === 0;
  const good = invertDelta ? !isUp : isUp;

  const DeltaIcon = isFlat ? Minus : isUp ? TrendingUp : TrendingDown;

  return (
    <div className={cn("rounded-2xl border bg-card p-4 elevation-1", className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        {Icon && (
          <span
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-xl",
              TONE_BG[tone],
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
          </span>
        )}
      </div>

      <p className="mt-2 text-2xl font-bold tabular tracking-tight">{value}</p>

      {hasDelta && (
        <p
          className={cn(
            "mt-1.5 flex items-center gap-1 text-xs font-medium",
            isFlat ? "text-muted-foreground" : good ? "text-success" : "text-danger",
          )}
        >
          <DeltaIcon className="size-3.5" aria-hidden="true" />
          {/* Sign is explicit so the direction survives greyscale. */}
          {isUp ? "+" : ""}
          {delta!.toFixed(1)}%
          <span className="font-normal text-muted-foreground">{deltaLabel}</span>
        </p>
      )}
    </div>
  );
}
