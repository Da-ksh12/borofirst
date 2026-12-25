/**
 * Partner onboarding — data layer for migration 0078.
 *
 * Every write is a SECURITY DEFINER RPC that re-checks the caller; the tables
 * are read-only to clients. This file therefore contains no table writes at
 * all, apart from the storage upload that precedes `onboarding_register_document`.
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { env, isSupabaseConfigured } from "@/lib/env.ts";
import { rpc } from "./client.ts";

// ── Types ───────────────────────────────────────────────────────────────────

export type OnboardingStage =
  | "draft" | "fee" | "document_verification" | "background_verification"
  | "higher_review" | "admin_review" | "final_approval" | "agreement"
  | "joining" | "active" | "rejected" | "withdrawn";

export type OnboardingApp = {
  id: string;
  registration_id: string;
  kind: "branch_partner" | "channel_partner";
  partner_type: string;
  applicant_user_id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  state: string | null;
  city: string | null;
  form_data: Record<string, unknown>;
  stage: OnboardingStage;
  decision: "pending" | "approved" | "rejected";
  is_on_hold: boolean;
  hold_reason: string | null;
  clarification_requested: boolean;
  clarification_note: string | null;
  rejection_reason: string | null;
  fee_applicable: boolean;
  fee_amount: number | null;
  /** GST on the fee (set by the database once migration 0094 is installed). */
  fee_base?: number | null;
  fee_gst_rate?: number | null;
  fee_gst_amount?: number | null;
  fee_total?: number | null;
  fee_gst_inclusive?: boolean | null;
  fee_status: string;
  fee_method: string | null;
  fee_reference: string | null;
  fee_paid_on: string | null;
  receipt_number: string | null;
  higher_reviewer_role: string | null;
  assigned_reviewer_user_id: string | null;
  higher_review_outcome: string | null;
  higher_review_remarks: string | null;
  higher_reviewed_at: string | null;
  admin_reviewed_at: string | null;
  doc_check_status: string;
  bg_check_status: string;
  has_adverse_finding: boolean;
  duplicate_flag: boolean;
  duplicate_note: string | null;
  approved_role: string | null;
  approved_territory: string | null;
  commission_terms: string | null;
  final_decided_at: string | null;
  final_decision_remarks: string | null;
  agreement_status: string;
  agreement_version: string | null;
  agreement_issued_at: string | null;
  agreement_deadline: string | null;
  agreement_signed_name: string | null;
  agreement_signed_at: string | null;
  joining_checklist: Record<string, { done: boolean; at?: string }>;
  joining_completed_at: string | null;
  partner_id: string | null;
  partner_code: string | null;
  activated_at: string | null;
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type OnboardingEvent = {
  id: string;
  actor_name: string | null;
  actor_role: string | null;
  action: string;
  from_stage: string | null;
  to_stage: string | null;
  remarks: string | null;
  created_at: string;
};

export type OnboardingCheck = {
  id: string;
  check_group: "document" | "background";
  check_key: string;
  label: string;
  sort_order: number;
  status: string;
  value: string | null;
  remarks: string | null;
  verified_at: string | null;
};

export type OnboardingDoc = {
  id: string;
  doc_type: string;
  file_name: string;
  object_path: string;
  size_bytes: number | null;
  status: string;
  remarks: string | null;
  created_at: string;
};

export type FeeConfig = {
  partner_type: string;
  is_applicable: boolean;
  amount: number | null;
  refund_policy: string | null;
  gst_applicable?: boolean;
  gst_rate?: number;
  gst_inclusive?: boolean;
  sac_code?: string;
};

/** What the applicant pays, split into the fee and the GST on it. Works before and after the GST update. */
export function feeBreakdown(app: Pick<OnboardingApp, "fee_amount" | "fee_base" | "fee_gst_rate" | "fee_gst_amount" | "fee_total" | "fee_gst_inclusive">) {
  const amount = Number(app.fee_amount ?? 0);
  const gst = Number(app.fee_gst_amount ?? 0);
  const base = app.fee_base != null ? Number(app.fee_base) : amount;
  const total = app.fee_total != null ? Number(app.fee_total) : amount;
  return { base, gst, rate: Number(app.fee_gst_rate ?? 0), total, hasGst: gst > 0, inclusive: !!app.fee_gst_inclusive };
}

