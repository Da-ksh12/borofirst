/**
 * Roles & Permissions.
 *
 * `/roles` used to redirect to `UsersPage` — a stub, not a bug (see
 * docs/RUNTIME_APPLICATION_AUDIT.md RC-2). Built here against the real RBAC
 * tables this session has worked with throughout: `roles`, `permissions`,
 * `role_permissions`, `user_roles`.
 *
 * ── Three separate authorisation boundaries, not one ────────────────────────
 * RLS draws a real distinction the UI must not flatten:
 *   - `roles` itself (name/description/scope/active) — `roles_admin_write`
 *     (0021): `is_super_admin() OR has_permission('settings','configure')`.
 *   - `role_permissions` (which permissions a role holds) —
 *     `role_permissions_write` (0021): `is_super_admin()` ONLY, no
 *     alternate path. Stricter on purpose: this is the actual authority
 *     grant, not metadata about it.
 *   - `user_roles` (who holds a role) — `user_roles_write` (0021):
 *     `is_super_admin() OR has_permission('roles','edit')`.
 * Each mutation below is gated to match, not to a single blanket "admin" flag.
 *
 * ── `roles.create`/`roles.delete` exist in the permission catalog but are
 * not what RLS actually checks for `roles` — `roles_admin_write` checks
 * `settings.configure`, confirmed by reading the policy directly. This
 * mirrors the `leads.assign` gap fixed in migration 0055: a catalog entry is
 * not proof of enforcement. This page gates its buttons on what RLS actually
 * enforces, not on the aspirational permission name, and does not attempt to
 * "fix" the mismatch here — that is a separate decision for a separate pass.
 *
 * `roles.company_id` is NOT NULL with no default-filling trigger, and there
 * are genuinely 3 rows in `companies` — "take the first one" would silently
 * misfile a new role under the wrong company. `useCreateRole`/
 * `useCreateDepartment` resolve it from the CALLER's own `employees.company_id`
 * instead (`employees_read` RLS already lets a caller read their own row),
 * the same company their other work is already scoped to.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { assertUpdated } from "@/data/client.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";
import { useMyCompanyId } from "./org.ts";

export type Role = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  scope_level: string;
  principal_type: string;
  is_system: boolean;
  is_active: boolean;
  permission_count: number;
  user_count: number;
};

export function useRoles() {
  return useQuery({
    queryKey: ["roles", "list"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<Role[]> => {
      const supabase = requireSupabase();
      const [rolesRes, rpRes, urRes] = await Promise.all([
        supabase
          .from("roles")
          .select("id,code,name,description,scope_level,principal_type,is_system,is_active")
          .is("deleted_at", null)
          .order("name"),
        supabase.from("role_permissions").select("role_id"),
        supabase.from("user_roles").select("role_id"),
      ]);
      if (rolesRes.error) throw toAppError(rolesRes.error);
      if (rpRes.error) throw toAppError(rpRes.error);
      if (urRes.error) throw toAppError(urRes.error);

      const permCounts: Record<string, number> = {};
      for (const r of (rpRes.data ?? []) as Array<{ role_id: string }>) {
        permCounts[r.role_id] = (permCounts[r.role_id] ?? 0) + 1;
      }
      const userCounts: Record<string, number> = {};
      for (const r of (urRes.data ?? []) as Array<{ role_id: string }>) {
        userCounts[r.role_id] = (userCounts[r.role_id] ?? 0) + 1;
      }

      return ((rolesRes.data ?? []) as Array<Omit<Role, "permission_count" | "user_count">>).map(
        (r) => ({
          ...r,
          permission_count: permCounts[r.id] ?? 0,
          user_count: userCounts[r.id] ?? 0,
        }),
      );
    },
  });
}

export type PermissionRow = {
  id: string;
  code: string;
  resource: string;
  action: string;
  module: string | null;
};

/** Full catalog — reference data, readable by every authenticated user. */
export function useAllPermissions() {
  return useQuery({
    queryKey: ["permissions", "all"],
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<PermissionRow[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("permissions")
        .select("id,code,resource,action,module")
        .eq("is_active", true)
        .order("resource")
        .order("action");
      if (error) throw toAppError(error);
      return (data ?? []) as PermissionRow[];
    },
  });
}

