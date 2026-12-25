/**
 * Bank & Lender master — lenders, their contacts, product policies, city
 * coverage and payout terms.
 *
 * The tables (`lenders`, `lender_contacts`, `lender_products`, `lender_coverage`)
 * have existed since the first schema, with read open to every signed-in user
 * (reference data) and write limited to Super Admin / `settings.configure`
 * (0083 widens it to `banking.edit`). Until this module no screen read or wrote
 * them — the Loan Applications filter was the only consumer — so a lender could
 * only be created by editing the database by hand.
 *
 * Source documents: Phase 7 "Lender Master" (basic details, relationship
 * contacts, policy details, commercial details) and the sidebar PDF's
 * "Financial Support → Banks and Lenders" (Bank Master, Bank Employee Master,
 * Product Master, Payout structure, Legal Documents).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { AppError, toAppError } from "@/lib/errors.ts";
import { assertUpdated, rpc } from "@/data/client.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";

// ── Reference lists ──────────────────────────────────────────────────────────

export type LenderType = "bank" | "hfc" | "nbfc" | "insurance" | "fintech";

export const LENDER_TYPES: { value: LenderType; label: string; short: string }[] = [
  { value: "bank", label: "Bank", short: "Bank" },
  { value: "hfc", label: "Housing Finance Company (HFC)", short: "HFC" },
  { value: "nbfc", label: "NBFC", short: "NBFC" },
  { value: "insurance", label: "Insurance Company", short: "Insurer" },
  { value: "fintech", label: "Fintech / Digital Lender", short: "Fintech" },
];
export const lenderTypeLabel = (t: string) => LENDER_TYPES.find((x) => x.value === t)?.short ?? t;

/** Relationship roles from Phase 7 → Lender Master → Relationship Details. */
export const CONTACT_ROLES: { value: string; label: string }[] = [
  { value: "national_rm", label: "National RM" },
  { value: "regional_rm", label: "Regional RM" },
  { value: "local_rm", label: "Local / Branch RM" },
  { value: "credit", label: "Credit team" },
  { value: "operations", label: "Operations / Disbursement" },
  { value: "legal", label: "Legal team" },
  { value: "technical", label: "Technical / Valuation" },
  { value: "payout", label: "Payout / Accounts" },
  { value: "escalation", label: "Escalation contact" },
  { value: "other", label: "Other" },
];
export const contactRoleLabel = (r: string) => CONTACT_ROLES.find((x) => x.value === r)?.label ?? r;

export const ESCALATION_LEVELS = [
  { value: 1, label: "Level 1 — first contact" },
  { value: 2, label: "Level 2" },
  { value: 3, label: "Level 3" },
  { value: 4, label: "Level 4" },
  { value: 5, label: "Level 5 — top escalation" },
];

// ── Agreement validity ───────────────────────────────────────────────────────

export type AgreementState = "none" | "valid" | "expiring" | "expired";

export function agreementState(validTill: string | null, today = new Date()): { state: AgreementState; days: number | null } {
  if (!validTill) return { state: "none", days: null };
  const end = new Date(validTill + "T23:59:59");
  const days = Math.ceil((end.getTime() - today.getTime()) / 86_400_000);
  if (days < 0) return { state: "expired", days };
  if (days <= 60) return { state: "expiring", days };
  return { state: "valid", days };
}

// ── Lenders ──────────────────────────────────────────────────────────────────

export type Lender = {
  id: string;
  code: string;
  name: string;
  legal_name: string | null;
  lender_type: LenderType;
  website: string | null;
  login_portal_url: string | null;
  is_empanelled: boolean;
  empanelled_on: string | null;
  agreement_valid_till: string | null;
  default_payout_cycle_days: number | null;
  is_active: boolean;
  created_at: string;
  product_count: number;
  contact_count: number;
  coverage_count: number;
};

const LENDER_COLUMNS =
  "id,code,name,legal_name,lender_type,website,login_portal_url,is_empanelled,empanelled_on," +
  "agreement_valid_till,default_payout_cycle_days,is_active,created_at";

type LenderRow = Omit<Lender, "product_count" | "contact_count" | "coverage_count">;

function tally(rows: Array<{ lender_id: string }> | null | undefined) {
  const m = new Map<string, number>();
  for (const r of rows ?? []) m.set(r.lender_id, (m.get(r.lender_id) ?? 0) + 1);
  return m;
}

