/**
 * Branch employee recruitment — data layer for migration 0079.
 * Every write is a SECURITY DEFINER RPC; the tables are read-only to clients.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";
import { rpc } from "./client.ts";

export type RequestStatus =
  | "draft" | "under_rsm_review" | "under_nsm_review" | "pending_head_office" | "approved"
  | "rejected" | "returned" | "cancelled" | "filled";

export type ManpowerRequest = {
  id: string;
  request_code: string;
  org_unit_id: string;
  role_type: "rm" | "telecaller" | "field_staff" | "commission_based";
  headcount: number;
  reason: string;
  proposed_joining_date: string | null;
  employment_type: string;
  proposed_compensation: string | null;
  justification: string | null;
  requested_by: string;
  status: RequestStatus;
  approved_headcount: number | null;
  approved_compensation: string | null;
  vacancy_expires_on: string | null;
  approved_at: string | null;
  positions_filled: number;
  last_remarks: string | null;
  created_at: string;
  updated_at: string;
  org_units?: { name: string } | null;
  users?: { full_name: string } | null;
};

export type CandidateStatus =
  | "applied" | "screening" | "interview_scheduled" | "interview_completed" | "shortlisted"
  | "selection_rsm" | "selection_nsm" | "selection_head_office" | "verification" | "offer_pending"
  | "offer_sent" | "offer_accepted" | "offer_declined" | "joining" | "ready_for_login" | "active"
  | "rejected" | "withdrawn";

export type Candidate = {
  id: string;
  candidate_code: string;
  request_id: string;
  full_name: string;
  phone: string;
  email: string | null;
  source: string | null;
  form_data: Record<string, unknown>;
  status: CandidateStatus;
  rejection_reason: string | null;
  proposed_compensation: string | null;
  approved_compensation: string | null;
  approved_joining_date: string | null;
  verification: Record<string, { status: string; remarks?: string | null }>;
  offer_issued_at: string | null;
  offer_expires_on: string | null;
  actual_joining_date: string | null;
  joining_checklist: Record<string, { done: boolean }>;
  joining_completed_at: string | null;
  employee_code: string | null;
  user_id: string | null;
  activated_at: string | null;
  probation_review_date: string | null;
  probation_outcome: string | null;
  probation_remarks: string | null;
  created_at: string;
  updated_at: string;
  hr_manpower_requests?: { request_code: string; role_type: string; org_unit_id: string; org_units: { name: string } | null } | null;
};

export type Interview = {
  id: string; candidate_id: string; round_number: number; round_type: string;
  interviewer_user_id: string | null; interviewer_name: string | null;
  scheduled_at: string | null; conducted_at: string | null; rating: number | null;
  feedback: string | null; concerns: string | null; recommendation: string | null;
};

export type HrEvent = {
  id: string; actor_name: string | null; action: string; from_status: string | null;
  to_status: string | null; remarks: string | null; created_at: string;
};

export type HrDashboard = {
  requests_open: number; vacancies_open: number; in_pipeline: number; selections_pending: number;
  in_verification: number; joining: number; active: number;
};

// ── Display metadata ────────────────────────────────────────────────────────

export const ROLE_LABEL: Record<string, string> = {
  rm: "Relationship Manager", telecaller: "Telecaller", field_staff: "Field Staff / Executive",
  commission_based: "Commission-Based Employee",
};
/** Portal role granted at activation for each branch role. */
export const ROLE_TO_PORTAL: Record<string, string> = {
  rm: "rm", telecaller: "telecaller", field_staff: "sales_executive", commission_based: "commission_based_employee",
};
export const REASON_LABEL: Record<string, string> = {
  new_business: "New business", workload: "Workload", replacement: "Replacement", expansion: "Expansion",
};
export const REQUEST_STATUS_LABEL: Record<string, string> = {
  draft: "Draft", under_rsm_review: "Under RSM review", under_nsm_review: "Under NSM review",
  pending_head_office: "Pending Head Office", approved: "Approved — recruitment authorised",
  rejected: "Rejected", returned: "Returned for correction", cancelled: "Cancelled", filled: "Filled",
};
export const CANDIDATE_STATUS_LABEL: Record<string, string> = {
  applied: "Applied", screening: "Screening", interview_scheduled: "Interview scheduled",
  interview_completed: "Interview completed", shortlisted: "Shortlisted",
  selection_rsm: "Selection — RSM review", selection_nsm: "Selection — NSM review",
  selection_head_office: "Selection — Head Office", verification: "Verification",
  offer_pending: "Ready for offer", offer_sent: "Offer sent", offer_accepted: "Offer accepted",
  offer_declined: "Offer declined", joining: "Joining", ready_for_login: "Ready for activation",
  active: "Active", rejected: "Rejected", withdrawn: "Withdrawn",
};
export const VERIFICATION_ITEMS: Array<{ key: string; label: string }> = [
  { key: "identity_address", label: "Identity and address evidence" },
  { key: "qualification_experience", label: "Qualification and employment experience" },
  { key: "reference_checks", label: "Reference checks (with consent)" },
  { key: "declarations_conflict", label: "Role-specific declarations and conflict-of-interest" },
  { key: "banking_details", label: "Banking details for salary / authorised commission" },
];
export const JOINING_ITEMS: Array<{ key: string; label: string }> = [
  { key: "offer_acceptance", label: "Acceptance of the offer confirmed" },
  { key: "joining_date", label: "Actual joining date recorded" },
  { key: "documents_collected", label: "Required documents collected securely" },
  { key: "payroll_setup", label: "Employment and payroll setup (where applicable)" },
  { key: "reporting_manager", label: "Reporting manager and approved branch recorded" },
  { key: "policy_acknowledgements", label: "Policy, confidentiality and conduct acknowledgements" },
  { key: "system_access_planned", label: "System access planned according to role" },
  { key: "product_training", label: "Product, customer-data and process training" },
  { key: "targets_explained", label: "Targets, reporting schedules and escalation routes explained" },
];