/** Permission ids currently granted to one role. */
export function useRolePermissionIds(roleId: string | undefined) {
  return useQuery({
    queryKey: ["role_permissions", roleId],
    enabled: isSupabaseConfigured && Boolean(roleId),
    queryFn: async (): Promise<Set<string>> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("role_permissions")
        .select("permission_id")
        .eq("role_id", roleId!);
      if (error) throw toAppError(error);
      return new Set((data ?? []).map((r) => (r as { permission_id: string }).permission_id));
    },
  });
}

export type RoleUser = {
  id: string;
  full_name: string;
  email: string | null;
  status: string;
};

/** Users currently holding one role — `user_roles_read` scopes this. */
export function useRoleUsers(roleId: string | undefined) {
  return useQuery({
    queryKey: ["user_roles", "by-role", roleId],
    enabled: isSupabaseConfigured && Boolean(roleId),
    queryFn: async (): Promise<RoleUser[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("user_roles")
        .select("users!user_roles_user_id_fkey(id,full_name,email,status)")
        .eq("role_id", roleId!);
      if (error) throw toAppError(error);
      return ((data ?? []) as unknown as Array<{ users: RoleUser | null }>)
        .map((r) => r.users)
        .filter((u): u is RoleUser => u !== null);
    },
  });
}

/** Whose work a role can see. A role's ticks decide the buttons; its scope decides the rows. */
export const SCOPE_CHOICES = [
  { value: "self", label: "Self — only their own work", hint: "Records assigned to them, and nothing else." },
  { value: "team", label: "Team — their own + people reporting to them", hint: "Needs a reporting manager set on each person." },
  { value: "branch", label: "Branch — everything in their branch", hint: "Includes records nobody owns yet." },
  { value: "department", label: "Department — everything in their department", hint: "" },
  { value: "company", label: "Company — everything", hint: "" },
] as const;
export const scopeLabel = (v: string) => SCOPE_CHOICES.find((s) => s.value === v)?.label.split(" — ")[0] ?? v;

/** Change whose work a role sees. `roles_admin_write`: is_super_admin() OR settings.configure. */
export function useSetRoleScope() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, scope }: { id: string; scope: string }) => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("roles").update({ scope_level: scope }).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["roles"] }),
  });
}

/** `roles_admin_write`: is_super_admin() OR settings.configure. */
export function useSetRoleActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("roles").update({ is_active: isActive }).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["roles"] }),
  });
}

/** `role_permissions_write`: is_super_admin() only — no alternate path. */
export function useGrantPermission() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ roleId, permissionId }: { roleId: string; permissionId: string }) => {
      const supabase = requireSupabase();
      const { error } = await supabase
        .from("role_permissions")
        .insert({ role_id: roleId, permission_id: permissionId });
      if (error) throw toAppError(error);
    },
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["role_permissions", vars.roleId] });
      void qc.invalidateQueries({ queryKey: ["roles", "list"] });
    },
  });
}

export type NewRole = {
  code: string;
  name: string;
  description?: string | null;
  principal_type: string;
  scope_level: string;
};

/** `roles_admin_write`: is_super_admin() OR settings.configure. */
export function useCreateRole() {
  const qc = useQueryClient();
  const companyId = useMyCompanyId();
  return useMutation({
    mutationFn: async (input: NewRole): Promise<string> => {
      if (!companyId.data) throw toAppError(new Error("Could not resolve your company — try again in a moment"));
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("roles")
        .insert({ ...input, company_id: companyId.data })
        .select("id")
        .single();
      if (error) throw toAppError(error);
      return (data as { id: string }).id;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["roles"] }),
  });
}

/**
 * Soft delete. Blocked for `is_system` roles (schema-documented: "System
 * roles cannot be deleted or renamed by administrators") and left to the
 * caller to block client-side when the role still has holders — deleting a
 * role out from under users who hold it would leave them with a dangling
 * grant, the same class of problem `product_categories`/`departments`
 * avoid by deactivating instead. This is a genuine delete (not
 * deactivate-only) because, unlike departments, a role with zero holders and
 * zero permission grants has no history worth preserving.
 */
export function useDeleteRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("roles").update({ deleted_at: new Date().toISOString(), is_active: false }).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["roles"] }),
  });
}

export function useRevokePermission() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ roleId, permissionId }: { roleId: string; permissionId: string }) => {
      const supabase = requireSupabase();
      const { error } = await supabase
        .from("role_permissions")
        .delete()
        .eq("role_id", roleId)
        .eq("permission_id", permissionId);
      if (error) throw toAppError(error);
    },
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["role_permissions", vars.roleId] });
      void qc.invalidateQueries({ queryKey: ["roles", "list"] });
    },
  });
}