/** The same arithmetic the database uses, for the preview in the fee settings. */
export function previewFee(amount: number, gstOn: boolean, rate: number, inclusive: boolean) {
  if (!gstOn || !(amount > 0)) return { base: amount, gst: 0, total: amount };
  const r2 = (n: number) => Math.round(n * 100) / 100;
  if (inclusive) { const base = r2(amount / (1 + rate / 100)); return { base, gst: r2(amount - base), total: amount }; }
  const gst = r2((amount * rate) / 100);
  return { base: amount, gst, total: r2(amount + gst) };
}

export type OnboardingDashboard = {
  total: number; draft: number; in_verification: number; pending_reviews: number;
  pending_agreements: number; active: number; rejected: number; on_hold: number;
  clarification: number;
};

// ── Display metadata ────────────────────────────────────────────────────────

export const STAGE_LABEL: Record<string, string> = {
  draft: "Draft",
  fee: "Application fee",
  document_verification: "Document verification",
  background_verification: "Background verification",
  higher_review: "Higher partner review",
  admin_review: "Admin review",
  final_approval: "Head Office approval",
  agreement: "Agreement",
  joining: "Joining & induction",
  active: "Active",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

/** The linear happy path, in order — drives the progress tracker. */
export const STAGE_FLOW: OnboardingStage[] = [
  "draft", "fee", "document_verification", "background_verification",
  "higher_review", "admin_review", "final_approval", "agreement", "joining", "active",
];

export const PARTNER_TYPE_LABEL: Record<string, string> = {
  nsm: "NSM Partner", zsm: "ZSM Partner", rsm: "RSM Partner", bsm: "BSM Partner",
  ca: "CA / Professional", property_dealer: "Property dealer", builder: "Builder",
  financial_advisor: "Financial advisor", freelancer: "Freelancer",
  loan_consultant: "Loan consultant", referral_partner: "Referral partner", other: "Other approved category",
};

export const BRANCH_TYPES = ["nsm", "zsm", "rsm", "bsm"] as const;
export const CHANNEL_TYPES = [
  "ca", "property_dealer", "builder", "financial_advisor", "freelancer",
  "loan_consultant", "referral_partner", "other",
] as const;

export const REVIEWER_LABEL: Record<string, string> = {
  rsm: "RSM Partner", nsm: "NSM Partner", bsm: "BSM Partner", head_office: "Head Office",
};

export const JOINING_ITEMS: Array<{ key: string; label: string }> = [
  { key: "agreement_confirmed", label: "Partner's signed agreement confirmed" },
  { key: "documents_confirmed", label: "Outstanding required documents confirmed" },
  { key: "region_confirmed", label: "Approved region, territory and partner category confirmed" },
  { key: "policies_provided", label: "Company policies and operating guidelines provided" },
  { key: "product_training", label: "Product and loan-process training completed" },
  { key: "lead_registration_training", label: "Lead registration and customer follow-up procedure explained" },
  { key: "lender_coordination", label: "Lender coordination and escalation routes explained" },
  { key: "commission_explained", label: "Commission calculation and payout process explained" },
  { key: "acknowledgements_obtained", label: "Policy and training acknowledgements obtained" },
];

export const REQUIRED_DOCS: Array<{ key: string; label: string; hint: string }> = [
  { key: "identity_proof", label: "Identity proof", hint: "Government photo ID as permitted by policy" },
  { key: "address_proof", label: "Address proof", hint: "Utility bill, rental agreement or similar" },
  { key: "photograph", label: "Recent photograph", hint: "Passport-style, clear face" },
];

/** `types`: shown only for these partner types (absent = everyone). */
export const OPTIONAL_DOCS: Array<{ key: string; label: string; hint: string; types?: string[] }> = [
  { key: "pan", label: "PAN (where legally required)", hint: "Needed for commission invoicing" },
  { key: "qualification", label: "Qualification / experience proof", hint: "Certificate, CV or experience letter" },
  { key: "experience_cv", label: "Experience proof / CV", hint: "If relevant", types: ["nsm", "zsm", "rsm"] },
  { key: "business_proof", label: "Business proof / GST registration", hint: "If applicable" },
  { key: "bank_proof", label: "Bank proof / cancelled cheque", hint: "For commission payouts" },
  { key: "other_supporting", label: "Other supporting document", hint: "Anything else that supports the application", types: ["bsm"] },
  { key: "code_of_conduct", label: "Signed Code of Conduct / Confidentiality Undertaking", hint: "Provided and signed once Head Office approves", types: ["nsm", "zsm", "rsm"] },
  { key: "cibil_report", label: "CIBIL report", hint: "Optional — Borofirst can run the check" },
];

/** Friendly names for the keys the server reports as missing. */
export const FIELD_LABEL: Record<string, string> = {
  full_name: "Full name", phone: "Mobile number", email: "Email", state: "State", city: "City",
  address_line: "Address", pin_code: "PIN code", current_occupation: "Current occupation / business",
  experience_years: "Years of experience", preferred_states: "Preferred state(s)",
  business_plan: "Business plan", branch_city: "Proposed branch city", branch_state: "Proposed branch state",
  service_area: "Service area", expected_monthly_leads: "Expected monthly lead referrals",
  declaration_accepted: "Declaration", consent_verification: "Consent to verification",
  "doc:identity_proof": "Identity proof upload", "doc:address_proof": "Address proof upload",
  "doc:photograph": "Photograph upload",
};

export function describeMissing(message: string): string[] {
  const m = message.match(/missing:\s*(.+)$/i);
  if (!m) return [];
  return m[1].split(",").map((s) => s.trim()).filter(Boolean).map((k) => FIELD_LABEL[k] ?? k);
}

// ── Queries ─────────────────────────────────────────────────────────────────

const KEY = ["onboarding"] as const;

export function useMyOnboarding(userId: string | undefined) {
  return useQuery({
    queryKey: [...KEY, "mine", userId],
    enabled: isSupabaseConfigured && !!userId,
    queryFn: async (): Promise<OnboardingApp | null> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("onboarding_applications")
        .select("*")
        .eq("applicant_user_id", userId!)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw toAppError(error);
      return (data as unknown as OnboardingApp) ?? null;
    },
  });
}

