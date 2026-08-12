/**
 * Edge Function authorization — Phase 05 Step 9 (API protection).
 *
 * ── WHY THIS EXISTS ──────────────────────────────────────────────────────────
 * Row Level Security protects table access. It does NOT protect an Edge
 * Function that uses `service_role`, because service_role bypasses RLS
 * entirely. Any function holding that key must therefore authorise the caller
 * itself — this module is that check.
 *
 * The rule: a function may use `serviceClient()` only AFTER `authorize()` has
 * returned an allowed result. Reaching for service_role first and checking
 * afterwards is how privileged endpoints leak.
 */
import { getCaller, userClient, serviceClient } from "./supabase.ts";
import { fail } from "./response.ts";

export type AuthorizedCaller = {
  userId: string;
  appUserId: string;
  email: string | null;
  roles: string[];
  permissions: Set<string>;
  scopeLevel: string;
  employeeId: string | null;
  departmentCode: string | null;
  partnerId: string | null;
  customerId: string | null;
};

export type AuthorizeRequirement = {
  /** All required. */
  permissions?: string[];
  /** Any one sufficient. */
  anyPermission?: string[];
  /** Any one sufficient. */
  roles?: string[];
  /** Any one sufficient. */
  departments?: string[];
};

export type AuthorizeResult =
  | { ok: true; caller: AuthorizedCaller }
  | { ok: false; response: Response };

/**
 * Resolve and authorise the caller.
 *
 * The context is fetched with the CALLER's JWT (`userClient`), never with
 * service_role — so a forged user id in the request body cannot escalate: the
 * identity comes from the verified token, not from anything the client sent.
 */
export async function authorize(
  req: Request,
  requirement: AuthorizeRequirement = {},
): Promise<AuthorizeResult> {
  const user = await getCaller(req);
  if (!user) {
    return {
      ok: false,
      response: fail(req, "UNAUTHENTICATED", "A valid session is required."),
    };
  }

  const { data, error } = await userClient(req).rpc("get_my_auth_context");

  if (error || !data || data.authenticated !== true) {
    await recordDenial(req, user.id, "inactive_user", requirement);
    return {
      ok: false,
      response: fail(req, "FORBIDDEN", "No active account for this session."),
    };
  }

  const ctx = data as {
    user: { id: string; email: string | null };
    employee: { id: string; department_code: string } | null;
    partner_id: string | null;
    customer_id: string | null;
    roles: { code: string }[];
    permissions: string[];
    scope_level: string;
  };

  const caller: AuthorizedCaller = {
    userId: user.id,
    appUserId: ctx.user.id,
    email: ctx.user.email,
    roles: ctx.roles.map((r) => r.code),
    permissions: new Set(ctx.permissions),
    scopeLevel: ctx.scope_level,
    employeeId: ctx.employee?.id ?? null,
    departmentCode: ctx.employee?.department_code ?? null,
    partnerId: ctx.partner_id,
    customerId: ctx.customer_id,
  };

  // Super admin short-circuits, matching is_super_admin() in the RLS helpers.
  if (caller.roles.includes("super_admin")) {
    return { ok: true, caller };
  }

  if (requirement.permissions?.length) {
    const missing = requirement.permissions.filter((p) => !caller.permissions.has(p));
    if (missing.length) {
      await recordDenial(req, ctx.user.id, "missing_permission", requirement, missing.join(","));
      return {
        ok: false,
        response: fail(req, "FORBIDDEN", `Missing permission: ${missing.join(", ")}`),
      };
    }
  }

  if (requirement.anyPermission?.length) {
    const has = requirement.anyPermission.some((p) => caller.permissions.has(p));
    if (!has) {
      await recordDenial(req, ctx.user.id, "missing_permission", requirement);
      return {
        ok: false,
        response: fail(req, "FORBIDDEN", "Insufficient permissions."),
      };
    }
  }

  if (requirement.roles?.length) {
    const has = requirement.roles.some((r) => caller.roles.includes(r));
    if (!has) {
      await recordDenial(req, ctx.user.id, "missing_role", requirement);
      return { ok: false, response: fail(req, "FORBIDDEN", "Insufficient role.") };
    }
  }

  if (requirement.departments?.length) {
    const has =
      caller.departmentCode !== null &&
      requirement.departments.includes(caller.departmentCode);
    if (!has) {
      await recordDenial(req, ctx.user.id, "wrong_department", requirement);
      return {
        ok: false,
        response: fail(req, "FORBIDDEN", "Not permitted for your department."),
      };
    }
  }

  return { ok: true, caller };
}

/**
 * Record the denial. Uses service_role because the caller — by definition —
 * lacks the rights to write the audit row, and an unauthorised attempt is
 * precisely what must not go unrecorded.
 */
async function recordDenial(
  req: Request,
  appUserId: string,
  reason: string,
  requirement: AuthorizeRequirement,
  detail?: string,
): Promise<void> {
  try {
    const url = new URL(req.url);
    await serviceClient().from("authorization_denials").insert({
      user_id: appUserId,
      surface: "edge_function",
      attempted_path: url.pathname,
      http_method: req.method,
      required_permission:
        detail ?? requirement.permissions?.join(",") ?? requirement.anyPermission?.join(","),
      required_role: requirement.roles?.join(","),
      denial_reason: reason,
      ip_address: req.headers.get("x-forwarded-for"),
      user_agent: req.headers.get("user-agent"),
    });
  } catch (e) {
    console.error("Failed to record authorization denial", e);
  }
}

/**
 * Convenience wrapper. Handles preflight, authorises, then runs the handler.
 *
 *   Deno.serve(withAuthorization(
 *     { permissions: ["users.create"] },
 *     async (req, caller) => ok(req, await doWork(caller)),
 *   ));
 */
export function withAuthorization(
  requirement: AuthorizeRequirement,
  handler: (req: Request, caller: AuthorizedCaller) => Promise<Response>,
): (req: Request) => Promise<Response> {
  return async (req: Request) => {
    const { handlePreflight } = await import("./cors.ts");
    const preflight = handlePreflight(req);
    if (preflight) return preflight;

    const result = await authorize(req, requirement);
    if (!result.ok) return result.response;

    try {
      return await handler(req, result.caller);
    } catch (e) {
      console.error("Unhandled error in edge function", e);
      return fail(req, "UNKNOWN", "An unexpected error occurred.");
    }
  };
}
