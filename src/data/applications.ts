/**
 * Applications — the customer's own view of their real loan file(s).
 *
 * Before this, the customer-facing "My Applications" surfaces read `leads`
 * instead — a leftover from the Convex-era version that was never rewired
 * once `applications` (the real credit/banking/disbursement engine's table)
 * existed. A lead's status only ever reflects the CRM label at the moment
 * it was captured (or, since 0063, at the moment it converted); it does not
 * move as the real file goes through credit review, legal, technical,
 * banking, sanction and disbursement — so a customer watching their lead
 * would see it frozen the day their file actually opened.
 *
 * `applications_read` (0021) already scopes this correctly for a customer —
 * `can_access_case(...)`'s last branch is `customer_id = auth_customer_id()`
 * — so this is a direct table read, no new RLS needed.
 */
import { useQuery } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";
import { QK } from "@/realtime/registry.ts";
import { rpc } from "./client.ts";

export type MyApplication = {
  id: string;
  application_number: string;
  stage: string;
  status_group: string;
  requested_amount: number | null;
  approved_amount: number | null;
  disbursed_amount: number;
  product_name: string | null;
  created_at: string;
  sla_due_at: string | null;
};

type Raw = Omit<MyApplication, "product_name"> & {
  products: { name: string } | null;
};

const SELECT = `
  id, application_number, stage, status_group,
  requested_amount, approved_amount, disbursed_amount,
  created_at, sla_due_at,
  products ( name )
`;

