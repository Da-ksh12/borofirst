/**
 * Payout status config — colors, labels, ordering.
 *
 * ── This used to describe a status vocabulary that did not exist ────────────
 * `data/payouts.ts`, `pages/payouts/page.tsx`, `pages/transactions/page.tsx`
 * and `AccountsDashboard.tsx` each independently guessed at `payout_status`'s
 * values — two of them guessed `pending`/`paid`, with a comment in
 * `transactions/page.tsx` asserting "the Postgres enum uses `paid`," which is
 * the exact opposite of the truth. Confirmed live against production
 * (`GET /rest/v1/payouts?status=eq.paid` → `22P02 invalid input value for
 * enum payout_status: "paid"`) and against the DDL
 * (`0001_extensions_and_enums.sql:296`). See docs/RUNTIME_APPLICATION_AUDIT.md
 * RC-3.
 *
 * The 8 values below are `payout_status`'s exact members.
 */
export type PayoutStatus =
  | "draft"
  | "pending_approval"
  | "approved"
  | "processing"
  | "completed"
  | "failed"
  | "cancelled"
  | "on_hold";

export const PAYOUT_STATUS_CONFIG: Record<
  PayoutStatus,
  { label: string; color: string; bg: string; ring: string; dot: string; order: number }
> = {
  draft:             { label: "Draft",            color: "text-slate-600",   bg: "bg-slate-100",   ring: "ring-slate-200",   dot: "bg-slate-400",   order: 1 },
  pending_approval:  { label: "Pending Approval",  color: "text-amber-700",   bg: "bg-amber-50",    ring: "ring-amber-200",   dot: "bg-amber-500",   order: 2 },
  approved:          { label: "Approved",          color: "text-indigo-700",  bg: "bg-indigo-50",   ring: "ring-indigo-200", dot: "bg-indigo-500",  order: 3 },
  processing:        { label: "Processing",        color: "text-blue-700",   bg: "bg-blue-50",     ring: "ring-blue-200",   dot: "bg-blue-500",   order: 4 },
  on_hold:           { label: "On Hold",           color: "text-orange-700", bg: "bg-orange-50",   ring: "ring-orange-200", dot: "bg-orange-500", order: 5 },
  completed:         { label: "Paid",              color: "text-emerald-700",bg: "bg-emerald-50",  ring: "ring-emerald-200",dot: "bg-emerald-500",order: 6 },
  failed:            { label: "Failed",            color: "text-red-700",    bg: "bg-red-50",      ring: "ring-red-200",    dot: "bg-red-500",    order: 7 },
  cancelled:         { label: "Cancelled",         color: "text-red-600",    bg: "bg-red-50",      ring: "ring-red-200",    dot: "bg-red-400",    order: 8 },
};

export const ALL_PAYOUT_STATUSES = Object.keys(PAYOUT_STATUS_CONFIG) as PayoutStatus[];

/** Falls back to a neutral, honest chip rather than mislabeling an
 *  unmapped value as something else — the exact bug this file replaces
 *  (an "approved" payout falling back to a "Pending" label). */
export function payoutStatusConfig(status: string | null | undefined) {
  if (status && status in PAYOUT_STATUS_CONFIG) {
    return PAYOUT_STATUS_CONFIG[status as PayoutStatus];
  }
  return {
    label: status ?? "Unknown",
    color: "text-slate-500",
    bg: "bg-slate-100",
    ring: "ring-slate-200",
    dot: "bg-slate-300",
    order: 99,
  };
}