export function useLenders() {
  return useQuery({
    queryKey: ["lenders", "list"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<Lender[]> => {
      const supabase = requireSupabase();
      const [l, p, c, v] = await Promise.all([
        supabase.from("lenders").select(LENDER_COLUMNS).is("deleted_at", null).order("name"),
        supabase.from("lender_products").select("lender_id").eq("is_active", true),
        supabase.from("lender_contacts").select("lender_id").is("deleted_at", null).eq("is_active", true),
        supabase.from("lender_coverage").select("lender_id"),
      ]);
      if (l.error) throw toAppError(l.error);
      const pc = tally(p.data as never), cc = tally(c.data as never), vc = tally(v.data as never);
      return ((l.data ?? []) as unknown as LenderRow[]).map((r) => ({
        ...r,
        product_count: pc.get(r.id) ?? 0,
        contact_count: cc.get(r.id) ?? 0,
        coverage_count: vc.get(r.id) ?? 0,
      }));
    },
  });
}

export function useLender(id: string | undefined) {
  return useQuery({
    queryKey: ["lenders", "one", id],
    enabled: isSupabaseConfigured && !!id,
    queryFn: async (): Promise<LenderRow | null> => {
      const { data, error } = await requireSupabase()
        .from("lenders").select(LENDER_COLUMNS).eq("id", id!).is("deleted_at", null).maybeSingle();
      if (error) throw toAppError(error);
      return (data as unknown as LenderRow) ?? null;
    },
  });
}

export type LenderInput = {
  code: string;
  name: string;
  legal_name: string | null;
  lender_type: LenderType;
  website: string | null;
  login_portal_url: string | null;
  is_empanelled: boolean;
  empanelled_on: string | null;
  agreement_valid_till: string | null;
  default_payout_cycle_days: number | null;
};

const invalidateLenders = (qc: ReturnType<typeof useQueryClient>) => qc.invalidateQueries({ queryKey: ["lenders"] });

export function useCreateLender() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: LenderInput): Promise<string> => {
      const { data, error } = await requireSupabase().from("lenders").insert(input).select("id").single();
      if (error) throw toAppError(error);
      return (data as { id: string }).id;
    },
    onSuccess: () => void invalidateLenders(qc),
  });
}

export function useUpdateLender() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<LenderInput> & { is_active?: boolean } }) => {
      const { data, error } = await requireSupabase().from("lenders").update(patch).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data, "this lender");
    },
    onSuccess: () => void invalidateLenders(qc),
  });
}

export function useDeleteLender() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await requireSupabase()
        .from("lenders").update({ deleted_at: new Date().toISOString(), is_active: false }).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data, "this lender");
    },
    onSuccess: () => void invalidateLenders(qc),
  });
}

// ── Contacts (Bank Employee Master) ──────────────────────────────────────────

export type LenderContact = {
  id: string;
  lender_id: string;
  lender_name: string | null;
  lender_code: string | null;
  contact_role: string;
  full_name: string;
  designation: string | null;
  phone: string | null;
  email: string | null;
  state_id: string | null;
  state_name: string | null;
  city_id: string | null;
  city_name: string | null;
  escalation_level: number | null;
  is_primary: boolean;
  is_active: boolean;
};

type ContactRow = Omit<LenderContact, "lender_name" | "lender_code" | "state_name" | "city_name"> & {
  lenders: { name: string; code: string } | null;
  states: { name: string } | null;
  cities: { name: string } | null;
};

export function useLenderContacts(lenderId?: string) {
  return useQuery({
    queryKey: ["lenders", "contacts", lenderId ?? "all"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<LenderContact[]> => {
      let q = requireSupabase()
        .from("lender_contacts")
        .select(
          "id,lender_id,contact_role,full_name,designation,phone,email,state_id,city_id,escalation_level,is_primary,is_active," +
            "lenders(name,code),states(name),cities(name)",
        )
        .is("deleted_at", null)
        .order("escalation_level", { nullsFirst: false })
        .order("full_name");
      if (lenderId) q = q.eq("lender_id", lenderId);
      const { data, error } = await q;
      if (error) throw toAppError(error);
      return ((data ?? []) as unknown as ContactRow[]).map((r) => ({
        ...r,
        lender_name: r.lenders?.name ?? null,
        lender_code: r.lenders?.code ?? null,
        state_name: r.states?.name ?? null,
        city_name: r.cities?.name ?? null,
      }));
    },
  });
}

export type ContactInput = {
  lender_id: string;
  contact_role: string;
  full_name: string;
  designation: string | null;
  phone: string | null;
  email: string | null;
  state_id: string | null;
  city_id: string | null;
  escalation_level: number | null;
  is_primary: boolean;
};

export function useSaveContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, input }: { id?: string; input: ContactInput }) => {
      const supabase = requireSupabase();
      // One primary contact per lender and role: setting a new one retires the old flag.
      if (input.is_primary) {
        const { error } = await supabase
          .from("lender_contacts").update({ is_primary: false })
          .eq("lender_id", input.lender_id).eq("contact_role", input.contact_role).eq("is_primary", true)
          .neq("id", id ?? "00000000-0000-0000-0000-000000000000");
        if (error) throw toAppError(error);
      }
      if (id) {
        const { data, error } = await supabase.from("lender_contacts").update(input).eq("id", id).select("id");
        if (error) throw toAppError(error);
        assertUpdated(data, "this contact");
      } else {
        const { error } = await supabase.from("lender_contacts").insert(input);
        if (error) throw toAppError(error);
      }
    },
    onSuccess: () => void invalidateLenders(qc),
  });
}

