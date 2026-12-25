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
import { assertUpdated, readAllPages } from "@/data/client.ts";
import { isSupabaseConfigured, env } from "@/lib/env.ts";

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
      const { data, error } = await supabase.from("partners").update(fields).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data);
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
  user_id: string | null;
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
  user_id: string | null;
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
  id, user_id, partner_code, full_name, business_name, phone, alternate_phone, email,
  status, tier, parent_partner_id, onboarded_on, created_at,
  partner_categories ( name ),
  employees!partners_relationship_manager_id_fkey (
    users!employees_user_id_fkey ( full_name )
  )
`;

function map(r: Raw): Partner {
  return {
    id: r.id,
    user_id: r.user_id,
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

/**
 * The Channel Partners screens list channel partners only. Branch team partners (NSM, ZSM, RSM, BSM) are
 * part of the sales team and are managed under Our Team Management.
 */
export const BRANCH_TEAM_CODES = ["BRANCH_NSM", "BRANCH_ZSM", "BRANCH_RSM", "BRANCH_BSM"];
let branchTeamIds: Promise<string[]> | null = null;
export function branchTeamCategoryIds(): Promise<string[]> {
  branchTeamIds ??= (async () => {
    const { data } = await requireSupabase().from("partner_categories").select("id").in("code", BRANCH_TEAM_CODES);
    return ((data ?? []) as { id: string }[]).map((r) => r.id);
  })();
  return branchTeamIds;
}
export const channelOnly = (ids: string[]) => (ids.length ? `category_id.is.null,category_id.not.in.(${ids.join(",")})` : null);

/** RLS scopes the result: company-wide staff see all, an RM sees their own
 *  partners plus their team's, a partner sees itself and its sub-partners. */
export function usePartners(status?: string, search?: string) {
  return useQuery({
    queryKey: ["partners", "list", status ?? "all", search ?? ""],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<Partner[]> => {
      const supabase = requireSupabase();
      const only = channelOnly(await branchTeamCategoryIds());
      let q = supabase
        .from("partners")
        .select(SELECT)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(200);
      if (only) q = q.or(only);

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
      const only = channelOnly(await branchTeamCategoryIds());
      const rows = await readAllPages<{ status: string }>((a, b) => {
        let sq = supabase.from("partners").select("status").is("deleted_at", null);
        if (only) sq = sq.or(only);
        return sq.order("id").range(a, b);
      });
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
      const { data, error } = await supabase.from("partners").update(patch).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["partners"] });
    },
  });
}

// ── Create a brand-new partner (admin flow) ─────────────────────────────────
// Same reasoning as useCreateUser (data/users.ts): a plain fetch(), not
// supabase.functions.invoke(), sidesteps the SDK's extra `x-application-name`
// header which the deployed function's CORS allow-list does not include.

export type PartnerCategory = { id: string; code: string; name: string };

export function usePartnerCategories() {
  return useQuery({
    queryKey: ["partner-categories"],
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<PartnerCategory[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("partner_categories")
        .select("id,code,name")
        .order("name");
      if (error) throw toAppError(error);
      return (data ?? []) as PartnerCategory[];
    },
  });
}

/** Active partners eligible to be a Master DSA parent — every partner is a
 *  valid parent in principle, so this is deliberately unfiltered by category;
 *  the UI just needs someone to search against. */
export function usePartnerPickerOptions() {
  return useQuery({
    queryKey: ["partners", "picker"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<{ id: string; full_name: string; partner_code: string }[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("partners")
        .select("id,full_name,partner_code")
        .is("deleted_at", null)
        .order("full_name")
        .limit(500);
      if (error) throw toAppError(error);
      return (data ?? []) as { id: string; full_name: string; partner_code: string }[];
    },
  });
}

export type CreatePartnerInput = {
  email: string;
  fullName: string;
  phone: string;
  password: string;
  businessName?: string;
  categoryCode: string;
  relationshipManagerEmployeeId?: string;
  parentPartnerId?: string;
  orgUnitId?: string;
};

export function useCreatePartner() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreatePartnerInput) => {
      const supabase = requireSupabase();
      const { data: session } = await supabase.auth.getSession();
      const token = session.session?.access_token;
      if (!token) throw toAppError(new Error("Not signed in"));

      const res = await fetch(`${env.VITE_SUPABASE_URL}/functions/v1/admin-create-partner`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: env.VITE_SUPABASE_ANON_KEY!,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(input),
      });

      const body = (await res.json().catch(() => null)) as
        | { data: { partnerId: string; userId: string; email: string; status: string } }
        | { error?: { message?: string } }
        | null;

      if (!res.ok) {
        const message =
          (body && "error" in body && body.error?.message) || `Request failed (${res.status})`;
        throw toAppError(new Error(message));
      }
      // ok() (_shared/response.ts) wraps every success body in { data } —
      // found live while testing this function: the unwrapped shape made
      // result.email undefined in the success toast.
      return (body as { data: { partnerId: string; userId: string; email: string; status: string } }).data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["partners"] });
    },
  });
}