export function useOnboardingList(stage?: string) {
  return useQuery({
    queryKey: [...KEY, "list", stage ?? "all"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<OnboardingApp[]> => {
      const supabase = requireSupabase();
      let q = supabase.from("onboarding_applications").select("*")
        .order("updated_at", { ascending: false }).limit(300);
      if (stage && stage !== "all") q = q.eq("stage", stage);
      const { data, error } = await q;
      if (error) throw toAppError(error);
      return (data ?? []) as unknown as OnboardingApp[];
    },
  });
}

export function useOnboardingApp(id: string | undefined) {
  return useQuery({
    queryKey: [...KEY, "app", id],
    enabled: isSupabaseConfigured && !!id,
    queryFn: async (): Promise<OnboardingApp | null> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("onboarding_applications").select("*").eq("id", id!).maybeSingle();
      if (error) throw toAppError(error);
      return (data as unknown as OnboardingApp) ?? null;
    },
  });
}

export function useOnboardingEvents(id: string | undefined) {
  return useQuery({
    queryKey: [...KEY, "events", id],
    enabled: isSupabaseConfigured && !!id,
    queryFn: async (): Promise<OnboardingEvent[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("onboarding_events")
        .select("id,actor_name,actor_role,action,from_stage,to_stage,remarks,created_at")
        .eq("application_id", id!).order("created_at", { ascending: false });
      if (error) throw toAppError(error);
      return (data ?? []) as OnboardingEvent[];
    },
  });
}

export function useOnboardingChecks(id: string | undefined) {
  return useQuery({
    queryKey: [...KEY, "checks", id],
    enabled: isSupabaseConfigured && !!id,
    queryFn: async (): Promise<OnboardingCheck[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("onboarding_checks")
        .select("id,check_group,check_key,label,sort_order,status,value,remarks,verified_at")
        .eq("application_id", id!).order("sort_order");
      if (error) throw toAppError(error);
      return (data ?? []) as OnboardingCheck[];
    },
  });
}

