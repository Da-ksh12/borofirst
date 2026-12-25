/**
 * Organisational reference data — departments, designations, org units,
 * active roles. All Tier 1 reference tables (0021: readable by every
 * authenticated user), used to drive real pickers in place of the invented,
 * hardcoded lists `CreateUserDialog.tsx` previously sent to
 * `admin-create-user` — none of which matched a real `roles`/`departments`
 * code, which is why user creation never actually completed.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { assertUpdated } from "@/data/client.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";
import { useAuthContext } from "@/hooks/use-iam.ts";

/**
 * The caller's own `company_id` — resolved from their `employees` row, not
 * guessed. `roles.company_id`/`departments.company_id` are NOT NULL with no
 * default-filling trigger, and this deployment genuinely has 3 rows in
 * `companies`, so "take the first one" would silently misfile new records
 * under the wrong company. `employees_read` RLS already lets a caller read
 * their own row.
 */
export function useMyCompanyId() {
  const auth = useAuthContext();
  const employeeId = auth?.employee?.id;
  return useQuery({
    queryKey: ["org", "my-company-id", employeeId],
    enabled: isSupabaseConfigured && Boolean(employeeId),
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<string | null> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("employees")
        .select("company_id")
        .eq("id", employeeId!)
        .maybeSingle();
      if (error) throw toAppError(error);
      return (data as { company_id: string } | null)?.company_id ?? null;
    },
  });
}

export type Department = { id: string; code: string; name: string };

export function useDepartments() {
  return useQuery({
    queryKey: ["departments"],
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<Department[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("departments")
        .select("id,code,name")
        .is("deleted_at", null)
        .order("name");
      if (error) throw toAppError(error);
      return (data ?? []) as Department[];
    },
  });
}

export type ManagedDepartment = Department & { is_active: boolean; employee_count: number };

/** Richer than `useDepartments()` (which only ever fed read-only pickers) —
 *  adds `is_active` and a headcount so the management dialog can show
 *  what deactivating a department would actually affect. */
export function useManagedDepartments() {
  return useQuery({
    queryKey: ["departments", "managed"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<ManagedDepartment[]> => {
      const supabase = requireSupabase();
      const [deptRes, empRes] = await Promise.all([
        supabase.from("departments").select("id,code,name,is_active").is("deleted_at", null).order("name"),
        supabase.from("employees").select("department_id").is("deleted_at", null),
      ]);
      if (deptRes.error) throw toAppError(deptRes.error);
      if (empRes.error) throw toAppError(empRes.error);

      const counts = new Map<string, number>();
      for (const row of (empRes.data ?? []) as Array<{ department_id: string }>) {
        counts.set(row.department_id, (counts.get(row.department_id) ?? 0) + 1);
      }
      return ((deptRes.data ?? []) as Array<Department & { is_active: boolean }>).map((d) => ({
        ...d,
        employee_count: counts.get(d.id) ?? 0,
      }));
    },
  });
}

export type NewDepartment = { code: string; name: string; description?: string | null };

export function useCreateDepartment() {
  const qc = useQueryClient();
  const companyId = useMyCompanyId();
  return useMutation({
    mutationFn: async (input: NewDepartment): Promise<string> => {
      if (!companyId.data) throw toAppError(new Error("Could not resolve your company — try again in a moment"));
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("departments")
        .insert({ ...input, company_id: companyId.data })
        .select("id")
        .single();
      if (error) throw toAppError(error);
      return (data as { id: string }).id;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["departments"] }),
  });
}

/** No hard delete: departments with historical employees/tasks/queues
 *  referencing them must not vanish from that history — deactivate instead,
 *  same reasoning as `product_categories`. */
export function useSetDepartmentActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("departments").update({ is_active: isActive }).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["departments"] }),
  });
}

export type Designation = { id: string; code: string; name: string; department_id: string; salary_min: number | null; salary_max: number | null };

export function useDesignations() {
  return useQuery({
    queryKey: ["designations"],
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<Designation[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("designations")
        .select("id,code,name,department_id,salary_min,salary_max")
        .is("deleted_at", null)
        .order("name");
      if (error) throw toAppError(error);
      return (data ?? []) as Designation[];
    },
  });
}

export type OrgUnit = { id: string; code: string; name: string; unit_type: string };

export function useOrgUnits() {
  return useQuery({
    queryKey: ["org_units"],
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<OrgUnit[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("org_units")
        .select("id,code,name,unit_type")
        .is("deleted_at", null)
        .order("name");
      if (error) throw toAppError(error);
      return (data ?? []) as OrgUnit[];
    },
  });
}

export type ActiveRole = { code: string; name: string; scope_level: string; is_system: boolean; role_permissions?: { count: number }[] };

/** Lightweight picker list — `useRoles()` in data/roles.ts additionally
 *  aggregates permission/user counts for the admin Roles page, which this
 *  doesn't need. */
export function useActiveRoles() {
  return useQuery({
    queryKey: ["roles", "active-picker"],
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<ActiveRole[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("roles")
        .select("code,name,scope_level,is_system,role_permissions(count)")
        .eq("is_active", true)
        .eq("principal_type", "employee")
        .is("deleted_at", null)
        .order("name");
      if (error) throw toAppError(error);
      return (data ?? []) as unknown as ActiveRole[];
    },
  });
}
