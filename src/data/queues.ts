/**
 * Department queues and dashboards.
 *
 * Every hook here calls a PostgreSQL function that Phases 08 and 09 built and
 * tested. Nothing is reimplemented client-side: `credit_queue()` already
 * applies the caller's scope, `decide_technical()` already refuses to approve
 * without twelve photographs, and so on. The client's job is to call them and
 * render the result.
 *
 * Row types mirror each function's `RETURNS TABLE (…)` declaration. When types
 * are regenerated against the live project these become checked rather than
 * asserted; until then, each is annotated with the migration that defines it.
 */
import { useQuery } from "@tanstack/react-query";
import { rpc } from "./client.ts";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";
import { QK } from "@/realtime/registry.ts";

// ── Shared row shapes ────────────────────────────────────────────────────────

/** Common columns every queue function returns. */
type QueueBase = {
  application_id: string;
  application_number: string;
  customer_name: string;
  status: string | null;
  sla_due_at: string | null;
  is_overdue: boolean | null;
};

/**
 * `credit_queue(p_scope, p_limit)` — 0034_credit_department.sql.
 *
 * Was typed with `foir_percent`/`ltv_percent`/`days_pending` — fields the
 * function has never returned. It actually returns `stage`, `assigned_to`
 * and `days_in_stage`; the mismatched names would have rendered as silent
 * `undefined` in any UI built against this type, not a fetch error.
 */
export type CreditQueueRow = Omit<QueueBase, "status"> & {
  product_name: string | null;
  requested_amount: number | null;
  stage: string;
  assigned_to: string | null;
  priority: string | null;
  risk_grade: string | null;
  days_in_stage: number | null;
  created_at: string;
};

/** `banking_queue(p_scope, p_limit)` — 0035_banking_department.sql */
export type BankingQueueRow = QueueBase & {
  /** Application stage (`login_ready` = waiting to be submitted to a lender). */
  stage?: string | null;
  login_reference?: string | null;
  requested_amount?: number | null;
  open_queries?: number | null;
  target_sanction_at?: string | null;
  created_at?: string | null;
  lender_name: string | null;
  sanctioned_amount: number | null;
  disbursed_amount: number | null;
  bank_status: string | null;
};

/** `legal_queue(p_scope, p_limit)` — 0039_legal_department.sql */
export type LegalQueueRow = QueueBase & {
  property_code: string | null;
  property_type: string | null;
  risk_grade: string | null;
  officer_name: string | null;
  advocate_name: string | null;
  days_pending: number | null;
};

/** `technical_queue(p_scope, p_limit)` — 0040_technical_department.sql */
export type TechnicalQueueRow = QueueBase & {
  property_code: string | null;
  property_type: string | null;
  risk_grade: string | null;
  officer_name: string | null;
  valuer_name: string | null;
  site_visit_at: string | null;
  market_value: number | null;
  days_pending: number | null;
};

/** `verification_queue(p_scope, p_limit)` — 0042_property_management_and_config.sql */
export type VerificationQueueRow = {
  review_type: "legal" | "technical";
  review_id: string;
  application_id: string;
  application_number: string;
  customer_name: string;
  property_code: string | null;
  status: string | null;
  risk_grade: string | null;
  assigned_to: string | null;
  panel_member: string | null;
  sla_due_at: string | null;
  is_overdue: boolean | null;
  open_deficiencies: number | null;
  days_pending: number | null;
};

/** `deficiency_queue(p_scope, p_limit)` — 0041_document_verification.sql */
export type DeficiencyQueueRow = {
  deficiency_id: string;
  deficiency_number: string | null;
  application_id: string;
  application_number: string;
  customer_name: string;
  deficiency_type: string;
  title: string;
  severity: string;
  is_blocking: boolean;
  status: string;
  raised_by_department: string | null;
  due_at: string | null;
  is_overdue: boolean | null;
  days_open: number | null;
  raised_at: string;
};

/** `department_queue(p_department_code, p_scope, p_limit)` — 0036 */
export type DepartmentQueueRow = QueueBase & {
  stage: string | null;
  assigned_to: string | null;
  priority: string | null;
  days_in_stage: number | null;
};

// ── Queue hooks ──────────────────────────────────────────────────────────────