export function useSetContactActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const { data, error } = await requireSupabase().from("lender_contacts").update({ is_active: isActive }).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data, "this contact");
    },
    onSuccess: () => void invalidateLenders(qc),
  });
}

export function useDeleteContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await requireSupabase()
        .from("lender_contacts").update({ deleted_at: new Date().toISOString(), is_active: false }).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data, "this contact");
    },
    onSuccess: () => void invalidateLenders(qc),
  });
}

// ── Product policies ─────────────────────────────────────────────────────────

/**
 * One slab of a policy (migration 0095): FOIR slabs run on the applicant's monthly income, LTV and
 * payout slabs on the loan amount. `to` empty means "and above"; `percent` is the FOIR / LTV / payout %.
 */
export type Slab = { from: number; to: number | null; percent: number | null; tenure?: number | null; fixed?: number | null };
/** Income the bank counts on top of salary, and the share of it that it counts. */
export type ExtraIncome = { type: string; percent: number; note?: string | null };

export type LenderProduct = {
  id: string;
  lender_id: string;
  lender_name: string | null;
  lender_type: string | null;
  product_id: string;
  product_name: string | null;
  product_code: string | null;
  category_name: string | null;
  /** The product (Home Loan) this sub product (Home Purchase Loan) belongs to. */
  category_id: string | null;
  min_amount: number | null;
  max_amount: number | null;
  min_tenure_months: number | null;
  max_tenure_months: number | null;
  max_ltv_percent: number | null;
  max_foir_percent: number | null;
  min_cibil_score: number | null;
  min_age_years: number | null;
  max_age_years: number | null;
  min_business_vintage_months: number | null;
  /** Phase 7 "Income Criteria" — added by migration 0084; undefined until it is applied. */
  min_monthly_income?: number | null;
  /** Migration 0095; undefined until it is applied. */
  foir_slabs?: Slab[];
  ltv_slabs?: Slab[];
  additional_income?: ExtraIncome[];
  interest_rate_min: number | null;
  interest_rate_max: number | null;
  processing_fee_percent: number | null;
  processing_fee_min: number | null;
  processing_fee_max: number | null;
  legal_charges: number | null;
  technical_charges: number | null;
  login_to_sanction_tat_days: number | null;
  sanction_to_disbursement_tat_days: number | null;
  requires_legal_review: boolean;
  requires_technical_review: boolean;
  effective_from: string;
  effective_to: string | null;
  is_active: boolean;
};

type ProductRow = Omit<LenderProduct, "lender_name" | "lender_type" | "product_name" | "product_code" | "category_name" | "category_id"> & {
  lenders: { name: string; lender_type: string } | null;
  products: { name: string; code: string; category_id: string | null; product_categories: { name: string } | null } | null;
};

// `*` rather than a column list: the database may not have migration 0084's
// `min_monthly_income` yet, and naming a missing column would fail the whole list.
const LP_COLUMNS = "*,lenders(name,lender_type),products(name,code,category_id,product_categories(name))";

