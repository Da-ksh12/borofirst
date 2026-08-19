/**
 * Users and staff administration.
 *
 * Replaces `api.users.*`. Two things changed materially in the move:
 *
 *  1. ROLES ARE PLURAL. Convex stored one `role` string per user. Postgres has
 *     `user_roles`, and Phase 05 seeded 54 roles across 818 mappings. A user
 *     genuinely holds several.
 *
 *  2. CREATING A USER IS A PRIVILEGED SERVER OPERATION. Convex could create the
 *     identity from client code. Creating a Supabase Auth user requires the
 *     service-role key, which must never reach the browser — so it goes through
 *     the `admin-create-user` Edge Function, which authorises the caller before
 *     acting.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { isSupabaseConfigured, env } from "@/lib/env.ts";
import { QK } from "@/realtime/registry.ts";

export type AppUser = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  status: string;
  principal_type: string;
  last_login_at: string | null;
  created_at: string;
  roles: string[];
  department: string | null;
  department_id: string | null;
  reporting_manager_id: string | null;
};

/** Row shape returned by the nested select below. */
type UserRow = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  status: string;
  principal_type: string;
  last_login_at: string | null;
  created_at: string;
  user_roles: Array<{ roles: { code: string } | null }> | null;
  employees: Array<{
    department_id: string | null;
    reporting_manager_id: string | null;
    departments: { name: string } | null;
  }> | null;
};

/**
 * One request with embedded resources rather than N+1 lookups.
 * PostgREST resolves the joins through the declared foreign keys — and here
 * it cannot guess which one: `employees` has three FKs to `users` (user_id,
 * created_by, updated_by), `user_roles` has two to `users` (user_id,
 * assigned_by), and `employees` has two to `departments` (department_id,
 * plus departments.head_employee_id pointing back). Every embed below is
 * qualified with the exact FK PostgREST's own error names — confirmed live
 * against production (this query returned 300 Multiple Choices for every
 * caller, always, before this fix; see docs/RUNTIME_APPLICATION_AUDIT.md RC-1).
 */
const USER_SELECT = `
  id, full_name, email, phone, status, principal_type, last_login_at, created_at,
  user_roles!user_roles_user_id_fkey!inner ( roles ( code ) ),
  employees!employees_user_id_fkey ( department_id, reporting_manager_id, departments!employees_department_id_fkey ( name ) )
`;

function mapUser(row: UserRow): AppUser {
  return {
    id: row.id,
    full_name: row.full_name,
    email: row.email,
    phone: row.phone,
    status: row.status,
    principal_type: row.principal_type,
    last_login_at: row.last_login_at,
    created_at: row.created_at,
    roles: (row.user_roles ?? [])
      .map((ur) => ur.roles?.code)
      .filter((c): c is string => Boolean(c)),
    department: row.employees?.[0]?.departments?.name ?? null,
    department_id: row.employees?.[0]?.department_id ?? null,
    reporting_manager_id: row.employees?.[0]?.reporting_manager_id ?? null,
  };
}

export function useUsers(search?: string) {
  return useQuery({
    queryKey: [...QK.employees, "list", search ?? ""],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<AppUser[]> => {
      const supabase = requireSupabase();
      let q = supabase
        .from("users")
        .select(USER_SELECT)
        .is("deleted_at", null)
        .order("full_name");

      if (search?.trim()) {
        const term = search.trim().replace(/[,()]/g, " ");
        q = q.or(`full_name.ilike.%${term}%,email.ilike.%${term}%,phone.ilike.%${term}%`);
      }

      const { data, error } = await q;
      if (error) throw toAppError(error);
      return ((data ?? []) as unknown as UserRow[]).map(mapUser);
    },
  });
}

export function useUserStats() {
  return useQuery({
    queryKey: [...QK.employees, "stats"],
    enabled: isSupabaseConfigured,
    queryFn: async () => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("users")
        .select("status, principal_type, user_roles!user_roles_user_id_fkey ( roles ( code ) )")
        .is("deleted_at", null);
      if (error) throw toAppError(error);

      // Cast through `unknown`: the hand-written Database type does not
      // describe the users→user_roles relationship, so PostgREST's inferred
      // type is a SelectQueryError. Generating types removes the need for this.
      const rows = (data ?? []) as unknown as Array<{
        status: string;
        principal_type: string;
        user_roles: Array<{ roles: { code: string } | null }> | null;
      }>;

      // Role distribution, for the breakdown chips. A user holds many roles, so
      // the counts here intentionally sum to MORE than `total`.
      const byRole: Record<string, number> = {};
      for (const r of rows) {
        for (const ur of r.user_roles ?? []) {
          const code = ur.roles?.code;
          if (code) byRole[code] = (byRole[code] ?? 0) + 1;
        }
      }

      return {
        byRole,
        total: rows.length,
        active: rows.filter((r) => r.status === "active").length,
        pending: rows.filter((r) => r.status.startsWith("pending")).length,
        suspended: rows.filter((r) => r.status === "suspended").length,
        employees: rows.filter((r) => r.principal_type === "employee").length,
        partners: rows.filter((r) => r.principal_type === "partner").length,
        customers: rows.filter((r) => r.principal_type === "customer").length,
      };
    },
  });
}

