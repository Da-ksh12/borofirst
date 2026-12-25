/**
 * admin-resend-invite — re-sends the account-activation email for a user who
 * has not yet accepted their original invite.
 *
 * Found needed live: Supabase's invite links are single-use, and something
 * upstream of the recipient's own click — a corporate email gateway's link
 * scanner, a security product pre-fetching links in incoming mail, or simply
 * the link being opened twice — burns the token before the real click ever
 * happens, landing on "Email link is invalid or has expired". Reproduced and
 * confirmed live: a token used once, used again, fails exactly that way —
 * this is GoTrue behaving correctly, not a bug in either Edge Function that
 * originally sent the invite. Until now the only recovery was deleting and
 * re-creating the whole partner/user record. This re-triggers the same
 * `inviteUserByEmail` call those functions already use, for an existing
 * pending account, without touching anything else about it.
 *
 * Deploy:  supabase functions deploy admin-resend-invite
 */
import { withAuthorization } from "../_shared/authorize.ts";
import { ok, fail } from "../_shared/response.ts";
import { serviceClient } from "../_shared/supabase.ts";

type ResendInviteBody = {
  userId: string;
};

Deno.serve(
  withAuthorization({ anyPermission: ["users.create", "partners.create"] }, async (req, caller) => {
    if (req.method !== "POST") {
      return fail(req, "VALIDATION", "POST required.");
    }

    let body: ResendInviteBody;
    try {
      body = await req.json();
    } catch {
      return fail(req, "VALIDATION", "Invalid JSON body.");
    }
    if (!body.userId) return fail(req, "VALIDATION", "Missing field: userId");

    const db = serviceClient();

    const { data: target, error: targetError } = await db
      .from("users")
      .select("id, auth_user_id, principal_type, email, status")
      .eq("id", body.userId)
      .maybeSingle();

    if (targetError || !target) return fail(req, "NOT_FOUND", "User not found.");
    if (!target.email) return fail(req, "VALIDATION", "This account has no email address to invite.");
    if (!target.auth_user_id) return fail(req, "NOT_CONFIGURED", "This account has no linked identity to re-invite.");

    // A partner-record resend must come from someone who can create
    // partners, a staff-record resend from someone who can create users —
    // holding just one of the two grants (the `anyPermission` check above)
    // must not let either caller resend the OTHER kind of account.
    const requiredPermission = target.principal_type === "partner" ? "partners.create" : "users.create";
    if (!caller.permissions.has(requiredPermission) && !caller.roles.includes("super_admin")) {
      return fail(req, "FORBIDDEN", `Missing permission: ${requiredPermission}`);
    }

    if (target.status !== "pending_activation") {
      return fail(req, "CONFLICT", "This account has already been activated.");
    }

    const primaryOrigin = (Deno.env.get("PUBLIC_APP_ORIGINS") ?? "")
      .split(",")[0]?.trim();
    const { error: inviteError } = await db.auth.admin.inviteUserByEmail(target.email, {
      redirectTo: primaryOrigin ? `${primaryOrigin}/auth/callback` : undefined,
    });

    if (inviteError) {
      return fail(req, "CONFLICT", `Could not send invite: ${inviteError.message}`);
    }

    return ok(req, { email: target.email, status: "invited" });
  }),
);