export function useLenderProducts(lenderId?: string) {
  return useQuery({
    queryKey: ["lenders", "products", lenderId ?? "all"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<LenderProduct[]> => {
      let q = requireSupabase().from("lender_products").select(LP_COLUMNS).order("effective_from", { ascending: false });
      if (lenderId) q = q.eq("lender_id", lenderId);
      const { data, error } = await q;
      if (error) throw toAppError(error);
      return ((data ?? []) as unknown as ProductRow[]).map((r) => ({
        ...r,
        lender_name: r.lenders?.name ?? null,
        lender_type: r.lenders?.lender_type ?? null,
        product_name: r.products?.name ?? null,
        product_code: r.products?.code ?? null,
        category_name: r.products?.product_categories?.name ?? null,
        category_id: r.products?.category_id ?? null,
      }));
    },
  });
}

export type LenderProductInput = Omit<
  LenderProduct,
  "id" | "lender_name" | "lender_type" | "product_name" | "product_code" | "category_name" | "category_id"
>;

const needsUpgrade = (e: { code?: string; message?: string } | null) =>
  !!e && e.code === "PGRST204" && /min_monthly_income/.test(e.message ?? "");
const UPGRADE_MSG =
  "Minimum monthly income needs the latest database update (migration 0084). Clear that field to save the rest of the policy.";
const needsSlabUpgrade = (e: { code?: string; message?: string } | null) =>
  !!e && e.code === "PGRST204" && /foir_slabs|ltv_slabs|additional_income/.test(e.message ?? "");
const SLAB_UPGRADE_MSG =
  "FOIR / LTV slabs, additional income and payout slabs need the database update release/16-BANK-INVOICING-AND-SLABS.sql. Run it once in Supabase, or remove them to save the rest.";

/**
 * Saves a policy. `payout` is what the bank pays Borofirst by loan amount (its own staff-only table):
 * undefined leaves it alone, an empty list clears it.
 */
export function useSaveLenderProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, input, payout }: { id?: string; input: LenderProductInput; payout?: Slab[] }) => {
      const supabase = requireSupabase();
      let policyId = id ?? "";
      if (id) {
        const { data, error } = await supabase.from("lender_products").update(input).eq("id", id).select("id");
        if (needsUpgrade(error)) throw new AppError("VALIDATION", UPGRADE_MSG, error, true);
        if (needsSlabUpgrade(error)) throw new AppError("VALIDATION", SLAB_UPGRADE_MSG, error, true);
        if (error) throw toAppError(error);
        assertUpdated(data, "this policy");
      } else {
        const { data, error } = await supabase.from("lender_products").insert(input).select("id").single();
        if (needsUpgrade(error)) throw new AppError("VALIDATION", UPGRADE_MSG, error, true);
        if (needsSlabUpgrade(error)) throw new AppError("VALIDATION", SLAB_UPGRADE_MSG, error, true);
        if (error) throw toAppError(error);
        policyId = (data as { id: string }).id;
      }
      if (payout !== undefined) {
        const t = supabase.from("lender_policy_payout");
        const { error } = payout.length
          ? await t.upsert({ lender_product_id: policyId, slabs: payout }, { onConflict: "lender_product_id" })
          : await t.delete().eq("lender_product_id", policyId);
        if (error) {
          if (["PGRST205", "42P01"].includes(error.code ?? "")) throw new AppError("VALIDATION", SLAB_UPGRADE_MSG, error, true);
          throw toAppError(error);
        }
      }
    },
    onSuccess: () => void invalidateLenders(qc),
  });
}

/** What each bank pays Borofirst, by policy (staff only). Empty until the database update, or without access. */
export function useLenderPayoutSlabs() {
  return useQuery({
    queryKey: ["lenders", "payout-slabs"],
    enabled: isSupabaseConfigured,
    retry: false,
    queryFn: async (): Promise<Map<string, Slab[]>> => {
      const { data, error } = await requireSupabase().from("lender_policy_payout").select("lender_product_id,slabs");
      if (error) return new Map();
      return new Map(((data ?? []) as Array<{ lender_product_id: string; slabs: Slab[] }>).map((r) => [r.lender_product_id, r.slabs ?? []]));
    },
  });
}

export function useSetLenderProductActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const { data, error } = await requireSupabase().from("lender_products").update({ is_active: isActive }).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data, "this policy");
    },
    onSuccess: () => void invalidateLenders(qc),
  });
}

// ── Coverage (locations served) ──────────────────────────────────────────────

export type LenderCoverage = {
  id: string;
  lender_id: string;
  state_id: string | null;
  state_name: string | null;
  city_id: string | null;
  city_name: string | null;
  is_serviceable: boolean;
};

type CoverageRow = Omit<LenderCoverage, "state_name" | "city_name"> & {
  states: { name: string } | null;
  cities: { name: string } | null;
};

export function useLenderCoverage(lenderId: string | undefined) {
  return useQuery({
    queryKey: ["lenders", "coverage", lenderId],
    enabled: isSupabaseConfigured && !!lenderId,
    queryFn: async (): Promise<LenderCoverage[]> => {
      const { data, error } = await requireSupabase()
        .from("lender_coverage")
        .select("id,lender_id,state_id,city_id,is_serviceable,states(name),cities(name)")
        .eq("lender_id", lenderId!);
      if (error) throw toAppError(error);
      return ((data ?? []) as unknown as CoverageRow[]).map((r) => ({
        ...r, state_name: r.states?.name ?? null, city_name: r.cities?.name ?? null,
      }));
    },
  });
}