export function useOnboardingDocs(id: string | undefined) {
  return useQuery({
    queryKey: [...KEY, "docs", id],
    enabled: isSupabaseConfigured && !!id,
    queryFn: async (): Promise<OnboardingDoc[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("onboarding_documents")
        .select("id,doc_type,file_name,object_path,size_bytes,status,remarks,created_at")
        .eq("application_id", id!).order("created_at");
      if (error) throw toAppError(error);
      return (data ?? []) as OnboardingDoc[];
    },
  });
}

/**
 * Is the partner-onboarding database upgrade (migration 0078) in place?
 *
 * Without it, signing up through the partner form would create a CUSTOMER
 * account (the older signup trigger ignores `signup_kind`), so the public
 * registration page refuses to show its form until this is true.
 *
 * A plain `fetch` rather than the Supabase client / React Query on purpose:
 * this runs on a PUBLIC page before anyone is signed in, and it must never be
 * able to hang behind the auth session lock or a query cache. An anonymous
 * caller gets 404 + PGRST205 when the table does not exist, and a permission
 * error (401/403) when it does — that difference is the whole signal.
 * "unknown" (network failure / timeout) is surfaced so the page can offer a
 * retry instead of guessing.
 */
export type OnboardingReadiness = "checking" | "ready" | "not_ready" | "unknown";

export function useOnboardingReady(): { state: OnboardingReadiness; recheck: () => void } {
  const [state, setState] = useState<OnboardingReadiness>("checking");
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!isSupabaseConfigured) { setState("unknown"); return; }
    setState("checking");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10_000);
    fetch(`${env.VITE_SUPABASE_URL}/rest/v1/onboarding_fee_config?select=partner_type&limit=1`, {
      headers: { apikey: env.VITE_SUPABASE_ANON_KEY! },
      signal: ctrl.signal,
    })
      .then(async (res) => {
        if (res.status === 404) {
          const body = (await res.json().catch(() => null)) as { code?: string } | null;
          setState(body?.code === "PGRST205" || body?.code === "42P01" ? "not_ready" : "unknown");
        } else {
          setState("ready");
        }
      })
      .catch(() => setState("unknown"))
      .finally(() => clearTimeout(timer));
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [nonce]);

  return { state, recheck: () => setNonce((n) => n + 1) };
}

export function useOnboardingDashboard() {
  return useQuery({
    queryKey: [...KEY, "dashboard"],
    enabled: isSupabaseConfigured,
    queryFn: () => rpc<OnboardingDashboard>("onboarding_dashboard"),
  });
}

export function useFeeConfigs() {
  return useQuery({
    queryKey: [...KEY, "fee-config"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<FeeConfig[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("onboarding_fee_config").select("*");
      if (error) throw toAppError(error);
      return (data ?? []) as FeeConfig[];
    },
  });
}

/** Short-lived signed URL so a verifier can open an applicant's private file. */
export async function onboardingDocUrl(objectPath: string): Promise<string> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.storage
    .from("onboarding-documents").createSignedUrl(objectPath, 120);
  if (error || !data) throw toAppError(error ?? new Error("Could not open the file"));
  return data.signedUrl;
}

/** Reviewer candidates for Admin's "reassign reviewer" action. */
export function useReviewerCandidates(roleCode: string | null | undefined) {
  return useQuery({
    queryKey: [...KEY, "reviewers", roleCode],
    enabled: isSupabaseConfigured && !!roleCode && roleCode !== "head_office",
    queryFn: async (): Promise<Array<{ id: string; full_name: string }>> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("user_roles")
        .select("users!inner(id,full_name,status),roles!inner(code)")
        .eq("roles.code", roleCode!).eq("users.status", "active");
      if (error) throw toAppError(error);
      return ((data ?? []) as unknown as Array<{ users: { id: string; full_name: string } }>)
        .map((r) => r.users);
    },
  });
}

/** Users who can be named as an approved reporting manager. */
/**
 * Who a new partner can report to: any active staff member, with sales managers
 * listed first. It used to offer only the standard manager role codes, so a
 * company that builds its own roles had nobody to pick and could never approve
 * a partner (the database requires a reporting manager).
 */