const QUEUE_STALE = 30_000;

export function useCreditQueue(scope = "department", limit = 50) {
  return useQuery({
    queryKey: [...QK.creditQueue, scope, limit],
    enabled: isSupabaseConfigured,
    staleTime: QUEUE_STALE,
    queryFn: () =>
      rpc<CreditQueueRow[]>("credit_queue", { p_scope: scope, p_limit: limit }),
  });
}

export function useBankingQueue(scope = "department", limit = 50) {
  return useQuery({
    queryKey: [...QK.bankingQueue, scope, limit],
    enabled: isSupabaseConfigured,
    staleTime: QUEUE_STALE,
    queryFn: () =>
      rpc<BankingQueueRow[]>("banking_queue", { p_scope: scope, p_limit: limit }),
  });
}

export function useLegalQueue(scope = "department", limit = 50) {
  return useQuery({
    queryKey: [...QK.legalQueue, scope, limit],
    enabled: isSupabaseConfigured,
    staleTime: QUEUE_STALE,
    queryFn: () =>
      rpc<LegalQueueRow[]>("legal_queue", { p_scope: scope, p_limit: limit }),
  });
}

export function useTechnicalQueue(scope = "department", limit = 50) {
  return useQuery({
    queryKey: [...QK.technicalQueue, scope, limit],
    enabled: isSupabaseConfigured,
    staleTime: QUEUE_STALE,
    queryFn: () =>
      rpc<TechnicalQueueRow[]>("technical_queue", { p_scope: scope, p_limit: limit }),
  });
}

export function useVerificationQueue(scope = "pending", limit = 50) {
  return useQuery({
    queryKey: [...QK.verificationQueue, scope, limit],
    enabled: isSupabaseConfigured,
    staleTime: QUEUE_STALE,
    queryFn: () =>
      rpc<VerificationQueueRow[]>("verification_queue", {
        p_scope: scope,
        p_limit: limit,
      }),
  });
}

export function useDeficiencyQueue(scope = "open", limit = 50) {
  return useQuery({
    queryKey: [...QK.deficiencyQueue, scope, limit],
    enabled: isSupabaseConfigured,
    staleTime: QUEUE_STALE,
    queryFn: () =>
      rpc<DeficiencyQueueRow[]>("deficiency_queue", {
        p_scope: scope,
        p_limit: limit,
      }),
  });
}

export function useDepartmentQueue(
  departmentCode: string,
  scope = "pending",
  limit = 50,
) {
  return useQuery({
    queryKey: [...QK.departmentQueue, departmentCode, scope, limit],
    enabled: isSupabaseConfigured && Boolean(departmentCode),
    staleTime: QUEUE_STALE,
    queryFn: () =>
      rpc<DepartmentQueueRow[]>("department_queue", {
        p_department_code: departmentCode,
        p_scope: scope,
        p_limit: limit,
      }),
  });
}

// ── Dashboards ───────────────────────────────────────────────────────────────
// Each returns a single JSONB document rather than a row set.
//
// ⚠ These types were previously written from the MIGRATIONS and had drifted
// from what the functions actually return. `BankingDashboard` declared
// `pending_login`, `logged_in`, `disbursed` and `sanction_amount` — none of
// which exist in the payload. `bank/approvals/page.tsx` read two of them
// through `?? 0`, so those tiles rendered a confident **0** on a page that
// looked fully wired. That is BUG-06 in its most misleading form: not a missing
// query, but a query whose result was silently discarded by a wrong type.
//
// Every shape below was captured from the LIVE project, not inferred. The
// nulls are real: `approval_rate` is null when no decisions fell in the period,
// which is not the same as zero and must not be rendered as 0%.
//
// Regenerating types against the project would make these checked rather than
// asserted; until then, treat any change here as requiring a live probe.

export type CreditDashboard = {
  today_received: number;
  pending: number;
  approved: number;
  rejected: number;
  overdue: number;
  /** Null when the period contains no decisions — no denominator. */
  approval_rate: number | null;
  avg_processing_hours: number | null;
  risk_distribution: Record<string, number> | null;
  employee_productivity: Array<Record<string, unknown>> | null;
};

