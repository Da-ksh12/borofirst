/**
 * Lead status config — colors, labels, ordering.
 *
 * ── This used to describe a status vocabulary that did not exist ────────────
 * The previous 11 values (`new_lead`, `sent_to_bank`, `cross_sell_active`, …)
 * were invented for `mock-leads.ts` and never matched `public.lead_status`,
 * the actual Postgres enum. A real lead's `status` column could not be
 * rendered by `LeadStatusBadge` correctly — most database values had no entry
 * here at all.
 *
 * The 15 values below are `lead_status`'s exact members, ordered per the
 * client's own documented lifecycle ("Borofirst master business requirement
 * document.md", STEP 9, "Lead Status Lifecycle"):
 *   New → Assigned → Contacted → Follow-up → Interested → Documents Pending
 *   → Documents Received → Credit Review → Login Ready → Logged In
 *   → Sanctioned → Disbursed → Closed / Lost / Rejected
 */
export type LeadStatus =
  | "new"
  | "assigned"
  | "contacted"
  | "follow_up"
  | "interested"
  | "documents_pending"
  | "documents_received"
  | "credit_review"
  | "login_ready"
  | "logged_in"
  | "sanctioned"
  | "disbursed"
  | "closed"
  | "lost"
  | "rejected";

export const LEAD_STATUS_CONFIG: Record<
  LeadStatus,
  { label: string; color: string; bg: string; ring: string; dot: string; order: number }
> = {
  new:                 { label: "New",                color: "text-blue-700",    bg: "bg-blue-50",    ring: "ring-blue-200",    dot: "bg-blue-500",    order: 1 },
  assigned:            { label: "Assigned",            color: "text-indigo-700",  bg: "bg-indigo-50",  ring: "ring-indigo-200",  dot: "bg-indigo-500",  order: 2 },
  contacted:           { label: "Contacted",           color: "text-sky-700",     bg: "bg-sky-50",     ring: "ring-sky-200",     dot: "bg-sky-500",     order: 3 },
  follow_up:           { label: "Follow-up",           color: "text-violet-700",  bg: "bg-violet-50",  ring: "ring-violet-200",  dot: "bg-violet-500",  order: 4 },
  interested:          { label: "Interested",          color: "text-purple-700",  bg: "bg-purple-50",  ring: "ring-purple-200",  dot: "bg-purple-500",  order: 5 },
  documents_pending:   { label: "Docs Pending",        color: "text-amber-700",   bg: "bg-amber-50",   ring: "ring-amber-200",   dot: "bg-amber-500",   order: 6 },
  documents_received:  { label: "Docs Received",       color: "text-orange-700",  bg: "bg-orange-50",  ring: "ring-orange-200",  dot: "bg-orange-500",  order: 7 },
  credit_review:       { label: "Credit Review",       color: "text-teal-700",    bg: "bg-teal-50",    ring: "ring-teal-200",    dot: "bg-teal-500",    order: 8 },
  login_ready:         { label: "Login Ready",         color: "text-cyan-700",    bg: "bg-cyan-50",    ring: "ring-cyan-200",    dot: "bg-cyan-500",    order: 9 },
  logged_in:           { label: "Logged In",           color: "text-blue-700",    bg: "bg-blue-50",    ring: "ring-blue-200",    dot: "bg-blue-600",    order: 10 },
  sanctioned:          { label: "Sanctioned",          color: "text-emerald-700", bg: "bg-emerald-50", ring: "ring-emerald-200", dot: "bg-emerald-500", order: 11 },
  disbursed:           { label: "Disbursed",           color: "text-green-700",   bg: "bg-green-50",   ring: "ring-green-200",   dot: "bg-green-600",   order: 12 },
  closed:              { label: "Closed",               color: "text-slate-600",  bg: "bg-slate-100",  ring: "ring-slate-200",   dot: "bg-slate-400",   order: 13 },
  lost:                { label: "Lost",                 color: "text-red-600",    bg: "bg-red-50",     ring: "ring-red-200",     dot: "bg-red-400",     order: 14 },
  rejected:            { label: "Rejected",             color: "text-red-700",    bg: "bg-red-50",     ring: "ring-red-200",     dot: "bg-red-500",     order: 15 },
};

export const ALL_LEAD_STATUSES = Object.keys(LEAD_STATUS_CONFIG) as LeadStatus[];

/** Falls back to a neutral, honest "Unknown" chip rather than crashing on an
 *  unmapped value — protects the UI from ever silently going blank if the
 *  enum grows before this map does. */
export function leadStatusConfig(status: string | null | undefined) {
  if (status && status in LEAD_STATUS_CONFIG) {
    return LEAD_STATUS_CONFIG[status as LeadStatus];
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
