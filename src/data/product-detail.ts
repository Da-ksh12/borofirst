/**
 * Everything that makes up one product beyond its name: lending conditions,
 * required documents and commission terms. Bank-wise rates live in
 * `lender_products` (see data/lenders.ts).
 *
 * Product-level rules and documents are the rows with no lender set.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";

const db = () => requireSupabase() as any;
const must = <T,>(r: { data: T; error: any }): T => {
  if (r.error) throw toAppError(r.error);
  return r.data;
};

// ── Conditions ───────────────────────────────────────────────────────────────

export type Conditions = {
  minAge: string; maxAge: string; minIncome: string; minCibil: string; maxLtv: string;
};
export const NO_CONDITIONS: Conditions = { minAge: "", maxAge: "", minIncome: "", minCibil: "", maxLtv: "" };

export type WrittenCondition = { id?: string; text: string; must: boolean };

const PARAMS = [
  { code: "AGE", name: "Applicant age", data_type: "numeric", unit: "years" },
  { code: "MONTHLY_INCOME", name: "Monthly income", data_type: "numeric", unit: "INR" },
  { code: "CIBIL_SCORE", name: "CIBIL score", data_type: "numeric", unit: "score" },
  { code: "LTV_PERCENT", name: "Loan to value", data_type: "numeric", unit: "percent" },
  { code: "WRITTEN_CONDITION", name: "Written condition", data_type: "text", unit: null },
] as const;
type ParamCode = (typeof PARAMS)[number]["code"];

/** The parameter ids, creating any that do not exist yet. */
async function parameterIds(): Promise<Record<ParamCode, string>> {
  const codes = PARAMS.map((p) => p.code);
  let rows = must<any[]>(await db().from("eligibility_parameters").select("id,code").in("code", codes));
  const missing = PARAMS.filter((p) => !rows.some((r) => r.code === p.code));
  if (missing.length) {
    const added = must<any[]>(await db().from("eligibility_parameters").insert(missing).select("id,code"));
    rows = [...rows, ...added];
  }
  return Object.fromEntries(rows.map((r) => [r.code, r.id])) as Record<ParamCode, string>;
}

export function useProductConditions(productId: string) {
  return useQuery({
    queryKey: ["product", productId, "conditions"],
    queryFn: async () => {
      const rows = must<any[]>(await db().from("eligibility_rules")
        .select("id,operator,value_numeric_min,value_numeric_max,value_text,severity,created_at,eligibility_parameters(code)")
        .eq("product_id", productId).is("lender_id", null).eq("is_active", true).order("created_at"));
      const values: Conditions = { ...NO_CONDITIONS };
      const written: WrittenCondition[] = [];
      const str = (v: unknown) => (v == null ? "" : String(Number(v)));
      for (const r of rows) {
        const code = r.eligibility_parameters?.code as ParamCode | undefined;
        if (code === "AGE") {
          values.minAge = str(r.value_numeric_min);
          values.maxAge = str(r.value_numeric_max);
        } else if (code === "MONTHLY_INCOME") values.minIncome = str(r.value_numeric_min);
        else if (code === "CIBIL_SCORE") values.minCibil = str(r.value_numeric_min);
        else if (code === "LTV_PERCENT") values.maxLtv = str(r.value_numeric_max);
        else if (code === "WRITTEN_CONDITION") written.push({ id: r.id, text: r.value_text ?? "", must: r.severity === "hard" });
      }
      return { values, written };
    },
  });
}

export function conditionErrors(c: Conditions): Partial<Record<keyof Conditions, string>> {
  const e: Partial<Record<keyof Conditions, string>> = {};
  const check = (k: keyof Conditions, min: number, max: number, what: string) => {
    if (!c[k].trim()) return;
    const n = Number(c[k]);
    if (!Number.isFinite(n) || n < min || n > max) e[k] = what;
  };
  check("minAge", 18, 100, "Age must be between 18 and 100");
  check("maxAge", 18, 100, "Age must be between 18 and 100");
  check("minIncome", 0, 1e12, "Enter an amount");
  check("minCibil", 300, 900, "CIBIL is between 300 and 900");
  check("maxLtv", 1, 100, "Enter a percentage up to 100");
  if (!e.minAge && !e.maxAge && c.minAge && c.maxAge && Number(c.maxAge) < Number(c.minAge)) e.maxAge = "Must not be below the minimum age";
  return e;
}

