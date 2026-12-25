/**
 * Banking desk actions — the write side of the banking queues.
 *
 * The queues (`banking_queue()`, `banking_dashboard()`) were wired in an earlier
 * phase and the SECURITY DEFINER functions behind these actions have been built
 * and tested since migration 0035, but no screen ever called them: Eligible Files,
 * Approval Workflow and Disbursement were read-only lists, so a file could not
 * actually be sent to a bank, moved between the bank's stages, recorded as
 * sanctioned, or recorded as disbursed from the software.
 *
 * Every rule (who may act, which stage a file must be in, no disbursement before
 * the customer accepts the sanction, no disbursing more than was sanctioned) is
 * enforced by those functions; the dialogs only collect and pre-check the input.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { rpc } from "@/data/client.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";
import { QK } from "@/realtime/registry.ts";

export const BANK_STATUSES: { value: string; label: string; hint: string }[] = [
  { value: "logged_in", label: "Logged in", hint: "Application accepted on the lender's portal" },
  { value: "initial_scrutiny", label: "Initial scrutiny", hint: "Lender RM is checking documents" },
  { value: "under_credit", label: "Under credit assessment", hint: "With the lender's credit team" },
  { value: "legal_review", label: "Legal review", hint: "Title and documents with the lender's legal team" },
  { value: "technical_review", label: "Technical review", hint: "Property inspection / valuation" },
  { value: "approval_committee", label: "Approval committee", hint: "Awaiting the lender's credit authority" },
  { value: "sanctioned", label: "Sanctioned", hint: "Sanction letter received — record the terms" },
  { value: "rejected", label: "Rejected by lender", hint: "A reason is required" },
  { value: "withdrawn", label: "Withdrawn", hint: "Customer or Borofirst withdrew the application" },
  { value: "expired", label: "Expired", hint: "The lender's approval lapsed" },
];

const refresh = (qc: ReturnType<typeof useQueryClient>) => {
  for (const k of [QK.bankingQueue, QK.applications, QK.dashboard, QK.timeline, ["banking"]] as const) {
    void qc.invalidateQueries({ queryKey: k });
  }
};

// ── Submit to lender ─────────────────────────────────────────────────────────

export function useSubmitToLender() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: {
      applicationId: string; lenderId: string; loginReference: string;
      amount: number | null; tenureMonths: number | null; notes: string | null; loginMode: string;
    }) => {
      // Record the choice on the application first (and on Credit's recommendation, when there is one) …
      await rpc("select_lender", { p_application_id: v.applicationId, p_lender_id: v.lenderId, p_notes: v.notes });
      // … then the actual login. The function insists the file is login-ready.
      const loginId = await rpc<string>("submit_to_lender", {
        p_application_id: v.applicationId, p_lender_id: v.lenderId, p_login_reference: v.loginReference,
        p_submitted_amount: v.amount, p_submitted_tenure_months: v.tenureMonths, p_notes: v.notes,
      });
      // How it went to the bank. The login itself is already recorded, so a
      // failure here (older database) must not be reported as a failed submission.
      await (requireSupabase() as unknown as { from: (t: string) => { update: (v: object) => { eq: (c: string, v: string) => PromiseLike<unknown> } } })
        .from("bank_logins").update({ login_mode: v.loginMode }).eq("id", loginId);
      return loginId;
    },
    onSuccess: () => refresh(qc),
  });
}

// ── Bank login (stage) ───────────────────────────────────────────────────────

export type BankLogin = {
  id: string;
  application_id: string;
  lender_id: string;
  status: string;
  login_reference: string | null;
  submitted_amount: number | null;
  submitted_tenure_months: number | null;
};

export function useBankLogin(applicationId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["banking", "login", applicationId],
    enabled: isSupabaseConfigured && !!applicationId && enabled,
    queryFn: async (): Promise<BankLogin | null> => {
      const { data, error } = await requireSupabase()
        .from("bank_logins")
        .select("id,application_id,lender_id,status,login_reference,submitted_amount,submitted_tenure_months")
        .eq("application_id", applicationId!).is("deleted_at", null)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw toAppError(error);
      return (data as unknown as BankLogin) ?? null;
    },
  });
}

export function useRecordBankStage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { bankLoginId: string; status: string; remarks: string | null }) =>
      rpc("record_bank_stage", { p_bank_login_id: v.bankLoginId, p_status: v.status, p_remarks: v.remarks }),
    onSuccess: () => refresh(qc),
  });
}

export function useRecordSanction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: {
      bankLoginId: string; amount: number; tenureMonths: number; rate: number; sanctionedOn: string;
      validUntil: string | null; reference: string | null; fee: number | null; rateType: string;
    }) =>
      rpc("record_sanction", {
        p_bank_login_id: v.bankLoginId, p_sanctioned_amount: v.amount, p_tenure_months: v.tenureMonths,
        p_interest_rate: v.rate, p_sanctioned_on: v.sanctionedOn, p_valid_until: v.validUntil,
        p_sanction_reference: v.reference, p_processing_fee: v.fee, p_rate_type: v.rateType,
      }),
    onSuccess: () => refresh(qc),
  });
}

// ── Sanction → disbursement ──────────────────────────────────────────────────

export type SanctionInfo = {
  id: string;
  sanction_reference: string | null;
  sanctioned_amount: number;
  valid_until: string | null;
  accepted_by_customer: boolean;
  is_expired: boolean | null;
  disbursed_so_far: number;
};

export function useSanction(applicationId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["banking", "sanction", applicationId],
    enabled: isSupabaseConfigured && !!applicationId && enabled,
    queryFn: async (): Promise<SanctionInfo | null> => {
      const sb = requireSupabase();
      const { data, error } = await sb
        .from("sanctions")
        .select("id,sanction_reference,sanctioned_amount,valid_until,accepted_by_customer,is_expired")
        .eq("application_id", applicationId!).is("deleted_at", null)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw toAppError(error);
      if (!data) return null;
      const s = data as unknown as Omit<SanctionInfo, "disbursed_so_far">;
      const d = await sb.from("disbursements").select("amount").eq("sanction_id", s.id);
      if (d.error) throw toAppError(d.error);
      const sum = ((d.data ?? []) as Array<{ amount: number }>).reduce((a, r) => a + Number(r.amount), 0);
      return { ...s, sanctioned_amount: Number(s.sanctioned_amount), disbursed_so_far: sum };
    },
  });
}

/** Where the application sits in the loan workflow — gates the disbursement form. */
export const DISBURSEMENT_PATH: { stage: string; label: string; who: string }[] = [
  { stage: "sanction_accepted", label: "Sanction accepted by the customer", who: "Banking records it" },
  { stage: "documentation_pending", label: "Documentation in progress", who: "Operations — original documents, mortgage, insurance, NACH" },
  { stage: "documentation_complete", label: "Documentation complete", who: "Operations" },
  { stage: "disbursement_initiated", label: "Disbursement approved & initiated", who: "Banking" },
];
const NEXT: Record<string, string> = {
  sanction_accepted: "documentation_pending", documentation_pending: "documentation_complete", documentation_complete: "disbursement_initiated",
};
export const nextDisbursementStage = (stage: string | null | undefined) => (stage ? NEXT[stage] ?? null : null);