// ── Queries ─────────────────────────────────────────────────────────────────

const KEY = ["hr-recruitment"] as const;

export function useHrDashboard() {
  return useQuery({
    queryKey: [...KEY, "dashboard"],
    enabled: isSupabaseConfigured,
    queryFn: () => rpc<HrDashboard>("hr_dashboard"),
  });
}

export function useManpowerRequests(status?: string) {
  return useQuery({
    queryKey: [...KEY, "requests", status ?? "all"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<ManpowerRequest[]> => {
      const supabase = requireSupabase();
      let q = supabase.from("hr_manpower_requests")
        .select("*, org_units(name), users!hr_manpower_requests_requested_by_fkey(full_name)")
        .order("created_at", { ascending: false }).limit(300);
      if (status && status !== "all") q = q.eq("status", status);
      const { data, error } = await q;
      if (error) throw toAppError(error);
      return (data ?? []) as unknown as ManpowerRequest[];
    },
  });
}

export function useCandidates(status?: string, requestId?: string) {
  return useQuery({
    queryKey: [...KEY, "candidates", status ?? "all", requestId ?? "any"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<Candidate[]> => {
      const supabase = requireSupabase();
      let q = supabase.from("hr_candidates")
        .select("*, hr_manpower_requests(request_code, role_type, org_unit_id, org_units(name))")
        .order("updated_at", { ascending: false }).limit(400);
      if (status && status !== "all") q = q.eq("status", status);
      if (requestId) q = q.eq("request_id", requestId);
      const { data, error } = await q;
      if (error) throw toAppError(error);
      return (data ?? []) as unknown as Candidate[];
    },
  });
}

export function useCandidate(id: string | undefined) {
  return useQuery({
    queryKey: [...KEY, "candidate", id],
    enabled: isSupabaseConfigured && !!id,
    queryFn: async (): Promise<Candidate | null> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("hr_candidates")
        .select("*, hr_manpower_requests(request_code, role_type, org_unit_id, org_units(name))")
        .eq("id", id!).maybeSingle();
      if (error) throw toAppError(error);
      return (data as unknown as Candidate) ?? null;
    },
  });
}

export function useRequest(id: string | undefined) {
  return useQuery({
    queryKey: [...KEY, "request", id],
    enabled: isSupabaseConfigured && !!id,
    queryFn: async (): Promise<ManpowerRequest | null> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("hr_manpower_requests")
        .select("*, org_units(name), users!hr_manpower_requests_requested_by_fkey(full_name)")
        .eq("id", id!).maybeSingle();
      if (error) throw toAppError(error);
      return (data as unknown as ManpowerRequest) ?? null;
    },
  });
}

export function useInterviews(candidateId: string | undefined) {
  return useQuery({
    queryKey: [...KEY, "interviews", candidateId],
    enabled: isSupabaseConfigured && !!candidateId,
    queryFn: async (): Promise<Interview[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("hr_interviews").select("*")
        .eq("candidate_id", candidateId!).order("round_number");
      if (error) throw toAppError(error);
      return (data ?? []) as Interview[];
    },
  });
}

