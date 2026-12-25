/**
 * What an administrator needs to see and change on one partner: the full record, the application and its
 * documents, the commission terms agreed with that partner, and the login. Every write is checked again by
 * the database (partners.edit, onboarding.*, financials.edit, users.edit), so these hooks are a convenience.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";
import { assertUpdated } from "@/data/client.ts";
import { useAuthContext } from "@/hooks/use-iam.ts";
import { useMyCompanyId } from "@/data/org.ts";

export type PartnerFull = {
  id: string; user_id: string | null; partner_code: string; full_name: string; business_name: string | null;
  phone: string; alternate_phone: string | null; email: string | null; pan: string | null; gstin: string | null;
  address_line1: string | null; address_line2: string | null; pincode: string | null;
  state_id: string | null; district_id: string | null; city_id: string | null;
  status: string; tier: string; category_id: string | null; relationship_manager_id: string | null;
  parent_partner_id: string | null; onboarded_on: string | null; activated_on: string | null;
  suspended_on: string | null; suspension_reason: string | null;
  business_vintage_months: number | null; employee_count: number | null; annual_business_volume: number | null;
  created_at: string;
  partner_categories: { code: string; name: string } | null;
  login: { id: string; email: string | null; status: string; last_login_at: string | null } | null;
  rm_name: string | null;
  parent: { full_name: string; partner_code: string } | null;
};

const FULL = `*,
  partner_categories(code,name),
  login:users!partners_user_id_fkey(id,email,status,last_login_at),
  rm:employees!partners_relationship_manager_id_fkey(users!employees_user_id_fkey(full_name)),
  parent:partners!parent_partner_id(full_name,partner_code)`;

export function usePartnerFull(id: string | null) {
  return useQuery({
    queryKey: ["partners", "full", id],
    enabled: isSupabaseConfigured && !!id,
    queryFn: async (): Promise<PartnerFull> => {
      const { data, error } = await requireSupabase().from("partners").select(FULL).eq("id", id!).single();
      if (error) throw toAppError(error);
      const r = data as any;
      return { ...r, login: r.login ?? null, rm_name: r.rm?.users?.full_name ?? null, parent: r.parent ?? null } as PartnerFull;
    },
  });
}

export type PartnerPatch = Partial<Pick<PartnerFull,
  "full_name" | "business_name" | "phone" | "alternate_phone" | "email" | "pan" | "gstin" | "address_line1" | "address_line2" |
  "pincode" | "state_id" | "district_id" | "city_id" | "tier" | "category_id" | "relationship_manager_id" | "parent_partner_id" |
  "business_vintage_months" | "employee_count" | "annual_business_volume">>;

export function useUpdatePartnerFields() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: PartnerPatch }) => {
      const { data, error } = await requireSupabase().from("partners").update(patch).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data as unknown[] | null, "this partner");
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["partners"] }); },
  });
}

// ── the partner's application (and its documents) ────────────────────────────
export type PartnerApplication = {
  id: string; registration_id: string; stage: string; decision: string; partner_type: string;
  fee_applicable: boolean; fee_status: string; submitted_at: string | null; applicant_user_id: string;
};

export function usePartnerApplication(partnerId: string | null, userId: string | null) {
  return useQuery({
    queryKey: ["partners", "application", partnerId, userId],
    enabled: isSupabaseConfigured && !!partnerId,
    queryFn: async (): Promise<PartnerApplication | null> => {
      const filter = userId ? `partner_id.eq.${partnerId},applicant_user_id.eq.${userId}` : `partner_id.eq.${partnerId}`;
      const { data, error } = await requireSupabase().from("onboarding_applications")
        .select("id,registration_id,stage,decision,partner_type,fee_applicable,fee_status,submitted_at,applicant_user_id")
        .or(filter).order("created_at", { ascending: false }).limit(1);
      if (error) return null; // the person may not be allowed to see applications
      return ((data ?? [])[0] as PartnerApplication) ?? null;
    },
  });
}

/** Add or replace a document on the partner's application, on behalf of the partner. */
export function useAdminSaveDoc() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { appId: string; docType: string; file: File }) => {
      if (v.file.size > 15 * 1024 * 1024) throw toAppError(new Error("The file is larger than 15 MB."));
      if (!["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(v.file.type)) {
        throw toAppError(new Error("Only PDF, JPG, PNG or WebP files can be added."));
      }
      const sb = requireSupabase();
      const { data: sess } = await sb.auth.getSession();
      const uid = sess.session?.user.id;
      if (!uid) throw toAppError(new Error("Your session has expired. Sign in again."));
      const path = `${uid}/${v.appId}/${v.docType}-${Date.now()}-${v.file.name.replace(/[^\w.-]/g, "_")}`;
      const up = await sb.storage.from("onboarding-documents").upload(path, v.file, { contentType: v.file.type, upsert: false });
      if (up.error) throw toAppError(up.error);
      const { error } = await sb.rpc("admin_partner_doc_add", {
        p_app: v.appId, p_doc_type: v.docType, p_file_name: v.file.name, p_object_path: path, p_size: v.file.size, p_mime: v.file.type,
      });
      if (error) {
        await sb.storage.from("onboarding-documents").remove([path]);
        throw toAppError(error);
      }
    },
    onSuccess: () => { void qc.invalidateQueries(); },
  });
}

