/**
 * Leads.
 *
 * Replaces `api.leads.*`. The Convex `leads` table was a flat capture form;
 * the Postgres one (0007_leads_crm.sql) is a CRM record with scoring,
 * assignment, follow-ups and conversion to `customers`.
 *
 * Visibility is not filtered here. `leads` carries RLS keyed on
 * `can_access_case()`, so a Relationship Manager sees their own, a Team Leader
 * sees their team's, and a partner sees only what they sourced — the same
 * query returns different rows per caller. A client-side `.eq("owner", me)`
 * would be a weaker duplicate of a rule the database already enforces.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { assertUpdated, readAllPages } from "@/data/client.ts";
import { isSupabaseConfigured, env } from "@/lib/env.ts";
import { QK } from "@/realtime/registry.ts";

export type Lead = {
  id: string;
  lead_number: string;
  first_name: string;
  last_name: string | null;
  phone: string;
  referral_decision?: "accepted" | "returned" | "duplicate" | null;
  referral_note?: string | null;
  alternate_phone: string | null;
  email: string | null;
  pan: string | null;
  pincode: string | null;
  state_id: string | null;
  status: string | null;
  priority: string | null;
  requested_amount: number | null;
  property_value: number | null;
  property_location: string | null;
  customer_category: string | null;
  product_id: string | null;
  lead_source_id: string | null;
  assigned_to_id: string | null;
  org_unit_id: string | null;
  customer_id: string | null;
  notes: string | null;
  date_of_birth: string | null;
  gender: string | null;
  requested_product_label: string | null;
  employment_type: string | null;
  employment_category: string | null;
  monthly_income: number | null;
  existing_emi: number | null;
  business_name: string | null;
  onboarding_capture: OnboardingCapture | null;
  is_duplicate: boolean;
  created_at: string;
  updated_at: string;
};

const LEAD_COLUMNS =
  "id,lead_number,first_name,last_name,phone,alternate_phone,email,pan," +
  "pincode,state_id,status,priority,requested_amount,property_value," +
  "property_location,customer_category,product_id,lead_source_id," +
  "assigned_to_id,org_unit_id,customer_id,notes," +
  "date_of_birth,gender,requested_product_label,employment_type,employment_category," +
  "monthly_income,existing_emi,business_name," +
  "onboarding_capture,is_duplicate,referral_decision,referral_note,created_at,updated_at";

export type LeadFilters = {
  search?: string;
  status?: string;
  limit?: number;
};

/**
 * A lead that has an owner but is still marked "new" is, in fact, assigned: the database only moved the
 * status on the manual "Assign" route in some paths. Showing the true stage keeps the Lead Journey, the
 * status chips and the counts in step (migration 0094 also fixes the stored value).
 */
export function withTrueStage<T extends { status?: string | null; assigned_to_id?: string | null }>(l: T): T {
  return l.status === "new" && l.assigned_to_id ? { ...l, status: "assigned" } : l;
}

export function useLeads(filters: LeadFilters = {}) {
  const { search, status, limit = 100 } = filters;

  return useQuery({
    queryKey: [...QK.leads, { search, status, limit }],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<Lead[]> => {
      const supabase = requireSupabase();
      let q = supabase
        .from("leads")
        .select(LEAD_COLUMNS)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(limit);

      if (status === "new") q = q.eq("status", "new").is("assigned_to_id", null);
      else if (status === "assigned") q = q.or("status.eq.assigned,and(status.eq.new,assigned_to_id.not.is.null)");
      else if (status && status !== "All") q = q.eq("status", status);

      if (search?.trim()) {
        // Escape PostgREST's `or` delimiters. An unescaped comma or paren in
        // user input would otherwise terminate the filter early and silently
        // widen the result set.
        const term = search.trim().replace(/[,()]/g, " ");
        q = q.or(
          `first_name.ilike.%${term}%,last_name.ilike.%${term}%,` +
            `phone.ilike.%${term}%,email.ilike.%${term}%,lead_number.ilike.%${term}%`,
        );
      }

      const { data, error } = await q;
      if (error) throw toAppError(error);
      return ((data ?? []) as unknown as Lead[]).map(withTrueStage);
    },
  });
}

export function useLead(id: string | undefined) {
  return useQuery({
    queryKey: [...QK.leads, id],
    enabled: isSupabaseConfigured && Boolean(id),
    queryFn: async (): Promise<Lead | null> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("leads")
        .select(LEAD_COLUMNS)
        .eq("id", id!)
        .maybeSingle();
      if (error) throw toAppError(error);
      return data ? withTrueStage(data as unknown as Lead) : null;
    },
  });
}