/** Employees who can be selected as a reporting manager. */
export function useManagers() {
  return useQuery({
    queryKey: [...QK.employees, "managers"],
    enabled: isSupabaseConfigured,
    queryFn: async () => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("employees")
        .select(
          "id, users!employees_user_id_fkey!inner(full_name), departments!employees_department_id_fkey(name)",
        )
        .is("deleted_at", null)
        .order("id");
      if (error) throw toAppError(error);

      return ((data ?? []) as unknown as Array<{
        id: string;
        users: { full_name: string } | null;
        departments: { name: string } | null;
      }>).map((e) => ({
        id: e.id,
        name: e.users?.full_name ?? "Unknown",
        department: e.departments?.name ?? null,
      }));
    },
  });
}

/**
 * The caller's team roster — `employees_read` RLS (0021) already scopes rows
 * to "my direct and indirect reports" for a team-level role via
 * `auth_team_scope()`, so a plain unfiltered select returns exactly "my team"
 * with no client-side ownership filter needed. No prior UI queried this table
 * this way. See docs/RUNTIME_APPLICATION_AUDIT.md RC-4.
 */
export type TeamMember = {
  id: string;
  name: string;
  email: string | null;
  status: string;
  department: string | null;
  designation: string | null;
  joined_on: string;
};

export function useMyTeam() {
  return useQuery({
    queryKey: [...QK.employees, "my-team"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<TeamMember[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("employees")
        .select(
          "id, status, joined_on, " +
            "users!employees_user_id_fkey!inner(full_name,email), " +
            "departments!employees_department_id_fkey(name), " +
            "designations!employees_designation_id_fkey(name)",
        )
        .is("deleted_at", null)
        .order("joined_on", { ascending: false });
      if (error) throw toAppError(error);

      return ((data ?? []) as unknown as Array<{
        id: string;
        status: string;
        joined_on: string;
        users: { full_name: string; email: string | null } | null;
        departments: { name: string } | null;
        designations: { name: string } | null;
      }>).map((e) => ({
        id: e.id,
        name: e.users?.full_name ?? "Unknown",
        email: e.users?.email ?? null,
        status: e.status,
        department: e.departments?.name ?? null,
        designation: e.designations?.name ?? null,
        joined_on: e.joined_on,
      }));
    },
  });
}

// ── Mutations ────────────────────────────────────────────────────────────────

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch: {
      full_name?: string;
      phone?: string | null;
      locale?: string;
      timezone?: string;
    }) => {
      const supabase = requireSupabase();
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw toAppError(new Error("Not signed in"));

      // RLS additionally restricts this to the caller's own row; the filter is
      // here so the statement is unambiguous, not as the security control.
      const { error } = await supabase
        .from("users")
        .update(patch)
        .eq("auth_user_id", auth.user.id);
      if (error) throw toAppError(error);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QK.employees });
    },
  });
}

/**
 * Update a user's profile and role assignment.
 *
 * Roles live in `user_roles`, not as a column on `users` — Borofirst users hold
 * several. Changing one is therefore a delete-then-insert against that table,
 * not a field update.
 *
 * There is no `grant_role()` RPC to call: Phase 05 audits role grants and
 * revocations at HIGH severity through a TRIGGER on `user_roles`, so writing
 * the rows directly is the audited path, not a way around it. RLS restricts who
 * may write them.
 */
export function useUpdateUserDetails() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      userId: string;
      full_name?: string;
      phone?: string;
      roleCode?: string;
      departmentId?: string;
      reportingManagerEmployeeId?: string | null;
    }) => {
      const supabase = requireSupabase();

      const patch: Record<string, unknown> = {};
      if (input.full_name) patch.full_name = input.full_name;
      if (input.phone !== undefined) patch.phone = input.phone || null;

      if (Object.keys(patch).length > 0) {
        const { error } = await supabase.from("users").update(patch).eq("id", input.userId);
        if (error) throw toAppError(error);
      }

      // Department and reporting manager live on `employees`, not `users` —
      // only touch that table when this user actually has an employee row
      // (a partner/customer wouldn't). The reporting-manager closure table
      // is rebuilt by a DB trigger (0019) on this update; nothing to
      // replicate client-side.
      if (input.departmentId !== undefined || input.reportingManagerEmployeeId !== undefined) {
        const employeePatch: Record<string, unknown> = {};
        if (input.departmentId !== undefined) employeePatch.department_id = input.departmentId;
        if (input.reportingManagerEmployeeId !== undefined) {
          employeePatch.reporting_manager_id = input.reportingManagerEmployeeId;
        }
        const { error: empError } = await supabase
          .from("employees")
          .update(employeePatch)
          .eq("user_id", input.userId);
        if (empError) throw toAppError(empError);
      }

      if (input.roleCode) {
        const { data: role, error: roleError } = await supabase
          .from("roles")
          .select("id")
          .eq("code", input.roleCode)
          .is("deleted_at", null)
          .maybeSingle();
        if (roleError) throw toAppError(roleError);
        if (!role) throw toAppError(new Error(`Unknown role: ${input.roleCode}`));

        // Replace rather than append: this control sets THE role. Appending
        // would silently accumulate authority a user was never meant to keep.
        const { error: delError } = await supabase
          .from("user_roles")
          .delete()
          .eq("user_id", input.userId);
        if (delError) throw toAppError(delError);

        const { error: insError } = await supabase
          .from("user_roles")
          .insert({ user_id: input.userId, role_id: (role as { id: string }).id });
        if (insError) throw toAppError(insError);
      }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QK.employees });
    },
  });
}