export function useMyApplications() {
  return useQuery({
    queryKey: [...QK.applications, "mine"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<MyApplication[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("applications")
        .select(SELECT)
        .is("deleted_at", null)
        .order("created_at", { ascending: false });
      if (error) throw toAppError(error);
      return ((data ?? []) as unknown as Raw[]).map((r) => {
        const { products, ...rest } = r;
        return { ...rest, product_name: products?.name ?? null };
      });
    },
  });
}

// ── Staff-facing application workspace ──────────────────────────────────────
//
// `applications_read` (0021) already scopes every row through
// `can_access_case(assigned_to_id, org_unit_id, partner_id, customer_id)` —
// branch/region/team/self scope, the same helper Credit and every other
// department queue trusts. This file adds no new scoping; it just reads
// what RLS already allows and lets the caller narrow it further with real
// server-side filters, not a client-side re-filter of an over-fetched set.

export type ApplicationListRow = {
  id: string;
  application_number: string;
  stage: string;
  status_group: string;
  priority: string;
  requested_amount: number;
  created_at: string;
  updated_at: string;
  sla_due_at: string | null;
  customer_name: string;
  product_name: string | null;
  lender_name: string | null;
  branch_name: string | null;
  assigned_to_name: string | null;
};

type ApplicationListRawRow = {
  id: string;
  application_number: string;
  stage: string;
  status_group: string;
  priority: string;
  requested_amount: number;
  created_at: string;
  updated_at: string;
  sla_due_at: string | null;
  customers: { first_name: string; last_name: string | null } | null;
  products: { name: string } | null;
  lenders: { name: string } | null;
  org_units: { name: string } | null;
  employees: { users: { full_name: string } | null } | null;
};

const LIST_SELECT = `
  id, application_number, stage, status_group, priority,
  requested_amount, created_at, updated_at, sla_due_at,
  customers ( first_name, last_name ),
  products ( name ),
  lenders ( name ),
  org_units ( name ),
  employees:assigned_to_id ( users!employees_user_id_fkey ( full_name ) )
`;

export type ApplicationFilters = {
  stage?: string;
  productId?: string;
  lenderId?: string;
  branchId?: string;
  dateFrom?: string;
  dateTo?: string;
  amountMin?: number;
  amountMax?: number;
};

/** Capped at 300, same ceiling `credit_queue`/`banking_queue` use — the
 * table's own search/sort/pagination handles the rest client-side, the same
 * pattern every other queue page in this app already follows. */
export function useApplicationsList(filters: ApplicationFilters) {
  return useQuery({
    queryKey: [...QK.applications, "list", filters],
    enabled: isSupabaseConfigured,
    staleTime: 30_000,
    queryFn: async (): Promise<ApplicationListRow[]> => {
      const supabase = requireSupabase();
      let query = supabase
        .from("applications")
        .select(LIST_SELECT)
        .is("deleted_at", null);

      if (filters.stage) query = query.eq("stage", filters.stage);
      if (filters.productId) query = query.eq("product_id", filters.productId);
      if (filters.lenderId) query = query.eq("lender_id", filters.lenderId);
      if (filters.branchId) query = query.eq("org_unit_id", filters.branchId);
      if (filters.dateFrom) query = query.gte("created_at", filters.dateFrom);
      if (filters.dateTo) query = query.lte("created_at", filters.dateTo);
      if (filters.amountMin !== undefined) query = query.gte("requested_amount", filters.amountMin);
      if (filters.amountMax !== undefined) query = query.lte("requested_amount", filters.amountMax);

      const { data, error } = await query.order("created_at", { ascending: false }).limit(300);
      if (error) throw toAppError(error);

      return ((data ?? []) as unknown as ApplicationListRawRow[]).map((r) => ({
        id: r.id,
        application_number: r.application_number,
        stage: r.stage,
        status_group: r.status_group,
        priority: r.priority,
        requested_amount: r.requested_amount,
        created_at: r.created_at,
        updated_at: r.updated_at,
        sla_due_at: r.sla_due_at,
        customer_name: [r.customers?.first_name, r.customers?.last_name].filter(Boolean).join(" ") || "—",
        product_name: r.products?.name ?? null,
        lender_name: r.lenders?.name ?? null,
        branch_name: r.org_units?.name ?? null,
        assigned_to_name: r.employees?.users?.full_name ?? null,
      }));
    },
  });
}

export type LenderOption = { id: string; name: string };

export function useLenderOptions() {
  return useQuery({
    queryKey: ["lenders", "options"],
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<LenderOption[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("lenders")
        .select("id, name")
        .is("deleted_at", null)
        .order("name");
      if (error) throw toAppError(error);
      return (data ?? []) as LenderOption[];
    },
  });
}

// ── Application detail ──────────────────────────────────────────────────────
//
// One application touches roughly a dozen tables across Credit, Legal,
// Technical, Banking and Finance. All of them already inherit the parent
// application's RLS visibility via the `app_child` policy loop (0021) —
// `credit_assessments`, `legal_reviews`, `technical_reviews`, `sanctions`,
// `disbursements`, `application_document_checklist` are all in that list —
// so this is direct reads, no new policies. `commission_earnings` sits under
// its own, stricter finance RLS; a caller without finance visibility simply
// gets an empty array back, not an error.

export type ApplicationDetail = {
  id: string;
  application_number: string;
  stage: string;
  status_group: string;
  priority: string;
  loan_purpose: string | null;
  requested_amount: number;
  approved_amount: number | null;
  disbursed_amount: number;
  requested_tenure_months: number | null;
  approved_tenure_months: number | null;
  interest_rate: number | null;
  property_value: number | null;
  created_at: string;
  updated_at: string;
  rejection_notes: string | null;

  customer_id: string;
  customer_name: string;
  product_name: string | null;
  lead_id: string | null;

  assigned_to_id: string | null;
  assigned_to_name: string | null;
  branch_id: string | null;
  branch_name: string | null;
  partner_id: string | null;
  partner_name: string | null;
  /** Nearest holder of bsm/rsm/zsm/nsm above the assigned employee (self
   * included) — `resolve_sales_hierarchy()` (0073). Absent keys mean that
   * level genuinely isn't in this employee's real reporting chain, not a
   * loading gap. */
  salesHierarchy: Partial<Record<"bsm" | "rsm" | "zsm" | "nsm", { employee_id: string; name: string }>>;

  lender_id: string | null;
  lender_name: string | null;

  credit: {
    risk_grade: string | null;
    decision: string | null;
    foir_percent: number | null;
    ltv_percent: number | null;
    decision_notes: string | null;
    assessed_at: string | null;
  } | null;

  legal: { status: string; risk_grade: string | null; opinion_summary: string | null } | null;
  technical: { status: string; market_value: number | null } | null;

  documents: { total: number; received: number; missing: number };

  sanction: {
    sanctioned_amount: number;
    sanctioned_tenure_months: number;
    interest_rate: number;
    sanction_reference: string | null;
  } | null;

  disbursements: {
    id: string;
    amount: number;
    disbursed_on: string;
    utr_reference: string | null;
    tranche_number: number;
  }[];

  commission: { gross_amount: number; net_amount: number; status: string }[];

  history: {
    from_stage: string | null;
    to_stage: string;
    entered_at: string;
  }[];
};

export function useApplicationDetail(applicationId: string | undefined) {
  return useQuery({
    queryKey: [...QK.applications, "detail", applicationId],
    enabled: isSupabaseConfigured && Boolean(applicationId),
    queryFn: async (): Promise<ApplicationDetail> => {
      const supabase = requireSupabase();

      const { data: app, error: appError } = await supabase
        .from("applications")
        .select(`
          id, application_number, stage, status_group, priority,
          loan_purpose, requested_amount, approved_amount, disbursed_amount,
          requested_tenure_months, approved_tenure_months, interest_rate,
          property_value, created_at, updated_at, rejection_notes,
          customer_id, lead_id, assigned_to_id, org_unit_id, partner_id, lender_id,
          customers ( first_name, last_name ),
          products ( name ),
          lenders ( name ),
          org_units ( name ),
          partners ( full_name ),
          employees:assigned_to_id ( users!employees_user_id_fkey ( full_name ) )
        `)
        .eq("id", applicationId!)
        .single();
      if (appError) throw toAppError(appError);
      type AppRow = typeof app & {
        customers: { first_name: string; last_name: string | null } | null;
        products: { name: string } | null;
        lenders: { name: string } | null;
        org_units: { name: string } | null;
        partners: { full_name: string } | null;
        employees: { users: { full_name: string } | null } | null;
      };
      const a = app as unknown as AppRow;

      const [creditRes, legalRes, technicalRes, checklistRes, sanctionRes, disbRes, commissionRes, historyRes, hierarchyRes] =
        await Promise.all([
          supabase.from("credit_assessments")
            .select("risk_grade, decision, foir_percent, ltv_percent, decision_notes, assessed_at")
            .eq("application_id", applicationId!).eq("is_current", true).maybeSingle(),
          supabase.from("legal_reviews")
            .select("status, risk_grade, opinion_summary")
            .eq("application_id", applicationId!).eq("is_current", true).maybeSingle(),
          supabase.from("technical_reviews")
            .select("status, market_value")
            .eq("application_id", applicationId!).eq("is_current", true).maybeSingle(),
          supabase.from("application_document_checklist")
            .select("status, required_count, received_count")
            .eq("application_id", applicationId!),
          supabase.from("sanctions")
            .select("sanctioned_amount, sanctioned_tenure_months, interest_rate, sanction_reference")
            .eq("application_id", applicationId!).order("created_at", { ascending: false }).limit(1).maybeSingle(),
          supabase.from("disbursements")
            .select("id, amount, disbursed_on, utr_reference, tranche_number")
            .eq("application_id", applicationId!).order("tranche_number"),
          supabase.from("commission_earnings")
            .select("gross_amount, net_amount, status")
            .eq("application_id", applicationId!),
          supabase.from("application_stage_history")
            .select("from_stage, to_stage, entered_at")
            .eq("application_id", applicationId!).order("entered_at", { ascending: false }).limit(30),
          a.assigned_to_id
            ? rpc<ApplicationDetail["salesHierarchy"]>("resolve_sales_hierarchy", { p_employee_id: a.assigned_to_id })
            : Promise.resolve({}),
        ]);

      const checklist = (checklistRes.data ?? []) as { status: string; required_count: number; received_count: number }[];
      const missing = checklist.filter((c) => c.status !== "verified" && c.status !== "waived").length;
      const received = checklist.filter((c) => c.status === "verified").length;

      return {
        id: a.id,
        application_number: a.application_number,
        stage: a.stage,
        status_group: a.status_group,
        priority: a.priority,
        loan_purpose: a.loan_purpose,
        requested_amount: a.requested_amount,
        approved_amount: a.approved_amount,
        disbursed_amount: a.disbursed_amount,
        requested_tenure_months: a.requested_tenure_months,
        approved_tenure_months: a.approved_tenure_months,
        interest_rate: a.interest_rate,
        property_value: a.property_value,
        created_at: a.created_at,
        updated_at: a.updated_at,
        rejection_notes: a.rejection_notes,
        customer_id: a.customer_id,
        customer_name: [a.customers?.first_name, a.customers?.last_name].filter(Boolean).join(" ") || "—",
        product_name: a.products?.name ?? null,
        lead_id: a.lead_id,
        assigned_to_id: a.assigned_to_id,
        assigned_to_name: a.employees?.users?.full_name ?? null,
        branch_id: a.org_unit_id,
        branch_name: a.org_units?.name ?? null,
        partner_id: a.partner_id,
        partner_name: a.partners?.full_name ?? null,
        salesHierarchy: hierarchyRes ?? {},
        lender_id: a.lender_id,
        lender_name: a.lenders?.name ?? null,
        credit: (creditRes.data as ApplicationDetail["credit"]) ?? null,
        legal: (legalRes.data as ApplicationDetail["legal"]) ?? null,
        technical: (technicalRes.data as ApplicationDetail["technical"]) ?? null,
        documents: { total: checklist.length, received, missing },
        sanction: (sanctionRes.data as ApplicationDetail["sanction"]) ?? null,
        disbursements: (disbRes.data as ApplicationDetail["disbursements"]) ?? [],
        commission: (commissionRes.data as ApplicationDetail["commission"]) ?? [],
        history: (historyRes.data as ApplicationDetail["history"]) ?? [],
      };
    },
  });
}
