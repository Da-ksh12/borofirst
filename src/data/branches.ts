/**
 * Branch management — `org_units` filtered to `unit_type = 'branch'`.
 *
 * There is no separate `branches` table. `org_units` is deliberately one
 * self-referencing tree for company/zone/region/area/branch (0002: "the
 * hierarchy [must be] reconfigurable by administrators, so it is one tree
 * rather than four fixed tables"), and every operational table that needs
 * branch attribution already carries `org_unit_id` — employees, partners,
 * customers, leads, applications. Branch-based data scope is already
 * enforced by `can_access_case()` / `auth_org_unit_scope()` (0020) via the
 * `org_unit_closure` table; this file adds no new scoping, it reads what's
 * already there.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { assertUpdated } from "@/data/client.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";
import { useMyCompanyId } from "./org.ts";

export type Branch = {
  id: string;
  code: string;
  name: string;
  parent_id: string | null;
  parent_name: string | null;
  address: string | null;
  state_id: string | null;
  state_name: string | null;
  district_id: string | null;
  district_name: string | null;
  city_id: string | null;
  city_name: string | null;
  pincode: string | null;
  phone: string | null;
  email: string | null;
  opened_on: string | null;
  head_employee_id: string | null;
  head_employee_name: string | null;
  is_active: boolean;
  employee_count: number;
  created_at: string;
};

type BranchRow = {
  id: string;
  code: string;
  name: string;
  parent_id: string | null;
  address: string | null;
  state_id: string | null;
  district_id: string | null;
  city_id: string | null;
  pincode: string | null;
  phone: string | null;
  email: string | null;
  opened_on: string | null;
  head_employee_id: string | null;
  is_active: boolean;
  created_at: string;
  state: { name: string } | null;
  district: { name: string } | null;
  city: { name: string } | null;
};

// `parent` is deliberately NOT embedded via `org_units!<fkey>(...)` — the
// self-referencing FK has no stable name PostgREST resolves reliably
// (found live: PGRST200, "no matches" for the guessed default), so parent
// names are joined client-side from a flat org_units fetch instead.
const BRANCH_SELECT = `
  id, code, name, parent_id, address, state_id, district_id, city_id,
  pincode, phone, email, opened_on, head_employee_id, is_active, created_at,
  state:states ( name ),
  district:districts ( name ),
  city:cities ( name )
`;

export function useBranches() {
  return useQuery({
    queryKey: ["org_units", "branches"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<Branch[]> => {
      const supabase = requireSupabase();
      const [branchRes, empRes, allUnitsRes] = await Promise.all([
        supabase
          .from("org_units")
          .select(BRANCH_SELECT)
          .eq("unit_type", "branch")
          .is("deleted_at", null)
          .order("name"),
        supabase
          .from("employees")
          .select("id, org_unit_id, users!employees_user_id_fkey!inner(full_name)")
          .is("deleted_at", null),
        supabase.from("org_units").select("id, name").is("deleted_at", null),
      ]);
      if (branchRes.error) throw toAppError(branchRes.error);
      if (empRes.error) throw toAppError(empRes.error);
      if (allUnitsRes.error) throw toAppError(allUnitsRes.error);

      const employees = (empRes.data ?? []) as unknown as Array<{
        id: string; org_unit_id: string; users: { full_name: string } | null;
      }>;
      const counts = new Map<string, number>();
      const employeeNames = new Map<string, string>();
      for (const row of employees) {
        counts.set(row.org_unit_id, (counts.get(row.org_unit_id) ?? 0) + 1);
        employeeNames.set(row.id, row.users?.full_name ?? "Unknown");
      }
      const unitNames = new Map<string, string>();
      for (const row of (allUnitsRes.data ?? []) as Array<{ id: string; name: string }>) {
        unitNames.set(row.id, row.name);
      }

      return ((branchRes.data ?? []) as unknown as BranchRow[]).map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        parent_id: r.parent_id,
        parent_name: r.parent_id ? (unitNames.get(r.parent_id) ?? null) : null,
        address: r.address,
        state_id: r.state_id,
        state_name: r.state?.name ?? null,
        district_id: r.district_id,
        district_name: r.district?.name ?? null,
        city_id: r.city_id,
        city_name: r.city?.name ?? null,
        pincode: r.pincode,
        phone: r.phone,
        email: r.email,
        opened_on: r.opened_on,
        head_employee_id: r.head_employee_id,
        head_employee_name: r.head_employee_id ? (employeeNames.get(r.head_employee_id) ?? null) : null,
        is_active: r.is_active,
        employee_count: counts.get(r.id) ?? 0,
        created_at: r.created_at,
      }));
    },
  });
}

/** Zones/regions/areas a new branch can sit under — a branch is never its own parent tree root. */
export function useBranchParentOptions() {
  return useQuery({
    queryKey: ["org_units", "parent-options"],
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<{ id: string; name: string; unit_type: string }[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("org_units")
        .select("id, name, unit_type")
        .in("unit_type", ["zone", "region", "area", "company"])
        .is("deleted_at", null)
        .order("unit_type")
        .order("name");
      if (error) throw toAppError(error);
      return (data ?? []) as { id: string; name: string; unit_type: string }[];
    },
  });
}

