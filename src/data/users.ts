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
import { AppError, toAppError } from "@/lib/errors.ts";
import { assertUpdated, readAllPages } from "@/data/client.ts";
import { isSupabaseConfigured, env } from "@/lib/env.ts";
import { QK } from "@/realtime/registry.ts";
import { useIam } from "@/hooks/use-iam.ts";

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
  /** Full role names, in the same order as `roles` (codes), like "Branch Sales Manager". */
  role_names: string[];
  department: string | null;
  department_id: string | null;
  designation: string | null;
  designation_id: string | null;
  reporting_manager_id: string | null;
  org_unit_id: string | null;
  org_unit_name: string | null;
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
  user_roles: Array<{ roles: { code: string; name: string | null } | null }> | null;
  /**
   * A person has at most one employee record (employees.user_id is unique), and PostgREST then returns that
   * one record as an OBJECT, not a list. Reading it as a list showed every Department and Branch as blank.
   */
  employees: EmployeeEmbed | EmployeeEmbed[] | null;
};
type EmployeeEmbed = {
  department_id: string | null;
  reporting_manager_id: string | null;
  org_unit_id: string | null;
  departments: { name: string } | null;
  org_units: { name: string } | null;
  designation_id: string | null;
  designations: { name: string } | null;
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
  user_roles!user_roles_user_id_fkey!inner ( roles ( code, name ) ),
  employees!employees_user_id_fkey (
    department_id, reporting_manager_id, org_unit_id, designation_id,
    designations!employees_designation_id_fkey ( name ),
    departments!employees_department_id_fkey ( name ),
    org_units!employees_org_unit_id_fkey ( name )
  )
`;
// ↑ The FK is named on purpose. `employees` and `org_units` have TWO
// relationships (employees.org_unit_id, and org_units.head_employee_id added for
// branch management). Without the hint PostgREST answers HTTP 300 / PGRST201 and
// the whole Users page loaded with no rows.

function mapUser(row: UserRow): AppUser {
  const emp: EmployeeEmbed | null = Array.isArray(row.employees) ? row.employees[0] ?? null : row.employees ?? null;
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
    role_names: (row.user_roles ?? [])
      .filter((ur) => ur.roles?.code)
      .map((ur) => ur.roles!.name?.trim() || ur.roles!.code),
    department: emp?.departments?.name ?? null,
    department_id: emp?.department_id ?? null,
    designation: emp?.designations?.name ?? null,
    designation_id: emp?.designation_id ?? null,
    reporting_manager_id: emp?.reporting_manager_id ?? null,
    org_unit_id: emp?.org_unit_id ?? null,
    org_unit_name: emp?.org_units?.name ?? null,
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
      const data = await readAllPages<unknown>((a, b) => supabase
        .from("users")
        .select("status, principal_type, user_roles!user_roles_user_id_fkey ( roles ( code ) )")
        .is("deleted_at", null).order("id").range(a, b));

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
          "id, org_unit_id, users!employees_user_id_fkey!inner(full_name), departments!employees_department_id_fkey(name), " +
            "org_units!employees_org_unit_id_fkey(name,unit_type), designations!employees_designation_id_fkey(name)",
        )
        .is("deleted_at", null)
        .order("id");
      if (error) throw toAppError(error);

      return ((data ?? []) as unknown as Array<{
        id: string;
        org_unit_id: string | null;
        users: { full_name: string } | null;
        departments: { name: string } | null;
        org_units: { name: string; unit_type: string } | null;
        designations: { name: string } | null;
      }>).map((e) => ({
        id: e.id,
        name: e.users?.full_name ?? "Unknown",
        department: e.departments?.name ?? null,
        orgUnitId: e.org_unit_id ?? null,
        unitName: e.org_units?.name ?? null,
        unitType: e.org_units?.unit_type ?? null,
        designation: e.designations?.name ?? null,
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
  /** Full role names ("Relationship Manager"). null = the roles could not be read, use the designation instead. */
  roles: string[] | null;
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

      // Roles come from team_member_roles() (0097): a manager cannot read other people's user_roles directly.
      // Until that file has been run on the database the call fails; then roles stay null and the page
      // falls back to designations.
      let rolesByEmployee: Map<string, string[]> | null = null;
      const rr = await (supabase as unknown as {
        rpc: (fn: string) => Promise<{ data: Array<{ employee_id: string; role_code: string; role_name: string | null }> | null; error: unknown }>;
      }).rpc("team_member_roles");
      if (!rr.error) {
        rolesByEmployee = new Map();
        for (const r of rr.data ?? []) {
          const list = rolesByEmployee.get(r.employee_id) ?? [];
          list.push(r.role_name?.trim() || r.role_code);
          rolesByEmployee.set(r.employee_id, list);
        }
      }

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
        roles: rolesByEmployee ? (rolesByEmployee.get(e.id) ?? []).sort() : null,
        joined_on: e.joined_on,
      }));
    },
  });
}

// ── Mutations ────────────────────────────────────────────────────────────────

export function useUpdateProfile() {
  const qc = useQueryClient();
  const { refresh } = useIam();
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
      // The sidebar/topnav render the name from the IAM context
      // (`get_my_auth_context()`), not from the employees list — without
      // this, a name change only appeared after a full page reload.
      void refresh();
    },
  });
}

/**
 * Profile photo. The `profile-images` bucket and its RLS were already real —
 * `profile_images_owner_write`/`_update` require the object path's first
 * segment to equal `auth.uid()`, and the Camera button on Settings had never
 * been wired to call any of it (no onClick at all). One fixed path per
 * person (`{authUid}/avatar.<ext>`, upsert) so re-uploading replaces rather
 * than accumulates orphaned files.
 */
export function useUploadAvatar() {
  const qc = useQueryClient();
  const { refresh } = useIam();
  return useMutation({
    mutationFn: async (file: File) => {
      const supabase = requireSupabase();
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw toAppError(new Error("Not signed in"));

      const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      // A new name each time: the old picture could otherwise stay in the browser's cache for an hour after changing it.
      const path = `${auth.user.id}/avatar-${Date.now()}.${ext}`;
      const { data: prev } = await supabase.from("users").select("avatar_path").eq("auth_user_id", auth.user.id).maybeSingle();

      const { error: uploadError } = await supabase.storage
        .from("profile-images")
        .upload(path, file, { upsert: true, contentType: file.type });
      if (uploadError) throw toAppError(uploadError);

      const { error: updateError } = await supabase
        .from("users")
        .update({ avatar_path: path })
        .eq("auth_user_id", auth.user.id);
      if (updateError) throw toAppError(updateError);

      // Tidy up the previous picture (best effort — a leftover file is harmless).
      const old = (prev as { avatar_path?: string | null } | null)?.avatar_path;
      if (old && old !== path) void supabase.storage.from("profile-images").remove([old]);

      return path;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QK.employees });
      void qc.invalidateQueries({ queryKey: ["avatar-url"] });
      // Puts `avatar_path` into the IAM context so the sidebar/topnav (which
      // read from it, not the employees list) can resolve the new photo.
      void refresh();
    },
  });
}

/** Bucket is RLS-gated, not flagged public at the bucket level — a signed
 *  URL is the reliable way to display it regardless of that flag. */
export function useAvatarUrl(avatarPath: string | null | undefined) {
  return useQuery({
    queryKey: ["avatar-url", avatarPath],
    enabled: isSupabaseConfigured && Boolean(avatarPath),
    staleTime: 50 * 60 * 1000,
    queryFn: async (): Promise<string | null> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.storage
        .from("profile-images")
        .createSignedUrl(avatarPath!, 60 * 60);
      if (error) throw toAppError(error);
      return data?.signedUrl ?? null;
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
      designationId?: string;
      orgUnitId?: string;
      reportingManagerEmployeeId?: string | null;
    }) => {
      const supabase = requireSupabase();

      const patch: Record<string, unknown> = {};
      if (input.full_name) patch.full_name = input.full_name;
      if (input.phone !== undefined) patch.phone = input.phone || null;

      if (Object.keys(patch).length > 0) {
        const { data, error } = await supabase.from("users").update(patch).eq("id", input.userId).select("id");
        if (error) throw toAppError(error);
        assertUpdated(data);
      }

      // Department and reporting manager live on `employees`, not `users` —
      // only touch that table when this user actually has an employee row
      // (a partner/customer wouldn't). The reporting-manager closure table
      // is rebuilt by a DB trigger (0019) on this update; nothing to
      // replicate client-side.
      if (
        input.departmentId !== undefined ||
        input.designationId !== undefined ||
        input.orgUnitId !== undefined ||
        input.reportingManagerEmployeeId !== undefined
      ) {
        const employeePatch: Record<string, unknown> = {};
        if (input.departmentId !== undefined) employeePatch.department_id = input.departmentId;
        if (input.designationId !== undefined) employeePatch.designation_id = input.designationId;
        if (input.orgUnitId !== undefined) employeePatch.org_unit_id = input.orgUnitId;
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
      const { data, error } = await supabase.from("users").update({ status }).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QK.employees });
    },
  });
}

/**
 * Soft delete. `users.deleted_at` already exists and every read path already
 * filters on it (`.is("deleted_at", null)`) — a deleted user simply stops
 * appearing anywhere, the same way a deleted lead or product does, without
 * losing the historical record (audit trail, past assignments, etc.) a hard
 * DELETE would break via cascading FKs. `users_admin_write` RLS (0021) gates
 * this the same as every other write here: is_super_admin() or users.edit.
 */
export function useDeleteUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const supabase = requireSupabase();
      const { error } = await supabase
        .from("users")
        .update({ deleted_at: new Date().toISOString(), status: "inactive" })
        .eq("id", id);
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
  password: string;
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
const SESSION_GONE =
  "Your sign-in is no longer active on the server (it was ended or has expired). Please sign out and sign in again, then try once more.";

/**
 * A fresh, server-checked access token for calling an Edge Function.
 *
 * Loading lists and records only needs the saved token to be well-formed, so a sign-in the server has already ended
 * (signed out elsewhere, expired, revoked) still looks fine on screen. The account-creating function asks the server,
 * and answers "a valid session is required". So ask the server FIRST, renew the sign-in if it can be renewed, and
 * if it cannot, say so in plain words instead of failing mid-way.
 */
async function liveAccessToken(): Promise<string> {
  const supabase = requireSupabase();
  const check = await supabase.auth.getUser();
  if (check.error || !check.data.user) {
    const renewed = await supabase.auth.refreshSession();
    if (renewed.error || !renewed.data.session) throw new AppError("UNAUTHENTICATED", SESSION_GONE, check.error ?? renewed.error, true);
    return renewed.data.session.access_token;
  }
  const { data: s } = await supabase.auth.getSession();
  if (!s.session?.access_token) throw new AppError("UNAUTHENTICATED", SESSION_GONE, null, true);
  return s.session.access_token;
}

/** The function's own refusal, in words a person can act on. */
function functionError(status: number, body: { error?: { code?: string; message?: string } } | null): AppError {
  const code = body?.error?.code;
  const message = body?.error?.message ?? `Request failed (${status})`;
  if (status === 401 || code === "UNAUTHENTICATED") return new AppError("UNAUTHENTICATED", SESSION_GONE, null, true);
  if (code === "FORBIDDEN" && /No active account/i.test(message)) {
    return new AppError("FORBIDDEN", "The account you are signed in with has no active staff profile, so it cannot do this. Sign in with your administrator account.", null, true);
  }
  if (code === "FORBIDDEN" && /Missing permission/i.test(message)) {
    return new AppError("FORBIDDEN", "Your role does not have the 'create users' permission. Ask the Super Admin to tick it for your role.", null, true);
  }
  return toAppError(new Error(message));
}

export function useCreateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateUserInput) => {
      const token = await liveAccessToken();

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
        | { data: { userId: string; email: string; status: string } }
        | { error?: { message?: string } }
        | null;

      if (!res.ok) throw functionError(res.status, body as { error?: { code?: string; message?: string } } | null);
      // ok() (_shared/response.ts) wraps every success body in { data }. This
      // returned the whole envelope unwrapped before — found live while
      // building the equivalent partner flow: the success toast showed
      // "Invite sent to undefined" because .email lived one level deeper.
      return (body as { data: { userId: string; email: string; status: string } }).data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QK.employees });
    },
  });
}

/**
 * Re-sends the activation invite for a user (staff or partner) whose
 * original link was burned before they clicked it — an email security
 * scanner pre-fetching the single-use link is the most common cause,
 * confirmed live: a token used once and used again fails with exactly
 * "Email link is invalid or has expired", which is GoTrue behaving
 * correctly, not a bug in the original invite. Recreating the whole
 * account was previously the only way to recover from this.
 */
export function useResendInvite() {
  return useMutation({
    mutationFn: async (userId: string) => {
      const token = await liveAccessToken();

      const res = await fetch(`${env.VITE_SUPABASE_URL}/functions/v1/admin-resend-invite`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: env.VITE_SUPABASE_ANON_KEY!,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ userId }),
      });

      const body = (await res.json().catch(() => null)) as
        | { data: { email: string; status: string } }
        | { error?: { message?: string } }
        | null;

      if (!res.ok) throw functionError(res.status, body as { error?: { code?: string; message?: string } } | null);
      return (body as { data: { email: string; status: string } }).data;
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