export type BankingDashboard = {
  pending_submission: number;
  submitted: number;
  sanctioned: number;
  rejected: number;
  open_queries: number;
  overdue_at_lender: number;
  disbursed_count: number;
  disbursed_amount: number;
  avg_login_to_sanction_days: number | null;
  by_lender: Array<Record<string, unknown>> | null;
};

export type LegalDashboard = {
  pending_cases: number;
  today_approvals: number;
  today_rejections: number;
  overdue: number;
  approval_rate: number | null;
  avg_processing_days: number | null;
  case_aging: Record<string, number> | null;
  risk_distribution: Record<string, number> | null;
  advocate_performance: Array<Record<string, unknown>> | null;
  officer_productivity: Array<Record<string, unknown>> | null;
};

export type TechnicalDashboard = {
  pending_inspections: number;
  completed_visits: number;
  pending_valuation: number;
  valuation_reports: number;
  reinspections: number;
  rejected_properties: number;
  overdue: number;
  avg_inspection_days: number | null;
  avg_total_days: number | null;
  risk_distribution: Record<string, number> | null;
  valuer_performance: Array<Record<string, unknown>> | null;
};

export function useCreditDashboard() {
  return useQuery({
    queryKey: [...QK.dashboard, "credit"],
    enabled: isSupabaseConfigured,
    queryFn: () => rpc<CreditDashboard>("credit_dashboard"),
  });
}

export function useBankingDashboard() {
  return useQuery({
    queryKey: [...QK.dashboard, "banking"],
    enabled: isSupabaseConfigured,
    queryFn: () => rpc<BankingDashboard>("banking_dashboard"),
  });
}

export function useLegalDashboard() {
  return useQuery({
    queryKey: [...QK.dashboard, "legal"],
    enabled: isSupabaseConfigured,
    queryFn: () => rpc<LegalDashboard>("legal_dashboard"),
  });
}

export function useTechnicalDashboard() {
  return useQuery({
    queryKey: [...QK.dashboard, "technical"],
    enabled: isSupabaseConfigured,
    queryFn: () => rpc<TechnicalDashboard>("technical_dashboard"),
  });
}

/** `application_deficiency_list(p_application_id)` — 0041 */
export type DeficiencyList = {
  application_id: string;
  total: number;
  open: number;
  blocking: number;
  by_type: Record<string, number>;
  items: Array<{
    id: string;
    number: string;
    type: string;
    title: string;
    description: string | null;
    action: string | null;
    severity: string;
    blocking: boolean;
    status: string;
    due_at: string | null;
    overdue: boolean;
  }>;
};

export function useApplicationDeficiencies(applicationId: string | undefined) {
  return useQuery({
    queryKey: [...QK.deficiencies, applicationId],
    enabled: isSupabaseConfigured && Boolean(applicationId),
    queryFn: () =>
      rpc<DeficiencyList>("application_deficiency_list", {
        p_application_id: applicationId,
      }),
  });
}

/**
 * Individual disbursement tranches — no queue RPC covers this (the queues
 * above are all application-level, one row per file; a disbursement is
 * tranche-level, several rows per file for a part-disbursed loan). A direct
 * table read, per client.ts's own "prefer an RPC when one exists" — none does.
 * `disbursements_read` RLS (confirmed live in production; not present in this
 * repo's migration history — production has policies this repo doesn't know
 * about) already scopes rows via `can_access_case()` through the parent
 * application, exactly like every queue RPC above.
 */
export type DisbursementRow = {
  id: string;
  application_id: string;
  application_number: string;
  customer_name: string;
  lender_name: string | null;
  tranche_number: number;
  disbursement_type: string;
  amount: number;
  disbursed_on: string;
  utr_reference: string | null;
};

type DisbursementQueryRow = {
  id: string;
  application_id: string;
  tranche_number: number;
  disbursement_type: string;
  amount: number;
  disbursed_on: string;
  utr_reference: string | null;
  applications: {
    application_number: string;
    customers: { first_name: string; last_name: string | null } | null;
  } | null;
  lenders: { name: string } | null;
};