export function useSetUserStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const supabase = requireSupabase();
      const { error } = await supabase.from("users").update({ status }).eq("id", id);
      if (error) throw toAppError(error);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QK.employees });
    },
  });
}

/**
 * Exactly `admin-create-user`'s `CreateUserBody` (supabase/functions/
 * admin-create-user/index.ts) — camelCase, and `roleCode`/`departmentCode`/
 * `designationCode`/`orgUnitCode`/`employeeCode` are all required there, not
 * optional. The previous shape here (`full_name`, `role_codes: string[]`,
 * no designation/org unit/employee code at all) could never have matched:
 * confirmed live by calling the deployed function directly with each shape
 * — the old one 400s on the function's own field-presence check before it
 * even reaches role/department resolution.
 */
export type CreateUserInput = {
  email: string;
  fullName: string;
  phone?: string;
  roleCode: string;
  departmentCode: string;
  designationCode: string;
  orgUnitCode: string;
  employeeCode: string;
  reportingManagerEmployeeId?: string;
};

/**
 * Create a user.
 *
 * Goes through the `admin-create-user` Edge Function because minting an Auth
 * identity needs the service-role key. That key bypasses RLS entirely, so it
 * lives only in the function's environment — never in the browser bundle.
 *
 * ── Plain `fetch()`, not `supabase.functions.invoke()` ──────────────────────
 * Confirmed live: `functions.invoke()` fails in every real browser with
 *   "Request header field x-application-name is not allowed by
 *    Access-Control-Allow-Headers in preflight response"
 * The deployed function's CORS policy (`supabase/functions/_shared/cors.ts`)
 * allows exactly `authorization, x-client-info, apikey, content-type` — an
 * allow-list written before the installed supabase-js version started
 * attaching `x-application-name` to every Functions call, which the browser's
 * own CORS preflight then rejects before the request is ever sent. Fixing
 * the allow-list needs a function redeploy this environment cannot do (the
 * linked Supabase CLI session has no access to this project). Calling the
 * function directly, with only the headers CORS already permits, avoids the
 * SDK's extra header entirely and needs no deployment.
 */
export function useCreateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateUserInput) => {
      const supabase = requireSupabase();
      const { data: session } = await supabase.auth.getSession();
      const token = session.session?.access_token;
      if (!token) throw toAppError(new Error("Not signed in"));

      const res = await fetch(`${env.VITE_SUPABASE_URL}/functions/v1/admin-create-user`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: env.VITE_SUPABASE_ANON_KEY!,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(input),
      });

      const body = (await res.json().catch(() => null)) as
        | { userId: string; email: string; status: string }
        | { error?: { message?: string } }
        | null;

      if (!res.ok) {
        const message =
          (body && "error" in body && body.error?.message) || `Request failed (${res.status})`;
        throw toAppError(new Error(message));
      }
      return body as { userId: string; email: string; status: string };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QK.employees });
    },
  });
}

/** Active (non-deactivated) role definitions — for admin summary tiles. */
export function useRolesCount() {
  return useQuery({
    queryKey: ["roles", "count"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<number> => {
      const supabase = requireSupabase();
      const { count, error } = await supabase
        .from("roles")
        .select("id", { count: "exact", head: true })
        .eq("is_active", true);
      if (error) throw toAppError(error);
      return count ?? 0;
    },
  });
}

/** Sessions with no `ended_at` — genuinely live, not merely "logged in once". */
export function useActiveSessionsCount() {
  return useQuery({
    queryKey: ["user_sessions", "active-count"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<number> => {
      const supabase = requireSupabase();
      const { count, error } = await supabase
        .from("user_sessions")
        .select("id", { count: "exact", head: true })
        .is("ended_at", null);
      if (error) throw toAppError(error);
      return count ?? 0;
    },
  });
}