export function useManagerCandidates() {
  return useQuery({
    queryKey: [...KEY, "managers"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<Array<{ id: string; full_name: string; role: string }>> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("user_roles")
        .select("users!user_roles_user_id_fkey!inner(id,full_name,status,principal_type),roles!inner(code,name)")
        .eq("users.status", "active")
        .eq("users.principal_type", "employee");
      if (error) throw toAppError(error);
      const managers = ["nsm", "zsm", "rsm", "bsm", "branch_manager", "head_sales"];
      const byUser = new Map<string, { id: string; full_name: string; role: string; rank: number }>();
      for (const r of (data ?? []) as unknown as Array<{ users: { id: string; full_name: string }; roles: { code: string; name: string } }>) {
        const rank = managers.includes(r.roles.code) ? 0 : 1;
        const seen = byUser.get(r.users.id);
        if (!seen || rank < seen.rank) byUser.set(r.users.id, { id: r.users.id, full_name: r.users.full_name, role: r.roles.name, rank });
      }
      return [...byUser.values()].sort((a, b) => a.rank - b.rank || a.full_name.localeCompare(b.full_name));
    },
  });
}

// ── Mutations ───────────────────────────────────────────────────────────────

function useOnbMutation<TVars, TRes = unknown>(fn: (v: TVars) => Promise<TRes>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEY });
      void qc.invalidateQueries({ queryKey: ["notifications"] });
      void qc.invalidateQueries({ queryKey: ["partners"] });
    },
  });
}

export const useStartOnboarding = () =>
  useOnbMutation((v: { kind: string; partnerType: string }) =>
    rpc<string>("onboarding_start", { p_kind: v.kind, p_partner_type: v.partnerType }));

export const useSaveDraft = () =>
  useOnbMutation((v: { id: string; form: Record<string, unknown> }) =>
    rpc<void>("onboarding_save_draft", { p_id: v.id, p_form: v.form }));

export const useSubmitApplication = () =>
  useOnbMutation((v: { id: string }) => rpc<string>("onboarding_submit", { p_id: v.id }));

export const useResubmit = () =>
  useOnbMutation((v: { id: string }) => rpc<void>("onboarding_resubmit", { p_id: v.id }));

export const useWithdraw = () =>
  useOnbMutation((v: { id: string; reason?: string }) =>
    rpc<void>("onboarding_withdraw", { p_id: v.id, p_reason: v.reason ?? null }));

export const useRemoveDocument = () =>
  useOnbMutation((v: { docId: string }) => rpc<void>("onboarding_remove_document", { p_doc: v.docId }));

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const ALLOWED_MIME = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

export const useUploadOnboardingDoc = () =>
  useOnbMutation(async (v: { appId: string; docType: string; file: File }) => {
    if (v.file.size > MAX_UPLOAD_BYTES) throw toAppError(new Error("File is larger than 15 MB."));
    if (!ALLOWED_MIME.has(v.file.type)) throw toAppError(new Error("Only PDF, JPG, PNG or WebP files can be uploaded."));
    const supabase = requireSupabase();
    const { data: sess } = await supabase.auth.getSession();
    const uid = sess.session?.user.id;
    if (!uid) throw toAppError(new Error("Your session has expired. Sign in again."));
    const safe = v.file.name.replace(/[^\w.-]/g, "_");
    const path = `${uid}/${v.appId}/${v.docType}-${Date.now()}-${safe}`;
    const { error: upErr } = await supabase.storage
      .from("onboarding-documents").upload(path, v.file, { contentType: v.file.type, upsert: false });
    if (upErr) throw toAppError(upErr);
    try {
      await rpc<string>("onboarding_register_document", {
        p_id: v.appId, p_doc_type: v.docType, p_file_name: v.file.name,
        p_object_path: path, p_size: v.file.size, p_mime: v.file.type,
      });
    } catch (e) {
      await supabase.storage.from("onboarding-documents").remove([path]);
      throw e;
    }
  });

export const useRecordFee = () =>
  useOnbMutation((v: { id: string; status: string; method?: string; reference?: string; receipt?: string; remarks?: string }) =>
    rpc<void>("onboarding_record_fee", {
      p_id: v.id, p_status: v.status, p_method: v.method ?? null, p_reference: v.reference ?? null,
      p_receipt: v.receipt ?? null, p_remarks: v.remarks ?? null,
    }));