export type NewBranch = {
  code: string;
  name: string;
  parent_id: string;
  address?: string | null;
  state_id?: string | null;
  district_id?: string | null;
  city_id?: string | null;
  pincode?: string | null;
  phone?: string | null;
  email?: string | null;
  head_employee_id?: string | null;
};

/** `org_units` write RLS: `is_super_admin() OR settings.configure` (0021). */
export function useCreateBranch() {
  const qc = useQueryClient();
  const companyId = useMyCompanyId();
  return useMutation({
    mutationFn: async (input: NewBranch): Promise<string> => {
      if (!companyId.data) throw toAppError(new Error("Could not resolve your company — try again in a moment"));
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("org_units")
        .insert({ ...input, unit_type: "branch", company_id: companyId.data })
        .select("id")
        .single();
      if (error) throw toAppError(error);
      return (data as { id: string }).id;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["org_units"] }),
  });
}

export type BranchUpdate = Partial<Omit<NewBranch, "parent_id">> & { parent_id?: string };

export function useUpdateBranch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: BranchUpdate }) => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("org_units").update(patch).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["org_units"] }),
  });
}

export function useSetBranchActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("org_units").update({ is_active: isActive }).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["org_units"] }),
  });
}

export type SalesHierarchyLevel = { employee_id: string; name: string };
export type SalesHierarchy = Partial<Record<"bsm" | "rsm" | "zsm" | "nsm", SalesHierarchyLevel>>;

/**
 * Who a branch's chain of command actually resolves to — BSM/RSM/ZSM/NSM —
 * derived from the branch head's own reporting line
 * (`employee_hierarchy_closure`), not a separate field on the branch. There
 * is no "assign an NSM to this branch" column: the org_units tree only goes
 * up to zone/region, and NSM is a company-wide role positioned via the
 * EMPLOYEE reporting chain instead (see 0073_sales_hierarchy_resolver.sql).
 * Setting the branch head's manager correctly (Users → Reporting Manager)
 * is what "assigns" the chain; this just makes the result visible.
 */
export function useBranchSalesHierarchy(headEmployeeId: string | null | undefined) {
  return useQuery({
    queryKey: ["org_units", "sales-hierarchy", headEmployeeId ?? null],
    enabled: isSupabaseConfigured && Boolean(headEmployeeId),
    queryFn: async (): Promise<SalesHierarchy> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.rpc("resolve_sales_hierarchy", {
        p_employee_id: headEmployeeId,
      });
      if (error) throw toAppError(error);
      return (data ?? {}) as SalesHierarchy;
    },
  });
}