/** Counts by status, for the pipeline tiles. */
export function useLeadStats() {
  return useQuery({
    queryKey: [...QK.leads, "stats"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<Record<string, number>> => {
      const supabase = requireSupabase();
      // Every page: one request is cut off at 1,000 rows, which would cap "Total leads" there.
      const rows = await readAllPages<{ status: string | null }>((a, b) =>
        supabase.from("leads").select("status").is("deleted_at", null).order("id").range(a, b));

      const counts: Record<string, number> = {};
      for (const row of rows) {
        const key = row.status ?? "unknown";
        counts[key] = (counts[key] ?? 0) + 1;
      }
      counts.total = rows.length;
      return counts;
    },
  });
}

/**
 * Leads that were turned into a customer and a loan file (`converted_at` is set when that happens).
 * "converted" is not a lead status, so it can't be read from the status counts.
 */
export function useLeadConversion() {
  return useQuery({
    queryKey: [...QK.leads, "conversion"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<{ total: number; converted: number }> => {
      const supabase = requireSupabase();
      const [all, done] = await Promise.all([
        supabase.from("leads").select("id", { count: "exact", head: true }).is("deleted_at", null),
        supabase.from("leads").select("id", { count: "exact", head: true }).is("deleted_at", null).not("converted_at", "is", null),
      ]);
      if (all.error) throw toAppError(all.error);
      if (done.error) throw toAppError(done.error);
      return { total: all.count ?? 0, converted: done.count ?? 0 };
    },
  });
}

// ── Mutations ────────────────────────────────────────────────────────────────

export type NewLead = {
  first_name: string;
  last_name?: string | null;
  phone: string;
  email?: string | null;
  requested_amount?: number | null;
  property_location?: string | null;
  product_id?: string | null;
  /** Used to show which banks fit; both optional. */
  monthly_income?: number | null;
  customer_category?: "salaried" | "cash_salaried" | "sep" | "senp" | "nri" | "pensioner" | null;
  /** The detailed New Application form also collects these (all real columns on `leads`). */
  alternate_phone?: string | null;
  employment_type?: string | null;
  employment_category?: string | null;
  partner_id?: string | null;
  pan?: string | null;
  pincode?: string | null;
  date_of_birth?: string | null;
  gender?: string | null;
  business_name?: string | null;
  existing_emi?: number | null;
  property_value?: number | null;
  preferred_lender_id?: string | null;
  priority?: string | null;
  /** Normally left out; set to "assigned" automatically when an owner is chosen. */
  status?: string;
  /**
   * Required at the database level (0048): `lead_sources` was seeded from
   * the client's own documented taxonomy specifically so this could stop
   * being optional. `company_id`/`lead_number` are deliberately absent —
   * resolved from the caller's own identity, never client input.
   */
  lead_source_id: string;
  /**
   * Both optional, and both validated server-side (0077), never taken on
   * trust: leaving both unset keeps the original "I sourced this myself"
   * default. Setting `assigned_to_id` derives the branch from THAT
   * employee, ignoring any `org_unit_id` sent alongside it — a lead can
   * never end up assigned to someone at a different branch than the one
   * recorded on it. Setting `org_unit_id` alone (no assignee yet — an
   * unassigned branch queue) is only accepted when that branch is within
   * the caller's own org-unit scope; anything else 42501s with a clear
   * message rather than a generic RLS failure.
   */
  assigned_to_id?: string | null;
  org_unit_id?: string | null;
  /** The submitter confirms the customer permitted sharing their details. */
  consent_confirmed?: boolean;
};

export type LeadSource = {
  id: string;
  code: string;
  name: string;
  channel_group: string;
};

/** Reference data for the source dropdown — public.lead_sources, seeded 0003. */
export function useLeadSources() {
  return useQuery({
    queryKey: ["lead_sources"],
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<LeadSource[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("lead_sources")
        .select("id,code,name,channel_group")
        .eq("is_active", true)
        .order("sort_order");
      if (error) throw toAppError(error);
      return (data ?? []) as unknown as LeadSource[];
    },
  });
}

export function useCreateLead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (lead: NewLead): Promise<string> => {
      const supabase = requireSupabase();
      const insertOnce = (row: NewLead) =>
        supabase.from("leads").insert(row).select("id").single();

      // Created with an owner already chosen: it starts at the Assigned stage, not New.
      if (lead.assigned_to_id && !lead.status) lead = { ...lead, status: "assigned" };
      let { data, error } = await insertOnce(lead);

      // Rolling-upgrade safety: `leads.consent_confirmed` arrives with migration
      // 0080. If this build is live before that migration, PostgREST answers
      // PGRST204 ("column not in schema cache") and every lead save would fail.
      // Retry once without the field — once 0080 is applied this branch never
      // runs and the database itself enforces consent for partners.
      if (error && error.code === "PGRST204" && /consent_confirmed/.test(error.message ?? "")) {
        const { consent_confirmed: _drop, ...legacy } = lead;
        void _drop;
        ({ data, error } = await insertOnce(legacy));
      }

      if (error) throw toAppError(error);
      return (data as { id: string }).id;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QK.leads });
    },
  });
}

