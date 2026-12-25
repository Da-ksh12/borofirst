/**
 * Status chip — the single vocabulary for "what state is this in?".
 *
 * Before this, 31 pages hand-picked Tailwind colours (`bg-emerald-50
 * text-emerald-700 border-emerald-100`). Three problems with that: the tints
 * are invisible in dark mode, the same business state drifted to different
 * colours on different screens, and colour was the only carrier of meaning.
 *
 * This maps every state the database can produce onto six semantic tones, and
 * pairs each tone with a shape (the dot) plus a label, so the chip never
 * relies on hue alone.
 */
import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils.ts";

// ── Tones ────────────────────────────────────────────────────────────────────

const chip = cva(
  "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border font-medium " +
    "transition-colors duration-[--duration-fast]",
  {
    variants: {
      tone: {
        success: "bg-success-bg text-success-fg border-success-border",
        warning: "bg-warning-bg text-warning-fg border-warning-border",
        danger: "bg-danger-bg text-danger-fg border-danger-border",
        info: "bg-info-bg text-info-fg border-info-border",
        neutral: "bg-neutral-bg text-neutral-fg border-neutral-border",
        progress: "bg-progress-bg text-progress-fg border-progress-border",
      },
      size: {
        sm: "px-2 py-0.5 text-[11px] leading-4",
        md: "px-2.5 py-1 text-xs leading-4",
        lg: "px-3 py-1.5 text-sm leading-5",
      },
    },
    defaultVariants: { tone: "neutral", size: "md" },
  },
);

const dot = cva("rounded-full shrink-0", {
  variants: {
    tone: {
      success: "bg-success",
      warning: "bg-warning",
      danger: "bg-danger",
      info: "bg-info",
      neutral: "bg-neutral",
      progress: "bg-progress",
    },
    size: { sm: "size-1.5", md: "size-1.5", lg: "size-2" },
  },
  defaultVariants: { tone: "neutral", size: "md" },
});

export type StatusTone = NonNullable<VariantProps<typeof chip>["tone"]>;

// ── Domain → tone mapping ────────────────────────────────────────────────────

/**
 * Every status string the Borofirst schema can emit, mapped to a tone.
 *
 * Keys are the raw enum values from PostgreSQL (`application_stage`,
 * `approval_status`, `document_status`, `task_status`, `query_status`,
 * deficiency status, and the review statuses), so a value straight out of the
 * database can be handed to `<StatusChip status={row.stage} />` with no
 * translation layer in the page.
 */
const TONE_BY_STATUS: Record<string, StatusTone> = {
  // ── Terminal success ──────────────────────────────────────────────────────
  approved: "success",
  credit_approved: "success",
  sanctioned: "success",
  sanction_accepted: "success",
  disbursed: "success",
  fully_disbursed: "success",
  documentation_complete: "success",
  commission_processed: "success",
  customer_handover: "success",
  closed: "success",
  completed: "success",
  resolved: "success",
  verified: "success",
  active: "success",
  paid: "success",
  cleared: "success",
  achieved: "success",
  exceeded: "success",

  // ── Terminal failure ──────────────────────────────────────────────────────
  rejected: "danger",
  declined: "danger",
  failed: "danger",
  cancelled: "danger",
  expired: "danger",
  overdue: "danger",
  breached: "danger",
  suspended: "danger",
  blacklisted: "danger",
  missed: "danger",
  critical: "danger",
  clawed_back: "danger",

  // ── Needs attention ───────────────────────────────────────────────────────
  on_hold: "warning",
  hold: "warning",
  query_raised: "warning",
  correction_required: "warning",
  documents_pending: "warning",
  pending: "warning",
  open: "warning",
  sent: "warning",
  at_risk: "warning",
  escalated: "warning",
  waived: "warning",
  conditional: "warning",

  // ── Moving ────────────────────────────────────────────────────────────────
  in_progress: "progress",
  under_review: "progress",
  credit_review: "progress",
  operations_review: "progress",
  legal_review: "progress",
  technical_review: "progress",
  under_lender_credit: "progress",
  disbursement_initiated: "progress",
  partially_disbursed: "progress",
  documentation_pending: "progress",
  processing: "progress",

  // ── Informational ─────────────────────────────────────────────────────────
  submitted: "info",
  logged_in: "info",
  login_ready: "info",
  documents_received: "info",
  customer_registered: "info",
  uploaded: "info",
  query_resolved: "info",
  on_track: "info",
  new: "info",
  assigned: "info",
  eligible: "info",

  // ── Inert ─────────────────────────────────────────────────────────────────
  draft: "neutral",
  requested: "neutral",
  archived: "neutral",
  superseded: "neutral",
  inactive: "neutral",
  not_applicable: "neutral",
  withdrawn: "neutral",
  no_data: "neutral",
};