export async function saveConditions(productId: string, c: Conditions, written: WrittenCondition[], userId: string) {
  const ids = await parameterIds();
  const n = (s: string) => (s.trim() ? Number(s) : null);
  const base = { product_id: productId, created_by: userId };
  const rows: any[] = [];
  const age = [n(c.minAge), n(c.maxAge)] as const;
  if (age[0] != null || age[1] != null) {
    rows.push({ ...base, parameter_id: ids.AGE, operator: age[0] != null && age[1] != null ? "between" : age[0] != null ? "gte" : "lte", value_numeric_min: age[0], value_numeric_max: age[1] });
  }
  if (n(c.minIncome) != null) rows.push({ ...base, parameter_id: ids.MONTHLY_INCOME, operator: "gte", value_numeric_min: n(c.minIncome) });
  if (n(c.minCibil) != null) rows.push({ ...base, parameter_id: ids.CIBIL_SCORE, operator: "gte", value_numeric_min: n(c.minCibil) });
  if (n(c.maxLtv) != null) rows.push({ ...base, parameter_id: ids.LTV_PERCENT, operator: "lte", value_numeric_max: n(c.maxLtv) });
  for (const w of written) {
    if (w.text.trim()) rows.push({ ...base, parameter_id: ids.WRITTEN_CONDITION, operator: "exists", value_text: w.text.trim(), severity: w.must ? "hard" : "soft" });
  }
  // Add the new set first, then retire the old one, so a failure never leaves
  // the product without its conditions.
  const old = must<any[]>(await db().from("eligibility_rules").select("id").eq("product_id", productId).is("lender_id", null).eq("is_active", true)
    .in("parameter_id", Object.values(ids)));
  if (rows.length) {
    const r = await db().from("eligibility_rules").insert(rows.map((x) => ({ severity: "hard", value_numeric_min: null, value_numeric_max: null, value_text: null, ...x })));
    if (r.error) throw toAppError(r.error);
  }
  if (old.length) {
    const r = await db().from("eligibility_rules").delete().in("id", old.map((o) => o.id));
    if (r.error) throw toAppError(r.error);
  }
}

// ── Documents ────────────────────────────────────────────────────────────────

export type DocumentType = { id: string; code: string; name: string };
export type ProductDocument = { id: string; document_type_id: string; name: string; is_mandatory: boolean };

export function useDocumentTypes() {
  return useQuery({
    queryKey: ["document-types"],
    staleTime: 5 * 60_000,
    queryFn: async () => must<DocumentType[]>(await db().from("document_types").select("id,code,name").order("name")),
  });
}

export function useProductDocuments(productId: string) {
  return useQuery({
    queryKey: ["product", productId, "documents"],
    queryFn: async (): Promise<ProductDocument[]> => {
      const rows = must<any[]>(await db().from("document_requirements")
        .select("id,document_type_id,is_mandatory,document_types(name)")
        .eq("product_id", productId).is("lender_id", null).eq("is_active", true));
      return rows.map((r) => ({ id: r.id, document_type_id: r.document_type_id, name: r.document_types?.name ?? "—", is_mandatory: r.is_mandatory }))
        .sort((a, b) => Number(b.is_mandatory) - Number(a.is_mandatory) || a.name.localeCompare(b.name));
    },
  });
}

/** `chosen`: document type id → required (true) or optional (false). */
export async function saveDocuments(productId: string, chosen: Record<string, boolean>, userId: string) {
  const old = must<any[]>(await db().from("document_requirements").select("id,document_type_id,is_mandatory")
    .eq("product_id", productId).is("lender_id", null).eq("is_active", true));
  const remove = old.filter((o) => !(o.document_type_id in chosen)).map((o) => o.id);
  const add = Object.entries(chosen).filter(([id]) => !old.some((o) => o.document_type_id === id))
    .map(([document_type_id, is_mandatory]) => ({ document_type_id, is_mandatory, product_id: productId, created_by: userId }));
  const change = old.filter((o) => o.document_type_id in chosen && chosen[o.document_type_id] !== o.is_mandatory);
  if (add.length) {
    const r = await db().from("document_requirements").insert(add);
    if (r.error) throw toAppError(r.error);
  }
  for (const o of change) {
    const r = await db().from("document_requirements").update({ is_mandatory: chosen[o.document_type_id], updated_by: userId }).eq("id", o.id);
    if (r.error) throw toAppError(r.error);
  }
  if (remove.length) {
    // Retired rather than deleted: past application checklists point at them.
    const r = await db().from("document_requirements").update({ is_active: false, updated_by: userId }).in("id", remove);
    if (r.error) throw toAppError(r.error);
  }
}

// ── Commission ───────────────────────────────────────────────────────────────