/**
 * Customer self-service onboarding.
 *
 * Draft-saves and final submission share one upsert: the wizard writes on every
 * step so a dropped connection at step 5 does not lose steps 1–4.
 *
 * ── The Make.com webhook is deliberately gone ────────────────────────────────
 * The Convex version ended with `triggerWebhook(api.webhooks.makecom…)`.
 * Phase 06's brief was "Replace Make.com completely. Everything should run
 * using backend code", and it did: inserting a lead fires the audit and event
 * triggers, `emit_event` writes to the `domain_events` outbox, and the
 * `event-worker` Edge Function delivers notifications. Calling an external
 * automation platform from the browser would reintroduce exactly what that
 * phase removed — and would do it on the client, where it cannot be
 * transactional.
 */
/**
 * DOB, gender, requested product, employment and income all have real,
 * typed columns on `leads` as of 0068 — this now holds only `city`, which
 * genuinely has nowhere normalized to go: `leads.city_id` is a foreign key
 * into `cities`, and the wizard collects a free-text city name, not an id
 * from that table. Kept as a raw capture rather than dropped or forced into
 * a lookup that could silently resolve to the wrong city.
 */
export type OnboardingCapture = {
  city?: string;
};

export type OnboardingLead = {
  first_name: string;
  last_name?: string | null;
  phone: string;
  email?: string | null;
  date_of_birth?: string | null;
  gender?: string | null;
  requested_product_label?: string | null;
  employment_type?: string | null;
  employment_category?: string | null;
  monthly_income?: number | null;
  existing_emi?: number | null;
  business_name?: string | null;
  pincode?: string | null;
  state_id?: string | null;
  requested_amount?: number | null;
  property_location?: string | null;
  pan?: string | null;
  onboarding_capture?: OnboardingCapture | null;
};

export function useSubmitOnboarding() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      lead: OnboardingLead;
      existingLeadId?: string | null;
    }): Promise<{ leadId: string; referenceNumber: string }> => {
      const supabase = requireSupabase();

      if (input.existingLeadId) {
        const { data, error } = await supabase
          .from("leads")
          .update(input.lead)
          .eq("id", input.existingLeadId)
          .select("id, lead_number")
          .single();
        if (error) throw toAppError(error);
        const row = data as { id: string; lead_number: string };
        return { leadId: row.id, referenceNumber: row.lead_number };
      }

      const { data, error } = await supabase
        .from("leads")
        .insert(input.lead)
        .select("id, lead_number")
        .single();
      if (error) throw toAppError(error);

      // `lead_number` is allocated by a database default/trigger, not by the
      // client — two browsers submitting at once must not mint the same
      // reference.
      const row = data as { id: string; lead_number: string };
      return { leadId: row.id, referenceNumber: row.lead_number };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QK.leads });
    },
  });
}

export function useUpdateLeadStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const supabase = requireSupabase();
      const { error } = await supabase
        .from("leads")
        .update({ status })
        .eq("id", id);
      if (error) throw toAppError(error);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QK.leads });
    },
  });
}

/**
 * General field edit — the lead's own detail (name, contact, loan
 * particulars), not its lifecycle. Deliberately excludes:
 *
 *   status                     → useUpdateLeadStatus() already owns this
 *   assigned_to_id / org_unit_id → assignment is a distinct action (see
 *                                   useAssignLead()) with its own permission
 *   lead_number, company_id, lead_source_id, created_*  → identity/provenance,
 *                                   set once at creation, not user-editable
 *
 * `leads_update`'s RLS re-checks `can_access_case()` against the row as it
 * will exist AFTER the write, so a caller cannot use this to edit their way
 * into (or out of) visibility — the same guarantee already proven for status
 * updates and reassignment.
 */
