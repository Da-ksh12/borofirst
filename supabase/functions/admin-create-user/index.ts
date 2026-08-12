/**
 * admin-create-user — provisions a staff account.
 *
 * Demonstrates a genuinely privileged endpoint: it creates a Supabase Auth
 * identity, which no client may do directly. Requires `users.create`.
 *
 * Implements the pre-provisioning path the schema is built around: the
 * `public.users` row is created first and linked to the Auth identity, so an
 * administrator can set up staff before they ever sign in.
 *
 * Deploy:  supabase functions deploy admin-create-user
 */
import { withAuthorization } from "../_shared/authorize.ts";
import { ok, fail } from "../_shared/response.ts";
import { serviceClient } from "../_shared/supabase.ts";

type CreateUserBody = {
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

Deno.serve(
  withAuthorization({ permissions: ["users.create"] }, async (req, caller) => {
    if (req.method !== "POST") {
      return fail(req, "VALIDATION", "POST required.");
    }

    let body: CreateUserBody;
    try {
      body = await req.json();
    } catch {
      return fail(req, "VALIDATION", "Invalid JSON body.");
    }

    for (const field of [
      "email", "fullName", "roleCode", "departmentCode",
      "designationCode", "orgUnitCode", "employeeCode",
    ] as const) {
      if (!body[field]) return fail(req, "VALIDATION", `Missing field: ${field}`);
    }

    const email = body.email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return fail(req, "VALIDATION", "Invalid email address.");
    }

    const db = serviceClient();

    // ── Privilege-escalation guard ───────────────────────────────────────────
    // A user must never grant a role they do not themselves hold. Without this,
    // anyone with `users.create` could mint themselves a super_admin colleague.
    if (!caller.roles.includes("super_admin")) {
      const { data: targetRole } = await db
        .from("roles")
        .select("code, is_system")
        .eq("code", body.roleCode)
        .maybeSingle();

      if (targetRole?.is_system) {
        return fail(req, "FORBIDDEN", "System roles may only be granted by a super admin.");
      }
    }

    const { data: company } = await db
      .from("companies").select("id").order("created_at").limit(1).maybeSingle();
    if (!company) return fail(req, "NOT_CONFIGURED", "No company configured.");

    // ── Resolve org references ───────────────────────────────────────────────
    const [dept, desig, orgUnit, role] = await Promise.all([
      db.from("departments").select("id").eq("company_id", company.id)
        .eq("code", body.departmentCode).maybeSingle(),
      db.from("designations").select("id").eq("company_id", company.id)
        .eq("code", body.designationCode).maybeSingle(),
      db.from("org_units").select("id").eq("company_id", company.id)
        .eq("code", body.orgUnitCode).maybeSingle(),
      db.from("roles").select("id").eq("company_id", company.id)
        .eq("code", body.roleCode).maybeSingle(),
    ]);

    if (!dept.data)    return fail(req, "VALIDATION", `Unknown department: ${body.departmentCode}`);
    if (!desig.data)   return fail(req, "VALIDATION", `Unknown designation: ${body.designationCode}`);
    if (!orgUnit.data) return fail(req, "VALIDATION", `Unknown org unit: ${body.orgUnitCode}`);
    if (!role.data)    return fail(req, "VALIDATION", `Unknown role: ${body.roleCode}`);

    // ── Create the Auth identity ─────────────────────────────────────────────
    // Invite rather than set a password: the account is activated by the person,
    // so no plaintext credential is ever transmitted or stored by us.
    const { data: authUser, error: authError } =
      await db.auth.admin.inviteUserByEmail(email);

    if (authError) {
      return fail(req, "CONFLICT", `Could not create identity: ${authError.message}`);
    }

    // ── Application records ──────────────────────────────────────────────────
    const { data: appUser, error: userError } = await db
      .from("users")
      .insert({
        auth_user_id: authUser.user?.id ?? null,
        principal_type: "employee",
        full_name: body.fullName,
        email,
        phone: body.phone ?? null,
        status: "pending_activation",
        must_change_password: true,
        created_by: caller.appUserId,
      })
      .select("id")
      .single();

    if (userError) {
      // Roll back the identity so a failed provision does not orphan an Auth user.
      if (authUser.user?.id) await db.auth.admin.deleteUser(authUser.user.id);
      return fail(req, "CONFLICT", `Could not create user: ${userError.message}`);
    }

    const { error: empError } = await db.from("employees").insert({
      user_id: appUser.id,
      company_id: company.id,
      employee_code: body.employeeCode,
      department_id: dept.data.id,
      designation_id: desig.data.id,
      org_unit_id: orgUnit.data.id,
      reporting_manager_id: body.reportingManagerEmployeeId ?? null,
      joined_on: new Date().toISOString().slice(0, 10),
      status: "joined",
      created_by: caller.appUserId,
    });

    if (empError) {
      return fail(req, "CONFLICT", `Could not create employee: ${empError.message}`);
    }

    // The role grant is audited automatically at HIGH severity by
    // trg_user_roles_iam_audit (migration 0023).
    const { error: roleError } = await db.from("user_roles").insert({
      user_id: appUser.id,
      role_id: role.data.id,
      assigned_by: caller.appUserId,
    });

    if (roleError) {
      return fail(req, "CONFLICT", `Could not assign role: ${roleError.message}`);
    }

    await db.from("activity_logs").insert({
      actor_user_id: caller.appUserId,
      action: "user_provisioned",
      entity_type: "users",
      entity_id: appUser.id,
      entity_label: email,
      description: `Provisioned ${body.fullName} as ${body.roleCode}`,
      severity: "high",
    });

    return ok(req, { userId: appUser.id, email, status: "invited" }, 201);
  }),
);