/** Tone for a raw database status. Unknown values fall back to neutral. */
export function toneForStatus(status: string | null | undefined): StatusTone {
  if (!status) return "neutral";
  return TONE_BY_STATUS[status.toLowerCase()] ?? "neutral";
}

/** `credit_approved` → `Credit approved`. */
export function humanizeStatus(status: string | null | undefined): string {
  if (!status) return "—";
  const s = status.replace(/_/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ── Component ────────────────────────────────────────────────────────────────

type StatusChipProps = {
  /** Raw status from the database. Tone and label are derived from it. */
  status?: string | null;
  /** Override the derived label. */
  label?: string;
  /** Override the derived tone. */
  tone?: StatusTone;
  size?: VariantProps<typeof chip>["size"];
  /** Hide the leading dot. Keep it on unless space is genuinely critical. */
  hideDot?: boolean;
  className?: string;
};

export function StatusChip({
  status,
  label,
  tone,
  size = "md",
  hideDot = false,
  className,
}: StatusChipProps) {
  const resolvedTone = tone ?? toneForStatus(status);
  const resolvedLabel = label ?? humanizeStatus(status);

  return (
    <span className={cn(chip({ tone: resolvedTone, size }), className)}>
      {!hideDot && <span className={dot({ tone: resolvedTone, size })} aria-hidden="true" />}
      {resolvedLabel}
    </span>
  );
}

// ── Priority ─────────────────────────────────────────────────────────────────

const PRIORITY_TONE: Record<string, StatusTone> = {
  urgent: "danger",
  high: "warning",
  medium: "info",
  low: "neutral",
};

export function PriorityChip({
  priority,
  size = "sm",
  className,
}: {
  priority: string | null | undefined;
  size?: VariantProps<typeof chip>["size"];
  className?: string;
}) {
  if (!priority) return null;
  return (
    <StatusChip
      tone={PRIORITY_TONE[priority.toLowerCase()] ?? "neutral"}
      label={humanizeStatus(priority)}
      size={size}
      className={className}
    />
  );
}

// ── Risk grades ──────────────────────────────────────────────────────────────

/**
 * Legal (L1–L4) and Technical (T1–T4) risk grades from Phase 09.
 *
 * The grade ladder is ADVISORY in the engine — `legal_grade_guidance()` returns
 * a recommendation and the officer still decides. The colour here follows the
 * same ladder so the UI does not imply an automatic outcome the backend
 * deliberately does not enforce.
 */
const GRADE_TONE: Record<string, StatusTone> = {
  l1: "success", t1: "success",
  l2: "info",    t2: "info",
  l3: "warning", t3: "warning",
  l4: "danger",  t4: "danger",
};

export function RiskGradeChip({
  grade,
  className,
}: {
  grade: string | null | undefined;
  className?: string;
}) {
  if (!grade) return null;
  return (
    <StatusChip
      tone={GRADE_TONE[grade.toLowerCase()] ?? "neutral"}
      label={grade.toUpperCase()}
      size="sm"
      hideDot
      className={cn("font-semibold tabular", className)}
    />
  );
}

// ── Live indicator ───────────────────────────────────────────────────────────

/**
 * Marks a surface as realtime-backed. Shown only while a subscription is
 * actually open — see `useRealtimeStatus()`. Claiming "live" on a screen whose
 * socket has dropped is worse than not claiming it at all.
 */
export function LiveDot({
  connected,
  className,
}: {
  connected: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn("relative inline-flex size-2 shrink-0", className)}
      role="status"
      aria-label={connected ? "Live updates connected" : "Live updates disconnected"}
    >
      <span
        className={cn(
          "absolute inset-0 rounded-full",
          connected ? "bg-success" : "bg-neutral",
        )}
      />
      {connected && (
        <span
          className="absolute inset-0 rounded-full bg-success motion-safe:animate-ping"
          style={{ animationDuration: "2s" }}
          aria-hidden="true"
        />
      )}
    </span>
  );
}