export type LeadEditableFields = Partial<{
  first_name: string;
  last_name: string | null;
  phone: string;
  alternate_phone: string | null;
  email: string | null;
  pan: string | null;
  pincode: string | null;
  state_id: string | null;
  priority: string;
  requested_amount: number | null;
  property_value: number | null;
  property_location: string | null;
  customer_category: string | null;
  notes: string | null;
}>;

export function useUpdateLead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, fields }: { id: string; fields: LeadEditableFields }) => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("leads").update(fields).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QK.leads });
    },
  });
}

/**
 * Assign / reassign — a distinct action from useUpdateLead(), on purpose.
 *
 * The permission catalog grants `leads.edit` to individual contributors (rm,
 * srm, sales_executive, telecaller) but withholds `leads.assign` from all
 * four — only team_leader and above hold both (verified live against the
 * real role_permissions table, 0055). `leads_update`'s RLS only ever checked
 * `leads.edit`, so a plain `.update({assigned_to_id})` would have silently
 * bypassed that split — which is exactly why `assigned_to_id`/`org_unit_id`
 * are excluded from `LeadEditableFields` above.
 *
 * `reassign_lead()` (migration 0055) is the enforced path: it checks
 * `leads.assign` + `can_access_case()` itself, so this is not a second,
 * client-side copy of that rule — the database is still the only place this
 * is actually decided. Calling the RPC also gets a lead its first-ever
 * `lead_assignments` history row and a `lead.assigned`/`lead.reassigned`
 * event, neither of which a raw column update would produce.
 */
export function useAssignLead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      leadId,
      assigneeId,
      reason,
    }: {
      leadId: string;
      assigneeId: string;
      reason?: string;
    }) => {
      const supabase = requireSupabase();
      const { error } = await supabase.rpc("reassign_lead", {
        p_lead_id: leadId,
        p_assignee_id: assigneeId,
        p_reason: reason || null,
      });
      if (error) throw toAppError(error);
      // Giving a new lead an owner moves it to the Assigned stage. Best effort: the database does the same
      // once 0094 is installed, and a person who may assign but not edit simply keeps the shown stage.
      await supabase.from("leads").update({ status: "assigned" }).eq("id", leadId).eq("status", "new");
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QK.leads });
    },
  });
}

// ── Convert a lead into a real application ──────────────────────────────────
// Goes through convert-lead-to-application (Edge Function) rather than
// calling the convert_lead_to_application() RPC directly: the RPC alone
// only creates the application; the customer's own portal login has to be
// minted with the Admin API (service_role), which only an Edge Function can
// reach. Plain fetch(), not supabase.functions.invoke() — same CORS reason
// as useCreateUser/useCreatePartner.

export type ConvertLeadInput = {
  leadId: string;
  productId: string;
  lenderId?: string;
  customerEmail?: string;
};

export type ConvertLeadResult = {
  applicationId: string;
  applicationNumber: string;
  customerCredentialsCreated: boolean;
  customerEmailUsed: string | null;
};

/** One conversion, with the customer's portal invitation (used by the lead panel and Login Management). */
export async function convertLead(input: ConvertLeadInput): Promise<ConvertLeadResult> {
  const supabase = requireSupabase();
  const { data: session } = await supabase.auth.getSession();
  const token = session.session?.access_token;
  if (!token) throw toAppError(new Error("Not signed in"));

  const res = await fetch(`${env.VITE_SUPABASE_URL}/functions/v1/convert-lead-to-application`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: env.VITE_SUPABASE_ANON_KEY!,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
  });

  const body = (await res.json().catch(() => null)) as
    | { data: ConvertLeadResult }
    | { error?: { message?: string } }
    | null;

  if (!res.ok) {
    const message =
      (body && "error" in body && body.error?.message) || `Request failed (${res.status})`;
    throw toAppError(new Error(message));
  }
  return (body as { data: ConvertLeadResult }).data;
}

export function useConvertLeadToApplication() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: convertLead,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QK.leads });
      void qc.invalidateQueries({ queryKey: QK.applications });
      void qc.invalidateQueries({ queryKey: QK.dashboard });
    },
  });
}
