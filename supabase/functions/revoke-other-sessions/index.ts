/**
 * revoke-other-sessions — reference protected Edge Function.
 *
 * Ends every session for the calling user except the one they are using. Called
 * after a password change (see src/services/auth-service.ts).
 *
 * Demonstrates the required pattern:
 *   1. authorize() FIRST — identity comes from the verified JWT
 *   2. service_role used only AFTER authorisation, and only on the caller's
 *      own rows (the user id is taken from the token, never from the body)
 *
 * Deploy:  supabase functions deploy revoke-other-sessions
 */
import { withAuthorization } from "../_shared/authorize.ts";
import { ok, fail } from "../_shared/response.ts";
import { serviceClient } from "../_shared/supabase.ts";

Deno.serve(
  // No special permission: any authenticated user may end their own sessions.
  withAuthorization({}, async (req, caller) => {
    if (req.method !== "POST") {
      return fail(req, "VALIDATION", "POST required.");
    }

    let keepSessionId: string | null = null;
    try {
      const body = await req.json();
      keepSessionId = typeof body?.keepSessionId === "string" ? body.keepSessionId : null;
    } catch {
      // Body is optional; revoke everything when absent.
    }

    const db = serviceClient();

    // NOTE: user_id comes from `caller`, which was resolved from the JWT.
    // Taking it from the request body would let any caller end anyone's
    // sessions — the classic service_role escalation bug.
    let query = db
      .from("user_sessions")
      .update({ ended_at: new Date().toISOString(), end_reason: "password_change" })
      .eq("user_id", caller.appUserId)
      .is("ended_at", null);

    if (keepSessionId) {
      query = query.neq("id", keepSessionId);
    }

    const { error, count } = await query.select("id", { count: "exact" });
    if (error) {
      return fail(req, "UNKNOWN", "Could not revoke sessions.", error.message);
    }

    await db.from("activity_logs").insert({
      actor_user_id: caller.appUserId,
      action: "sessions_revoked",
      entity_type: "users",
      entity_id: caller.appUserId,
      description: `${count ?? 0} other session(s) revoked after password change`,
      severity: "high",
    });

    return ok(req, { revoked: count ?? 0 });
  }),
);