export function useHrEvents(type: "request" | "candidate", id: string | undefined) {
  return useQuery({
    queryKey: [...KEY, "events", type, id],
    enabled: isSupabaseConfigured && !!id,
    queryFn: async (): Promise<HrEvent[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("hr_events")
        .select("id,actor_name,action,from_status,to_status,remarks,created_at")
        .eq("entity_type", type).eq("entity_id", id!).order("created_at", { ascending: false });
      if (error) throw toAppError(error);
      return (data ?? []) as HrEvent[];
    },
  });
}

/** Bank, family and nominee details — HR / Head Office only (RLS returns nothing otherwise). */
export function useCandidateSensitive(id: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: [...KEY, "sensitive", id],
    enabled: isSupabaseConfigured && !!id && enabled,
    queryFn: async (): Promise<Record<string, unknown>> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("hr_candidate_sensitive").select("data")
        .eq("candidate_id", id!).maybeSingle();
      if (error) throw toAppError(error);
      return ((data as { data: Record<string, unknown> } | null)?.data) ?? {};
    },
  });
}

/** Active branch-type org units for the request form. */
export function useBranchUnits() {
  return useQuery({
    queryKey: [...KEY, "branches"],
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Array<{ id: string; code: string; name: string }>> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("org_units").select("id,code,name")
        .eq("unit_type", "branch").is("deleted_at", null).order("name");
      if (error) throw toAppError(error);
      return (data ?? []) as Array<{ id: string; code: string; name: string }>;
    },
  });
}

export function useEmployeeForUser(userId: string | null | undefined) {
  return useQuery({
    queryKey: [...KEY, "employee-for-user", userId],
    enabled: isSupabaseConfigured && !!userId,
    queryFn: async (): Promise<string | null> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("employees").select("id").eq("user_id", userId!).maybeSingle();
      if (error) throw toAppError(error);
      return (data as { id: string } | null)?.id ?? null;
    },
  });
}

// ── Mutations ───────────────────────────────────────────────────────────────

function useHrMutation<TVars, TRes = unknown>(fn: (v: TVars) => Promise<TRes>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEY });
      void qc.invalidateQueries({ queryKey: ["notifications"] });
      void qc.invalidateQueries({ queryKey: ["employees"] });
    },
  });
}

/**
 * Where a submitted request or selection is now waiting. The database decides
 * (RSM, NSM or Head Office, depending on who exists), so the screen asks.
 */
export async function waitingAt(table: "hr_manpower_requests" | "hr_candidates", id: string): Promise<string> {
  const { data } = await (requireSupabase() as unknown as {
    from: (t: string) => { select: (c: string) => { eq: (c: string, v: string) => { maybeSingle: () => PromiseLike<{ data: { status: string } | null }> } } };
  }).from(table).select("status").eq("id", id).maybeSingle();
  const labels = table === "hr_candidates" ? CANDIDATE_STATUS_LABEL : REQUEST_STATUS_LABEL;
  return (data && (labels as Record<string, string>)[data.status]) || "";
}

export const useCreateRequest = () =>
  useHrMutation((v: {
    orgUnit: string; role: string; headcount: number; reason: string; joining: string | null;
    employmentType: string; compensation: string; justification: string; submit: boolean;
  }) => rpc<string>("hr_request_create", {
    p_org_unit: v.orgUnit, p_role: v.role, p_headcount: v.headcount, p_reason: v.reason,
    p_joining: v.joining || null, p_employment_type: v.employmentType,
    p_compensation: v.compensation || null, p_justification: v.justification, p_submit: v.submit,
  }));

export const useSubmitRequest = () => useHrMutation((v: { id: string }) => rpc<void>("hr_request_submit", { p_id: v.id }));
export const useCancelRequest = () =>
  useHrMutation((v: { id: string; reason?: string }) => rpc<void>("hr_request_cancel", { p_id: v.id, p_reason: v.reason ?? null }));

export const useDecideRequest = () =>
  useHrMutation((v: { id: string; decision: string; remarks: string; headcount?: number; compensation?: string; expires?: string }) =>
    rpc<string>("hr_request_decide", {
      p_id: v.id, p_decision: v.decision, p_remarks: v.remarks, p_headcount: v.headcount ?? null,
      p_compensation: v.compensation ?? null, p_expires: v.expires || null,
    }));

export const useCreateCandidate = () =>
  useHrMutation((v: { requestId: string; name: string; phone: string; email?: string; source?: string; form?: Record<string, unknown>; sensitive?: Record<string, unknown> }) =>
    rpc<string>("hr_candidate_create", {
      p_request: v.requestId, p_name: v.name, p_phone: v.phone, p_email: v.email || null,
      p_source: v.source || null, p_form: v.form ?? {}, p_sensitive: v.sensitive ?? {},
    }));

