/**
 * admin-create-partner — provisions a brand-new partner account from scratch.
 *
 * Mirrors admin-create-user exactly (same trust boundary, same pre-
 * provisioning pattern: the `public.users` + `partners` rows are created
 * first and linked to the Auth identity, so an admin can set a partner up
 * before they ever sign in). Closes the gap flagged this session: partner
 * self-onboarding (`/onboarding/partner`) only ever let an ALREADY-logged-in
 * partner complete their own profile — there was no way to bring a new
 * partner into the system at all. Requires `partners.create`.
 *
 * Password set by the admin, not an email invite — see admin-create-user's
 * header for the full reasoning (single-use invite links get burned by mail
 * scanners before the real click, and admin-resend-invite was only a
 * mitigation for that, not a fix).
 *
 * Deploy:  supabase functions deploy admin-create-partner
 */
import { withAuthorization } from "../_shared/authorize.ts";
import { ok, fail } from "../_shared/response.ts";
import { serviceClient } from "../_shared/supabase.ts";

type CreatePartnerBody = {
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

Deno.serve(
  withAuthorization({ permissions: ["partners.create"] }, async (req, caller) => {
    if (req.method !== "POST") {
      return fail(req, "VALIDATION", "POST required.");
    }

    let body: CreatePartnerBody;
    try {
      body = await req.json();
    } catch {
      return fail(req, "VALIDATION", "Invalid JSON body.");
    }

    for (const field of ["email", "fullName", "phone", "password", "categoryCode"] as const) {
      if (!body[field]) return fail(req, "VALIDATION", `Missing field: ${field}`);
    }

    const email = body.email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return fail(req, "VALIDATION", "Invalid email address.");
    }
    if (body.password.length < 8) {
      return fail(req, "VALIDATION", "Password must be at least 8 characters.");
    }

    const phone = body.phone.trim();
    if (!/^[6-9][0-9]{9}$/.test(phone)) {
      return fail(req, "VALIDATION", "Invalid mobile number — must be a 10-digit Indian mobile number.");
    }

    const db = serviceClient();

    const { data: company } = await db
      .from("companies").select("id").order("created_at").limit(1).maybeSingle();
    if (!company) return fail(req, "NOT_CONFIGURED", "No company configured.");

    // ── Resolve org references ───────────────────────────────────────────────
    const [category, role] = await Promise.all([
      db.from("partner_categories").select("id").eq("code", body.categoryCode).maybeSingle(),
      db.from("roles").select("id").eq("company_id", company.id).eq("code", "partner").maybeSingle(),
    ]);

    if (!category.data) return fail(req, "VALIDATION", `Unknown partner category: ${body.categoryCode}`);
    if (!role.data)     return fail(req, "NOT_CONFIGURED", "No 'partner' role configured for this company.");

    if (body.relationshipManagerEmployeeId) {
      const { data: rm } = await db.from("employees").select("id")
        .eq("id", body.relationshipManagerEmployeeId).maybeSingle();
      if (!rm) return fail(req, "VALIDATION", "Unknown relationship manager.");
    }

    if (body.parentPartnerId) {
      const { data: parent } = await db.from("partners").select("id")
        .eq("id", body.parentPartnerId).is("deleted_at", null).maybeSingle();
      if (!parent) return fail(req, "VALIDATION", "Unknown parent partner.");
    }

    // Same uniqueness the table enforces, checked early for a clean error
    // instead of a raw constraint-violation message.
    const [phoneClash, emailClash] = await Promise.all([
      db.from("partners").select("id").eq("phone", phone).is("deleted_at", null).maybeSingle(),
      db.from("users").select("id").eq("email", email).maybeSingle(),
    ]);
    if (phoneClash.data) return fail(req, "CONFLICT", "A partner with this phone number already exists.");
    if (emailClash.data) return fail(req, "CONFLICT", "A user with this email already exists.");

    // ── Create the Auth identity ─────────────────────────────────────────────
    // Admin-set password, confirmed immediately — see file header.
    const { data: authUser, error: authError } =
      await db.auth.admin.createUser({
        email,
        password: body.password,
        email_confirm: true,
      });

    if (authError) {
      return fail(req, "CONFLICT", `Could not create identity: ${authError.message}`);
    }

    // ── Application records ──────────────────────────────────────────────────
    // status 'active' immediately — see admin-create-user for why relying on
    // the email-confirmation trigger would leave this stuck at pending.
    const { data: appUser, error: userError } = await db
      .from("users")
      .insert({
        auth_user_id: authUser.user?.id ?? null,
        principal_type: "partner",
        full_name: body.fullName,
        email,
        phone,
        status: "active",
        must_change_password: true,
        created_by: caller.appUserId,
      })
      .select("id")
      .single();

    if (userError) {
      if (authUser.user?.id) await db.auth.admin.deleteUser(authUser.user.id);
      return fail(req, "CONFLICT", `Could not create user: ${userError.message}`);
    }

    const { data: partnerNumber, error: numberError } = await db.rpc("next_business_number", {
      p_company_id: company.id,
      p_series_type: "partner",
    });
    if (numberError || !partnerNumber) {
      if (authUser.user?.id) await db.auth.admin.deleteUser(authUser.user.id);
      return fail(req, "CONFLICT", `Could not allocate a partner code: ${numberError?.message ?? "unknown error"}`);
    }

    const { data: partner, error: partnerError } = await db.from("partners").insert({
      user_id: appUser.id,
      company_id: company.id,
      category_id: category.data.id,
      partner_code: partnerNumber,
      parent_partner_id: body.parentPartnerId ?? null,
      relationship_manager_id: body.relationshipManagerEmployeeId ?? null,
      org_unit_id: body.orgUnitId ?? null,
      full_name: body.fullName,
      business_name: body.businessName ?? null,
      phone,
      email,
      status: "prospect",
      created_by: caller.appUserId,
    }).select("id").single();

    if (partnerError) {
      if (authUser.user?.id) await db.auth.admin.deleteUser(authUser.user.id);
      return fail(req, "CONFLICT", `Could not create partner: ${partnerError.message}`);
    }

    // The role grant is audited automatically at HIGH severity by
    // trg_user_roles_iam_audit (migration 0023), same as admin-create-user.
    const { error: roleError } = await db.from("user_roles").insert({
      user_id: appUser.id,
      role_id: role.data.id,
      assigned_by: caller.appUserId,
    });

    if (roleError) {
      return fail(req, "CONFLICT", `Could not assign role: ${roleError.message}`);
    }

    // `audit.activity_logs` isn't reachable here — PostgREST only exposes
    // public/graphql_public (confirmed live; the same reason
    // src/data/activity-log.ts reads domain_events instead). emit_event() is
    // itself a SQL function, not a PostgREST table request, so it isn't
    // subject to that restriction, and 'partner.registered' is already a
    // registered event type this feeds the real, already-built activity feed.
    await db.rpc("emit_event", {
      p_event_code: "partner.registered",
      p_entity_type: "partner",
      p_entity_id: partner.id,
      p_payload: { full_name: body.fullName, business_name: body.businessName ?? null, category: body.categoryCode },
      p_actor_user_id: caller.appUserId,
    });

    return ok(req, { partnerId: partner.id, userId: appUser.id, email, status: "active" }, 201);
  }),
);
