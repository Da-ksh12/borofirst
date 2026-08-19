/**
 * Partners — admin-facing list/management, distinct from Partner Onboarding
 * (`onboarding/partner`, the self-service application form) and the partner's
 * own `partner-hub` (their view of their own leads/commissions).
 *
 * `/partners` (this page) previously redirected to `UsersPage` — a stub, not
 * a bug in the RLS/data sense. See docs/RUNTIME_APPLICATION_AUDIT.md RC-2.
 *
 * The `employees` embed is qualified (`!partners_relationship_manager_id_fkey`)
 * on principle, not because it was ambiguous here — `relationship_manager_id`
 * is partners' only FK into `employees` — but `employees` itself has three
 * FKs into `users`, which is ambiguous (see RC-1, data/users.ts) and would
 * otherwise 300 the moment this query nests one level further to get the
 * RM's name.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";

// ── Self-service profile (the /onboarding/partner form) ─────────────────────
// A different surface from the admin list above: a partner completing their
// OWN record, not staff managing everyone's. `partners_self_update` (0021)
// scopes writes to `id = auth_partner_id()`; 0057 additionally blocks this
// path from touching status/tier/category/hierarchy columns, so the fields
// below are the complete, actually-writable set for a partner acting on
// their own row — not a client-side courtesy list.

export type MyPartnerProfile = {
  id: string;
  full_name: string;
  business_name: string | null;
  phone: string;
  email: string | null;
  pan: string | null;
  gstin: string | null;
  address_line1: string | null;
  state_id: string | null;
  status: string;
};

export function useMyPartnerProfile(appUserId: string | undefined) {
  return useQuery({
    queryKey: ["partners", "mine", appUserId],
    enabled: isSupabaseConfigured && Boolean(appUserId),
    queryFn: async (): Promise<MyPartnerProfile | null> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("partners")
        .select("id,full_name,business_name,phone,email,pan,gstin,address_line1,state_id,status")
        .eq("user_id", appUserId!)
        .is("deleted_at", null)
        .maybeSingle();
      if (error) throw toAppError(error);
      return data as MyPartnerProfile | null;
    },
  });
}

export type PartnerProfileEdit = Partial<{
  full_name: string;
  business_name: string | null;
  phone: string;
  email: string | null;
  pan: string | null;
  gstin: string | null;
  address_line1: string | null;
  state_id: string | null;
}>;

export function useUpdateMyPartnerProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, fields }: { id: string; fields: PartnerProfileEdit }) => {
      const supabase = requireSupabase();
      const { error } = await supabase.from("partners").update(fields).eq("id", id);
      if (error) throw toAppError(error);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["partners"] }),
  });
}

export type NewBankAccount = {
  partner_id: string;
  account_holder_name: string;
  bank_name: string;
  account_number: string;
  ifsc_code: string;
};

/** `partner_bank_write` (0021): the owning partner, or Finance. Replaces any
 *  existing primary account rather than accumulating one per submission —
 *  the onboarding form has one bank-details step, not a list manager. */
export function useSetMyBankAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: NewBankAccount) => {
      const supabase = requireSupabase();
      const { error: deactivateError } = await supabase
        .from("partner_bank_accounts")
        .update({ is_primary: false })
        .eq("partner_id", input.partner_id)
        .eq("is_primary", true);
      if (deactivateError) throw toAppError(deactivateError);

      const { error } = await supabase.from("partner_bank_accounts").insert({
        ...input,
        is_primary: true,
      });
      if (error) throw toAppError(error);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["partner_bank_accounts"] }),
  });
}

export type Partner = {
  id: string;
  partner_code: string;
  full_name: string;
  business_name: string | null;
  phone: string;
  alternate_phone: string | null;
  email: string | null;
  status: string;
  tier: string;
  category_name: string | null;
  rm_name: string | null;
  parent_partner_id: string | null;
  onboarded_on: string | null;
  created_at: string;
};