export type CommissionKind = "lender_receivable" | "partner_payable" | "employee_incentive";
export const COMMISSION_KINDS: { value: CommissionKind; label: string }[] = [
  { value: "lender_receivable", label: "Bank pays Borofirst" },
  { value: "partner_payable", label: "Borofirst pays partner" },
  { value: "employee_incentive", label: "Employee incentive" },
];

export type CommissionTerm = {
  id: string; rule_kind: CommissionKind; lender_id: string | null; lender_name: string | null;
  calc_type: string; rate_percent: number | null; fixed_amount: number | null;
  effective_from: string; approval_status: string; is_active: boolean; category_wide: boolean;
};

export function useProductCommission(productId: string, categoryId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["product", productId, "commission"],
    enabled: enabled && !!categoryId,
    queryFn: async (): Promise<CommissionTerm[]> => {
      const rows = must<any[]>(await db().from("commission_rules")
        .select("id,rule_kind,lender_id,calc_type,rate_percent,fixed_amount,effective_from,approval_status,is_active,product_id,lenders(name)")
        .or(`product_id.eq.${productId},product_category_id.eq.${categoryId}`)
        .eq("is_active", true).order("effective_from", { ascending: false }));
      return rows.map((r) => ({ ...r, lender_name: r.lenders?.name ?? null, category_wide: !r.product_id }));
    },
  });
}

export type NewCommissionTerm = {
  productId: string; productCode: string; productName: string; companyId: string; userId: string;
  kind: CommissionKind; lenderId: string | null; ratePercent: number | null; fixedAmount: number | null; from: string;
};

export async function addCommissionTerm(t: NewCommissionTerm) {
  const suffix = Date.now().toString(36).toUpperCase().slice(-5) + Math.floor(Math.random() * 36).toString(36).toUpperCase();
  const r = await db().from("commission_rules").insert({
    company_id: t.companyId,
    code: `${t.productCode}-${t.kind.slice(0, 3).toUpperCase()}-${suffix}`,
    name: `${t.productName} — ${COMMISSION_KINDS.find((k) => k.value === t.kind)!.label}`,
    rule_kind: t.kind,
    product_id: t.productId,
    lender_id: t.lenderId,
    calc_type: t.ratePercent != null ? "percentage" : "fixed",
    rate_percent: t.ratePercent,
    fixed_amount: t.fixedAmount,
    effective_from: t.from,
    created_by: t.userId,
  });
  if (r.error) throw toAppError(r.error);
}

export function useCommissionActions(productId: string) {
  const qc = useQueryClient();
  const done = () => void qc.invalidateQueries({ queryKey: ["product", productId, "commission"] });
  const approve = useMutation({
    mutationFn: async ({ id, userId }: { id: string; userId: string }) => {
      const rows = must<any[]>(await db().from("commission_rules")
        .update({ approval_status: "approved", approved_by: userId, approved_at: new Date().toISOString() }).eq("id", id).select("id"));
      if (!rows.length) throw new Error("You don't have permission to approve commission terms.");
    },
    onSuccess: done,
  });
  const retire = useMutation({
    mutationFn: async (id: string) => {
      const rows = must<any[]>(await db().from("commission_rules").update({ is_active: false }).eq("id", id).select("id"));
      if (!rows.length) throw new Error("You don't have permission to remove commission terms.");
    },
    onSuccess: done,
  });
  return { approve, retire, done };
}

// ── Process ──────────────────────────────────────────────────────────────────

export type Flow = { id: string; name: string; stages: { name: string; sequence: number; sla_hours: number | null }[] };

export function useLoanWorkflows() {
  return useQuery({
    queryKey: ["loan-workflows"],
    queryFn: async (): Promise<Flow[]> => {
      const rows = must<any[]>(await db().from("workflow_definitions")
        .select("id,name,workflow_stages(name,sequence,sla_hours)")
        .eq("entity_type", "application").eq("is_current", true).order("name"));
      return rows.map((r) => ({ id: r.id, name: r.name, stages: [...(r.workflow_stages ?? [])].sort((a: any, b: any) => a.sequence - b.sequence) }));
    },
  });
}

/** Approve through the database function (Head of Credit), or directly for administrators. */
export async function approveProduct(productId: string, userId: string) {
  const rpc = await db().rpc("approve_product", { p_product_id: productId });
  if (!rpc.error) return;
  if (rpc.error.code !== "PGRST202" && rpc.error.code !== "42883") throw toAppError(rpc.error);
  const rows = must<any[]>(await db().from("products")
    .update({ is_approved: true, approved_by: userId, approved_at: new Date().toISOString() }).eq("id", productId).select("id"));
  if (!rows.length) throw new Error("You don't have permission to approve products.");
}