export function useDisbursements(limit = 200) {
  return useQuery({
    queryKey: [...QK.bankingQueue, "disbursements", limit],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<DisbursementRow[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("disbursements")
        .select(
          "id,application_id,tranche_number,disbursement_type,amount,disbursed_on,utr_reference," +
            "applications(application_number,customers(first_name,last_name)),lenders(name)",
        )
        .order("disbursed_on", { ascending: false })
        .limit(limit);
      if (error) throw toAppError(error);
      const rows = (data ?? []) as unknown as DisbursementQueryRow[];
      return rows.map((r) => ({
        id: r.id,
        application_id: r.application_id,
        application_number: r.applications?.application_number ?? "—",
        customer_name: r.applications?.customers
          ? `${r.applications.customers.first_name} ${r.applications.customers.last_name ?? ""}`.trim()
          : "—",
        lender_name: r.lenders?.name ?? null,
        tranche_number: r.tranche_number,
        disbursement_type: r.disbursement_type,
        amount: r.amount,
        disbursed_on: r.disbursed_on,
        utr_reference: r.utr_reference,
      }));
    },
  });
}

// ── Reports ──────────────────────────────────────────────────────────────────
// Four of the thirteen report functions from Phases 09/10 — the department
// ones. The financial four live in data/finance.ts.

/** `report_credit(p_from, p_to)` — 0036 */
export type CreditReportRow = {
  application_number: string;
  customer_name: string;
  product_name: string;
  requested_amount: number | null;
  eligible_amount: number | null;
  foir_percent: number | null;
  ltv_percent: number | null;
  risk_grade: string | null;
  decision: string | null;
  approval_status: string | null;
  assessed_by: string | null;
  assessed_at: string | null;
  turnaround_hours: number | null;
};

export function useCreditReport(from?: string, to?: string) {
  return useQuery({
    queryKey: [...QK.reports, "credit", from ?? null, to ?? null],
    enabled: isSupabaseConfigured,
    queryFn: () =>
      rpc<CreditReportRow[]>("report_credit", {
        ...(from ? { p_from: from } : {}),
        ...(to ? { p_to: to } : {}),
      }),
  });
}

/** `report_bank_submissions(p_from, p_to)` — 0036 */
export type BankSubmissionReportRow = {
  application_number: string;
  customer_name: string;
  lender_name: string;
  login_reference: string | null;
  logged_in_at: string | null;
  bank_status: string | null;
  target_sanction_at: string | null;
  is_overdue: boolean | null;
  sanctioned_amount: number | null;
  sanctioned_on: string | null;
  days_to_sanction: number | null;
  query_count: number | null;
};

export function useBankSubmissionReport(from?: string, to?: string) {
  return useQuery({
    queryKey: [...QK.reports, "bank-submissions", from ?? null, to ?? null],
    enabled: isSupabaseConfigured,
    queryFn: () =>
      rpc<BankSubmissionReportRow[]>("report_bank_submissions", {
        ...(from ? { p_from: from } : {}),
        ...(to ? { p_to: to } : {}),
      }),
  });
}

/** `report_employee_productivity(p_from, p_to)` — 0036. Credit/Banking/Operations only. */
export type ProductivityReportRow = {
  employee_code: string;
  employee_name: string;
  department_name: string | null;
  credit_assessed: number;
  credit_approved: number;
  credit_rejected: number;
  bank_logins: number;
  sanctions_received: number;
  queries_resolved: number;
  avg_credit_tat_hours: number | null;
};

export function useProductivityReport(from?: string, to?: string) {
  return useQuery({
    queryKey: [...QK.reports, "productivity", from ?? null, to ?? null],
    enabled: isSupabaseConfigured,
    queryFn: () =>
      rpc<ProductivityReportRow[]>("report_employee_productivity", {
        ...(from ? { p_from: from } : {}),
        ...(to ? { p_to: to } : {}),
      }),
  });
}

/** `report_pending_applications()` — 0036. No date range; it's a live snapshot. */
export type PendingApplicationsReportRow = {
  department_name: string;
  stage: string;
  application_count: number;
  oldest_days: number | null;
  avg_days: number | null;
  overdue_count: number;
  total_amount: number | null;
};

export function usePendingApplicationsReport() {
  return useQuery({
    queryKey: [...QK.reports, "pending-applications"],
    enabled: isSupabaseConfigured,
    queryFn: () => rpc<PendingApplicationsReportRow[]>("report_pending_applications"),
  });
}