type Raw = {
  id: string;
  partner_code: string;
  full_name: string;
  business_name: string | null;
  phone: string;
  alternate_phone: string | null;
  email: string | null;
  status: string;
  tier: string;
  parent_partner_id: string | null;
  onboarded_on: string | null;
  created_at: string;
  partner_categories: { name: string } | null;
  employees: { users: { full_name: string } | null } | null;
};

const SELECT = `
  id, partner_code, full_name, business_name, phone, alternate_phone, email,
  status, tier, parent_partner_id, onboarded_on, created_at,
  partner_categories ( name ),
  employees!partners_relationship_manager_id_fkey (
    users!employees_user_id_fkey ( full_name )
  )
`;

function map(r: Raw): Partner {
  return {
    id: r.id,
    partner_code: r.partner_code,
    full_name: r.full_name,
    business_name: r.business_name,
    phone: r.phone,
    alternate_phone: r.alternate_phone,
    email: r.email,
    status: r.status,
    tier: r.tier,
    category_name: r.partner_categories?.name ?? null,
    rm_name: r.employees?.users?.full_name ?? null,
    parent_partner_id: r.parent_partner_id,
    onboarded_on: r.onboarded_on,
    created_at: r.created_at,
  };
}

/** RLS scopes the result: company-wide staff see all, an RM sees their own
 *  partners plus their team's, a partner sees itself and its sub-partners. */
export function usePartners(status?: string, search?: string) {
  return useQuery({
    queryKey: ["partners", "list", status ?? "all", search ?? ""],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<Partner[]> => {
      const supabase = requireSupabase();
      let q = supabase
        .from("partners")
        .select(SELECT)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(200);

      if (status && status !== "All") q = q.eq("status", status);
      if (search?.trim()) {
        const term = search.trim().replace(/[,()]/g, " ");
        q = q.or(
          `full_name.ilike.%${term}%,business_name.ilike.%${term}%,` +
            `partner_code.ilike.%${term}%,phone.ilike.%${term}%,email.ilike.%${term}%`,
        );
      }

      const { data, error } = await q;
      if (error) throw toAppError(error);
      return ((data ?? []) as unknown as Raw[]).map(map);
    },
  });
}

export type PartnerStats = {
  total: number;
  active: number;
  pending: number;
  suspended: number;
};

const PENDING_STATUSES = ["prospect", "registered", "kyc_pending", "agreement_pending"];
const SUSPENDED_STATUSES = ["suspended", "blacklisted", "expired", "inactive"];

export function usePartnerStats() {
  return useQuery({
    queryKey: ["partners", "stats"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<PartnerStats> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("partners")
        .select("status")
        .is("deleted_at", null);
      if (error) throw toAppError(error);

      const rows = (data ?? []) as Array<{ status: string }>;
      return {
        total: rows.length,
        active: rows.filter((r) => r.status === "active").length,
        pending: rows.filter((r) => PENDING_STATUSES.includes(r.status)).length,
        suspended: rows.filter((r) => SUSPENDED_STATUSES.includes(r.status)).length,
      };
    },
  });
}

/** `partners.edit`-gated by RLS (`partners_staff_write`); a partner may also
 *  update their own row (`partners_self_update`) but not their own status —
 *  the with-check there is column-blind, same caveat as leads before 0055,
 *  out of scope here since this screen is staff-facing only. */
export function useUpdatePartnerStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      status,
      reason,
    }: {
      id: string;
      status: string;
      reason?: string;
    }) => {
      const supabase = requireSupabase();
      const patch: Record<string, unknown> = { status };
      const today = new Date().toISOString().slice(0, 10);
      if (status === "active") patch.activated_on = today;
      if (status === "suspended") {
        patch.suspended_on = today;
        patch.suspension_reason = reason || null;
      }
      if (status === "blacklisted") {
        patch.blacklisted_on = today;
        patch.blacklist_reason = reason || null;
      }
      const { error } = await supabase.from("partners").update(patch).eq("id", id);
      if (error) throw toAppError(error);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["partners"] });
    },
  });
}