export function useAddCoverage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { lender_id: string; state_id: string | null; city_id: string | null; is_serviceable: boolean }) => {
      const { error } = await requireSupabase().from("lender_coverage").insert(input);
      if (error) throw toAppError(error);
    },
    onSuccess: () => void invalidateLenders(qc),
  });
}

export function useRemoveCoverage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await requireSupabase().from("lender_coverage").delete().eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data, "this location");
    },
    onSuccess: () => void invalidateLenders(qc),
  });
}

// ── Payout terms and performance ─────────────────────────────────────────────

export type LenderCommissionRule = {
  id: string;
  code: string;
  name: string;
  calc_type: string;
  rate_percent: number | null;
  fixed_amount: number | null;
  base: string | null;
  trigger_event: string | null;
  effective_from: string | null;
  effective_to: string | null;
  is_active: boolean;
  approval_status: string | null;
  product_name: string | null;
};

type RuleRow = Omit<LenderCommissionRule, "product_name"> & { products: { name: string } | null };

/** Commission rules that name this lender — what Borofirst has agreed to earn from / pay on it. */
export function useLenderCommissionRules(lenderId: string | undefined) {
  return useQuery({
    queryKey: ["lenders", "rules", lenderId],
    enabled: isSupabaseConfigured && !!lenderId,
    queryFn: async (): Promise<LenderCommissionRule[]> => {
      const { data, error } = await requireSupabase()
        .from("commission_rules")
        .select("id,code,name,calc_type,rate_percent,fixed_amount,base,trigger_event,effective_from,effective_to,is_active,approval_status,products(name)")
        .eq("lender_id", lenderId!)
        .order("effective_from", { ascending: false });
      if (error) throw toAppError(error);
      return ((data ?? []) as unknown as RuleRow[]).map((r) => ({ ...r, product_name: r.products?.name ?? null }));
    },
  });
}

export type LenderPerformanceRow = {
  lender_id: string;
  lender_name: string;
  logins: number;
  sanctioned: number;
  rejected: number;
  disbursed: number;
  sanction_ratio: number | null;
  disbursement_ratio: number | null;
  avg_sanction_days: number | null;
  avg_queries_per_file: number | null;
};

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Phase 7 lender KPIs: login → sanction → disbursement ratios, average TAT, query frequency. */
export function useLenderPerformance(days = 90) {
  return useQuery({
    queryKey: ["lenders", "performance", days],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<LenderPerformanceRow[]> => {
      const to = new Date();
      const from = new Date(to.getTime() - days * 86_400_000);
      const rows = await rpc<LenderPerformanceRow[]>("lender_performance", { p_from: iso(from), p_to: iso(to) });
      return (rows ?? []).map((r) => ({
        ...r,
        logins: Number(r.logins), sanctioned: Number(r.sanctioned), rejected: Number(r.rejected), disbursed: Number(r.disbursed),
        sanction_ratio: r.sanction_ratio == null ? null : Number(r.sanction_ratio),
        disbursement_ratio: r.disbursement_ratio == null ? null : Number(r.disbursement_ratio),
        avg_sanction_days: r.avg_sanction_days == null ? null : Number(r.avg_sanction_days),
        avg_queries_per_file: r.avg_queries_per_file == null ? null : Number(r.avg_queries_per_file),
      }));
    },
  });
}

/** Products that can be mapped to a lender (approved or not — mapping may be prepared ahead of launch). */
export function useProductChoices() {
  return useQuery({
    queryKey: ["lenders", "product-choices"],
    enabled: isSupabaseConfigured,
    queryFn: async () => {
      const { data, error } = await requireSupabase()
        .from("products").select("id,code,name,category_id,is_approved,is_active").is("deleted_at", null).order("name");
      if (error) throw toAppError(error);
      return (data ?? []) as Array<{ id: string; code: string; name: string; category_id: string; is_approved: boolean; is_active: boolean }>;
    },
  });
}

/** The product (Home Loan, LAP, Business Loan …) that a sub product (Home Purchase Loan …) belongs to. */
export function useProductCategoryChoices() {
  return useQuery({
    queryKey: ["lenders", "category-choices"],
    enabled: isSupabaseConfigured,
    queryFn: async () => {
      const { data, error } = await requireSupabase()
        .from("product_categories").select("id,code,name,sort_order,is_active").order("sort_order").order("name");
      if (error) throw toAppError(error);
      return (data ?? []) as Array<{ id: string; code: string; name: string; sort_order: number; is_active: boolean }>;
    },
  });
}
