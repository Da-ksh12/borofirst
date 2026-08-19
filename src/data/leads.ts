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
import { isSupabaseConfigured } from "@/lib/env.ts";
import { QK } from "@/realtime/registry.ts";

export type Lead = {
  id: string;
  lead_number: string;
  first_name: string;
  last_name: string | null;
  phone: string;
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
  created_at: string;
  updated_at: string;
};

const LEAD_COLUMNS =
  "id,lead_number,first_name,last_name,phone,alternate_phone,email,pan," +
  "pincode,state_id,status,priority,requested_amount,property_value," +
  "property_location,customer_category,product_id,lead_source_id," +
  "assigned_to_id,org_unit_id,customer_id,notes,created_at,updated_at";

export type LeadFilters = {
  search?: string;
  status?: string;
  limit?: number;
};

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

      if (status && status !== "All") q = q.eq("status", status);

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
      return (data ?? []) as unknown as Lead[];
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
      return (data ?? null) as unknown as Lead | null;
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
      const { data, error } = await supabase
        .from("leads")
        .select("status")
        .is("deleted_at", null);
      if (error) throw toAppError(error);

      const counts: Record<string, number> = {};
      for (const row of (data ?? []) as Array<{ status: string | null }>) {
        const key = row.status ?? "unknown";
        counts[key] = (counts[key] ?? 0) + 1;
      }
      counts.total = (data ?? []).length;
      return counts;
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
  priority?: string | null;
  /**
   * Required at the database level (0048): `lead_sources` was seeded from
   * the client's own documented taxonomy specifically so this could stop
   * being optional. `company_id`, `lead_number`, `assigned_to_id` and
   * `org_unit_id` are deliberately absent from this type — a trigger resolves
   * all four from the caller's own identity, and the client asserting its own
   * company or org unit would be exactly the kind of trust boundary RLS
   * exists to remove.
   */
  lead_source_id: string;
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
      const { data, error } = await supabase
        .from("leads")
        .insert(lead)
        .select("id")
        .single();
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
export type OnboardingLead = {
  first_name: string;
  last_name?: string | null;
  phone: string;
  email?: string | null;
  pincode?: string | null;
  state_id?: string | null;
  requested_amount?: number | null;
  property_location?: string | null;
  pan?: string | null;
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
      const { error } = await supabase.from("leads").update(fields).eq("id", id);
      if (error) throw toAppError(error);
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
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QK.leads });
    },
  });
}