export const useSetFeeConfig = () =>
  useOnbMutation((v: { type: string; applicable: boolean; amount: number | null; policy: string; gst?: { rate: number; inclusive: boolean; sac: string } | null }) =>
    rpc<void>("onboarding_set_fee_config", {
      p_type: v.type, p_applicable: v.applicable, p_amount: v.amount, p_policy: v.policy,
      // GST choices are sent only when GST is switched on, so the plain fee keeps working before the database update.
      ...(v.gst ? { p_gst_applicable: true, p_gst_rate: v.gst.rate, p_gst_inclusive: v.gst.inclusive, p_sac: v.gst.sac } : {}),
    }));

export const useVerifyCheck = () =>
  useOnbMutation((v: { checkId: string; status: string; remarks?: string; value?: string }) =>
    rpc<void>("onboarding_verify_check", {
      p_check: v.checkId, p_status: v.status, p_remarks: v.remarks ?? null, p_value: v.value ?? null,
    }));

export const useSetDocStatus = () =>
  useOnbMutation((v: { docId: string; status: string; remarks?: string }) =>
    rpc<void>("onboarding_set_document_status", {
      p_doc: v.docId, p_status: v.status, p_remarks: v.remarks ?? null,
    }));

export const useRequestClarification = () =>
  useOnbMutation((v: { id: string; note: string }) =>
    rpc<void>("onboarding_request_clarification", { p_id: v.id, p_note: v.note }));

export const useAssignReviewer = () =>
  useOnbMutation((v: { id: string; userId: string | null; reason: string }) =>
    rpc<void>("onboarding_assign_reviewer", { p_id: v.id, p_user: v.userId, p_reason: v.reason }));

export const useHigherReview = () =>
  useOnbMutation((v: { id: string; decision: string; remarks: string }) =>
    rpc<void>("onboarding_higher_review", { p_id: v.id, p_decision: v.decision, p_remarks: v.remarks }));

export const useAdminReview = () =>
  useOnbMutation((v: { id: string; action: "forward" | "return" | "hold"; remarks?: string; returnStage?: string }) =>
    rpc<void>("onboarding_admin_review", {
      p_id: v.id, p_action: v.action, p_remarks: v.remarks ?? null, p_return_stage: v.returnStage ?? null,
    }));

export const useResumeApp = () =>
  useOnbMutation((v: { id: string; remarks?: string }) =>
    rpc<void>("onboarding_resume", { p_id: v.id, p_remarks: v.remarks ?? null }));

export const useFinalDecision = () =>
  useOnbMutation((v: {
    id: string; decision: string; remarks: string; role?: string; territory?: string; orgUnitId?: string | null;
    reportingManager?: string | null; commissionTerms?: string; agreementVersion?: string;
  }) =>
    rpc<void>("onboarding_final_decision", {
      p_id: v.id, p_decision: v.decision, p_remarks: v.remarks, p_role: v.role ?? null,
      p_territory: v.territory ?? null, p_org_unit: v.orgUnitId ?? null,
      p_reporting_manager: v.reportingManager ?? null,
      p_commission_terms: v.commissionTerms ?? null, p_agreement_version: v.agreementVersion ?? null,
    }));

export const useIssueAgreement = () =>
  useOnbMutation((v: { id: string; deadline?: string }) =>
    rpc<void>("onboarding_issue_agreement", { p_id: v.id, p_deadline: v.deadline || null }));

export const useSignAgreement = () =>
  useOnbMutation((v: { id: string; typedName: string }) =>
    rpc<void>("onboarding_sign_agreement", { p_id: v.id, p_typed_name: v.typedName }));

export const useMarkAgreementSigned = () =>
  useOnbMutation((v: { id: string; remarks?: string }) =>
    rpc<void>("onboarding_mark_agreement_signed", { p_id: v.id, p_remarks: v.remarks ?? null }));

export const useJoiningItem = () =>
  useOnbMutation((v: { id: string; item: string; done: boolean }) =>
    rpc<void>("onboarding_joining_item", { p_id: v.id, p_item: v.item, p_done: v.done }));

export const useCompleteJoining = () =>
  useOnbMutation((v: { id: string }) => rpc<void>("onboarding_complete_joining", { p_id: v.id }));

export const useActivatePartner = () =>
  useOnbMutation((v: { id: string }) => rpc<string>("onboarding_activate", { p_id: v.id }));