export function useAdminDeleteDoc() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (docId: string) => {
      const { error } = await requireSupabase().rpc("admin_partner_doc_delete", { p_doc: docId });
      if (error) throw toAppError(error);
    },
    onSuccess: () => { void qc.invalidateQueries(); },
  });
}

// ── commission terms agreed with this partner ────────────────────────────────
export type PartnerTerm = {
  id: string; rate_percent: number | null; effective_from: string; effective_to: string | null; is_active: boolean;
  approval_status: string; product_id: string | null; lender_id: string | null;
  products: { name: string } | null; lenders: { name: string } | null;
};

export function usePartnerTerms(partnerId: string | null, enabled = true) {
  return useQuery({
    queryKey: ["partners", "terms", partnerId],
    enabled: isSupabaseConfigured && !!partnerId && enabled,
    queryFn: async (): Promise<PartnerTerm[]> => {
      const { data, error } = await requireSupabase().from("commission_rules")
        .select("id,rate_percent,effective_from,effective_to,is_active,approval_status,product_id,lender_id,products(name),lenders(name)")
        .eq("partner_id", partnerId!).eq("rule_kind", "partner_payable")
        .order("effective_from", { ascending: false });
      if (error) throw toAppError(error);
      return (data ?? []) as unknown as PartnerTerm[];
    },
  });
}

export function usePartnerEarnings(partnerId: string | null, enabled = true) {
  return useQuery({
    queryKey: ["partners", "earnings", partnerId],
    enabled: isSupabaseConfigured && !!partnerId && enabled,
    queryFn: async () => {
      const { data, error } = await requireSupabase().from("commission_earnings").select("net_amount,status").eq("partner_id", partnerId!);
      if (error) return { total: 0, count: 0 };
      const rows = (data ?? []) as { net_amount: number | null }[];
      return { total: rows.reduce((a, r) => a + Number(r.net_amount ?? 0), 0), count: rows.length };
    },
  });
}

const dayBefore = (d: string) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); };
const today = () => new Date().toISOString().slice(0, 10);

export type NewTerm = { productId: string | null; lenderId: string | null; rate: number; from: string; to: string | null };

/** Writes go through commission_rules; each change is a NEW term so past loans keep the rate that applied to them. */
export function usePartnerTermActions(partnerId: string) {
  const qc = useQueryClient();
  const companyId = useMyCompanyId().data ?? null;
  const userId = useAuthContext()?.user.id ?? null;
  const done = () => { void qc.invalidateQueries({ queryKey: ["partners", "terms", partnerId] }); };

  const insertTerm = async (t: NewTerm) => {
    const { error } = await requireSupabase().from("commission_rules").insert({
      company_id: companyId, code: `PTR-${Date.now().toString(36).toUpperCase()}`, name: "Partner commission", rule_kind: "partner_payable",
      calc_type: "percentage", partner_id: partnerId, product_id: t.productId, lender_id: t.lenderId, rate_percent: t.rate,
      effective_from: t.from, effective_to: t.to, created_by: userId,
    });
    if (error) throw toAppError(error);
  };

  const add = useMutation({ mutationFn: insertTerm, onSuccess: done });

  const changeRate = useMutation({
    mutationFn: async (v: { old: PartnerTerm; rate: number; from: string }) => {
      if (v.from <= v.old.effective_from) throw toAppError(new Error("The new rate must start after the current one started."));
      const sb = requireSupabase();
      const ended = await sb.from("commission_rules").update({ effective_to: dayBefore(v.from) }).eq("id", v.old.id).select("id");
      if (ended.error) throw toAppError(ended.error);
      assertUpdated(ended.data as unknown[] | null, "this commission term");
      await insertTerm({ productId: v.old.product_id, lenderId: v.old.lender_id, rate: v.rate, from: v.from, to: null });
    },
    onSuccess: done,
  });

  const end = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await requireSupabase().from("commission_rules").update({ is_active: false, effective_to: today() }).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data as unknown[] | null, "this commission term");
    },
    onSuccess: done,
  });

  const approve = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await requireSupabase().from("commission_rules")
        .update({ approval_status: "approved", approved_by: userId, approved_at: new Date().toISOString() }).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data as unknown[] | null, "this commission term");
    },
    onSuccess: done,
  });

  return { add, changeRate, end, approve };
}

// ── login ID and password ────────────────────────────────────────────────────
export function useSetCredentials() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { userId: string; email?: string; password?: string; forceChange: boolean }) => {
      const { error } = await requireSupabase().rpc("admin_set_user_credentials", {
        p_user_id: v.userId, p_email: v.email || null, p_password: v.password || null, p_force_change: v.forceChange,
      });
      if (error) {
        if (error.code === "PGRST202" || /Could not find the function/i.test(error.message ?? "")) {
          throw toAppError(new Error("This needs the database update 15-ADMIN-TOOLS.sql. Ask the person who runs the database."));
        }
        throw toAppError(error);
      }
    },
    onSuccess: () => { void qc.invalidateQueries(); },
  });
}