export const useUpdateCandidate = () =>
  useHrMutation((v: { id: string; form: Record<string, unknown>; sensitive?: Record<string, unknown> | null }) =>
    rpc<void>("hr_candidate_update", { p_id: v.id, p_form: v.form, p_sensitive: v.sensitive ?? null }));

export const useScreenCandidate = () =>
  useHrMutation((v: { id: string; outcome: "proceed" | "reject"; remarks?: string }) =>
    rpc<void>("hr_candidate_screen", { p_id: v.id, p_outcome: v.outcome, p_remarks: v.remarks ?? null }));

export const useScheduleInterview = () =>
  useHrMutation((v: { candidateId: string; when: string; roundType: string; interviewer?: string | null }) =>
    rpc<string>("hr_interview_schedule", {
      p_candidate: v.candidateId, p_when: new Date(v.when).toISOString(), p_round_type: v.roundType, p_interviewer: v.interviewer ?? null,
    }));

export const useRecordInterview = () =>
  useHrMutation((v: { interviewId: string; rating: number; feedback: string; concerns?: string; recommendation: string }) =>
    rpc<void>("hr_interview_record", {
      p_interview: v.interviewId, p_rating: v.rating, p_feedback: v.feedback, p_concerns: v.concerns ?? null, p_recommendation: v.recommendation,
    }));

export const useShortlist = () =>
  useHrMutation((v: { id: string; outcome: "shortlist" | "reject"; remarks?: string }) =>
    rpc<void>("hr_candidate_shortlist", { p_id: v.id, p_outcome: v.outcome, p_remarks: v.remarks ?? null }));

export const useRecommendSelection = () =>
  useHrMutation((v: { id: string; remarks: string; compensation?: string }) =>
    rpc<void>("hr_selection_recommend", { p_id: v.id, p_remarks: v.remarks, p_compensation: v.compensation ?? null }));

export const useDecideSelection = () =>
  useHrMutation((v: { id: string; decision: string; remarks: string; compensation?: string; joining?: string }) =>
    rpc<string>("hr_selection_decide", {
      p_id: v.id, p_decision: v.decision, p_remarks: v.remarks, p_compensation: v.compensation ?? null, p_joining: v.joining || null,
    }));

export const useVerifyItem = () =>
  useHrMutation((v: { id: string; item: string; status: string; remarks?: string }) =>
    rpc<void>("hr_verify_item", { p_id: v.id, p_item: v.item, p_status: v.status, p_remarks: v.remarks ?? null }));

export const useCloseCandidate = () =>
  useHrMutation((v: { id: string; reason: string; kind?: "rejected" | "withdrawn" }) =>
    rpc<void>("hr_candidate_close", { p_id: v.id, p_reason: v.reason, p_kind: v.kind ?? "rejected" }));

export const useIssueOffer = () =>
  useHrMutation((v: { id: string; expires?: string }) => rpc<void>("hr_offer_issue", { p_id: v.id, p_expires: v.expires || null }));

export const useRespondOffer = () =>
  useHrMutation((v: { id: string; response: "accepted" | "declined"; joining?: string; remarks?: string }) =>
    rpc<void>("hr_offer_respond", { p_id: v.id, p_response: v.response, p_joining: v.joining || null, p_remarks: v.remarks ?? null }));

export const useJoiningItem = () =>
  useHrMutation((v: { id: string; item: string; done: boolean }) =>
    rpc<void>("hr_joining_item", { p_id: v.id, p_item: v.item, p_done: v.done }));

export const useCompleteJoining = () => useHrMutation((v: { id: string }) => rpc<void>("hr_joining_complete", { p_id: v.id }));

export type ActivationPrep = {
  employee_code: string; full_name: string; email: string | null; phone: string; role_type: string;
  org_unit_id: string; joining_date: string | null; reporting_manager_user_id: string | null;
};
export const usePrepareActivation = () =>
  useHrMutation((v: { id: string }) => rpc<ActivationPrep>("hr_activate_prepare", { p_id: v.id }));
export const useCompleteActivation = () =>
  useHrMutation((v: { id: string; email: string }) => rpc<string>("hr_activate_complete", { p_id: v.id, p_user_email: v.email }));

export const useProbationReview = () =>
  useHrMutation((v: { id: string; outcome: string; remarks: string }) =>
    rpc<void>("hr_probation_review", { p_id: v.id, p_outcome: v.outcome, p_remarks: v.remarks }));
