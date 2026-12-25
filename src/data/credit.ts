/**
 * Credit workbench — assessment and decision.
 *
 * `credit_queue()`/`credit_dashboard()` (0034_credit_department.sql) already
 * existed and were already wired in `data/queues.ts`; nothing read the file
 * an officer needs to actually decide a case, and nothing called
 * `submit_credit_assessment()` / `record_credit_decision()` — the two RPCs
 * that engine has carried since Phase 08 with zero UI in front of them.
 *
 * FOIR/LTV/EMI are computed server-side by the RPCs themselves from the
 * customer's declared income and existing liabilities — this file does not
 * recompute them client-side; it reads back whatever the database decided.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { rpc } from "./client.ts";
import { toAppError } from "@/lib/errors.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";
import { QK } from "@/realtime/registry.ts";

export type CreditRiskGrade = "A" | "B" | "C" | "D" | "E";
export type CreditDecision =
  | "recommended"
  | "recommended_with_conditions"
  | "hold"
  | "query"
  | "declined";

export type CreditAssessment = {
  id: string;
  version: number;
  is_current: boolean;
  total_monthly_income: number | null;
  existing_monthly_emi: number | null;
  proposed_emi: number | null;
  foir_percent: number | null;
  ltv_percent: number | null;
  eligible_loan_amount: number | null;
  eligible_tenure_months: number | null;
  risk_grade: CreditRiskGrade | null;
  decision: CreditDecision | null;
  decision_notes: string | null;
  conditions: string | null;
  approval_status: string;
  assessed_at: string | null;
};

export type ApplicationCreditContext = {
  id: string;
  application_number: string;
  stage: string;
  customer_id: string;
  requested_amount: number;
  property_value: number | null;
  requested_tenure_months: number | null;
  customer_name: string;
  product_name: string;
  employment: {
    profile_type: string;
    employer_name: string | null;
    business_name: string | null;
    net_monthly_income: number | null;
  } | null;
  bureau: {
    bureau: string;
    score: number | null;
    score_is_nh: boolean;
    total_outstanding: number | null;
    total_emi: number | null;
    overdue_amount: number | null;
    report_date: string | null;
  } | null;
  assessments: CreditAssessment[];
};

type ApplicationRow = {
  id: string;
  application_number: string;
  stage: string;
  customer_id: string;
  requested_amount: number;
  property_value: number | null;
  requested_tenure_months: number | null;
  customers: { first_name: string; last_name: string | null } | null;
  products: { name: string } | null;
  credit_assessments: CreditAssessment[] | null;
  credit_bureau_reports: ApplicationCreditContext["bureau"][] | null;
};

const APPLICATION_SELECT = `
  id, application_number, stage, customer_id,
  requested_amount, property_value, requested_tenure_months,
  customers ( first_name, last_name ),
  products ( name ),
  credit_assessments (
    id, version, is_current, total_monthly_income, existing_monthly_emi,
    proposed_emi, foir_percent, ltv_percent, eligible_loan_amount,
    eligible_tenure_months, risk_grade, decision, decision_notes,
    conditions, approval_status, assessed_at
  ),
  credit_bureau_reports (
    bureau, score, score_is_nh, total_outstanding, total_emi,
    overdue_amount, report_date
  )
`;

/** Everything the credit workbench needs to assess and decide one file. */
export function useApplicationCreditContext(applicationId: string | undefined) {
  return useQuery({
    queryKey: [...QK.applications, "credit-context", applicationId],
    enabled: isSupabaseConfigured && Boolean(applicationId),
    queryFn: async (): Promise<ApplicationCreditContext> => {
      const supabase = requireSupabase();
      const { data: appData, error: appError } = await supabase
        .from("applications")
        .select(APPLICATION_SELECT)
        .eq("id", applicationId!)
        .single();
      if (appError) throw toAppError(appError);
      const row = appData as unknown as ApplicationRow;

      const { data: empData, error: empError } = await supabase
        .from("customer_employments")
        .select("profile_type, employer_name, business_name, net_monthly_income")
        .eq("customer_id", row.customer_id)
        .eq("is_current", true)
        .maybeSingle();
      if (empError) throw toAppError(empError);

      const assessments = [...(row.credit_assessments ?? [])].sort(
        (a, b) => b.version - a.version,
      );
      const bureauReports = [...(row.credit_bureau_reports ?? [])].sort((a, b) =>
        (b?.report_date ?? "").localeCompare(a?.report_date ?? ""),
      );

      return {
        id: row.id,
        application_number: row.application_number,
        stage: row.stage,
        customer_id: row.customer_id,
        requested_amount: row.requested_amount,
        property_value: row.property_value,
        requested_tenure_months: row.requested_tenure_months,
        customer_name: [row.customers?.first_name, row.customers?.last_name]
          .filter(Boolean)
          .join(" "),
        product_name: row.products?.name ?? "—",
        employment: empData ?? null,
        bureau: bureauReports[0] ?? null,
        assessments,
      };
    },
  });
}

export type ReasonCode = { id: string; code: string; name: string; requires_note: boolean };

/** Reason codes for a decision that requires one — never hardcoded here. */
export function useReasonCodes(types: string[]) {
  return useQuery({
    queryKey: ["reason_codes", ...types],
    enabled: isSupabaseConfigured && types.length > 0,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<ReasonCode[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("reason_codes")
        .select("id, code, name, requires_note")
        .in("reason_type", types)
        .eq("is_active", true)
        .order("sort_order");
      if (error) throw toAppError(error);
      return (data ?? []) as ReasonCode[];
    },
  });
}

export type SubmitAssessmentInput = {
  application_id: string;
  risk_grade: CreditRiskGrade;
  decision: CreditDecision;
  proposed_emi?: number | null;
  interest_rate?: number | null;
  tenure_months?: number | null;
  eligible_amount?: number | null;
  decision_notes?: string | null;
  conditions?: string | null;
};

/** `submit_credit_assessment()` — writes a new, current assessment version. */
export function useSubmitCreditAssessment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: SubmitAssessmentInput) =>
      rpc<string>("submit_credit_assessment", {
        p_application_id: input.application_id,
        p_risk_grade: input.risk_grade,
        p_decision: input.decision,
        p_proposed_emi: input.proposed_emi ?? null,
        p_interest_rate: input.interest_rate ?? null,
        p_tenure_months: input.tenure_months ?? null,
        p_eligible_amount: input.eligible_amount ?? null,
        p_decision_notes: input.decision_notes ?? null,
        p_conditions: input.conditions ?? null,
      }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: [...QK.applications, "credit-context", vars.application_id] });
      void qc.invalidateQueries({ queryKey: QK.creditQueue });
      void qc.invalidateQueries({ queryKey: QK.dashboard });
    },
  });
}

export type RecordDecisionInput = {
  application_id: string;
  decision: CreditDecision;
  notes?: string | null;
  reason_code?: string | null;
};

/**
 * `record_credit_decision()` — advances the application's actual workflow
 * stage. This is the step that moves the file forward/back/out; submitting
 * an assessment alone does not.
 */
export function useRecordCreditDecision() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: RecordDecisionInput) =>
      rpc<{ decision: string }>("record_credit_decision", {
        p_application_id: input.application_id,
        p_decision: input.decision,
        p_notes: input.notes ?? null,
        p_reason_code: input.reason_code ?? null,
      }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: [...QK.applications, "credit-context", vars.application_id] });
      void qc.invalidateQueries({ queryKey: QK.creditQueue });
      void qc.invalidateQueries({ queryKey: QK.dashboard });
      void qc.invalidateQueries({ queryKey: QK.applications });
    },
  });
}