export function useWorkflowState(applicationId: string | undefined) {
  return useQuery({
    queryKey: ["banking", "workflow", applicationId],
    enabled: isSupabaseConfigured && !!applicationId,
    queryFn: async () => {
      const sb = requireSupabase();
      const [a, w] = await Promise.all([
        sb.from("applications").select("stage").eq("id", applicationId!).maybeSingle(),
        sb.from("workflow_instances").select("id").eq("entity_type", "application").eq("entity_id", applicationId!).eq("status", "active").maybeSingle(),
      ]);
      if (a.error) throw toAppError(a.error);
      if (w.error) throw toAppError(w.error);
      return { stage: (a.data as { stage: string } | null)?.stage ?? null, instanceId: (w.data as { id: string } | null)?.id ?? null };
    },
  });
}

export function useAdvanceStage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { instanceId: string; toStage: string; notes: string | null }) =>
      rpc("advance_workflow", { p_instance_id: v.instanceId, p_to_stage_code: v.toStage, p_action: "forward", p_notes: v.notes, p_context_patch: null }),
    onSuccess: () => { refresh(qc); void qc.invalidateQueries({ queryKey: ["banking"] }); },
  });
}

export function useAcceptSanction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { sanctionId: string; notes: string | null }) =>
      rpc("accept_sanction", { p_sanction_id: v.sanctionId, p_notes: v.notes }),
    onSuccess: () => { refresh(qc); void qc.invalidateQueries({ queryKey: ["banking"] }); },
  });
}

export function useRecordDisbursement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: {
      sanctionId: string; amount: number; disbursedOn: string; utr: string; type: string; beneficiary: string | null;
    }) =>
      rpc("record_disbursement", {
        p_sanction_id: v.sanctionId, p_amount: v.amount, p_disbursed_on: v.disbursedOn,
        p_utr_reference: v.utr, p_disbursement_type: v.type, p_beneficiary_name: v.beneficiary,
      }),
    onSuccess: () => { refresh(qc); void qc.invalidateQueries({ queryKey: ["banking", "sanction"] }); void qc.invalidateQueries({ queryKey: QK.reports }); },
  });
}
