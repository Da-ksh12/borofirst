/**
 * Permission engine.
 *
 * ── SECURITY BOUNDARY ────────────────────────────────────────────────────────
 * Everything in this file is a UX convenience. It decides what to RENDER, not
 * what a user may DO. The authoritative checks are:
 *
 *   1. Row Level Security in PostgreSQL  (migration 0021)
 *   2. Permission checks inside Edge Functions (service_role paths)
 *
 * A user who tampers with the client bundle gains nothing: the database still
 * refuses. Never move an authorisation decision here to "save a round trip".
 * ─────────────────────────────────────────────────────────────────────────────
 */
import {
  SCOPE_RANK,
  type AuthContext,
  type OwnableResource,
  type PermissionCode,
  type ResolvedAuthContext,
  type RoleCode,
  type ScopeLevel,
} from "./types.ts";

// ── Context normalisation ────────────────────────────────────────────────────

/** Convert the raw RPC payload into a resolved context, or null when signed out. */
export function resolveAuthContext(
  raw: AuthContext | null | undefined,
): ResolvedAuthContext | null {
  if (!raw?.authenticated || !raw.user) return null;

  return {
    authenticated: true,
    user: raw.user,
    employee: raw.employee ?? null,
    partnerId: raw.partner_id ?? null,
    customerId: raw.customer_id ?? null,
    roles: raw.roles ?? [],
    permissions: new Set(raw.permissions ?? []),
    scopeLevel: raw.scope_level ?? "self",
  };
}

// ── Permission checks ────────────────────────────────────────────────────────

/**
 * Does the context hold `resource.action`?
 *
 * Wildcards are NOT expanded here. `0022` materialises every wildcard grant
 * into concrete role_permissions rows, so the client always receives an
 * explicit list. Expanding wildcards client-side would let a UI bug invent a
 * permission the database never granted.
 */
export function can(
  ctx: ResolvedAuthContext | null,
  resource: string,
  action: string,
): boolean {
  if (!ctx) return false;
  return ctx.permissions.has(`${resource}.${action}`);
}

/** Check by full code, e.g. `can(ctx, 'leads.approve')`. */
export function hasPermission(
  ctx: ResolvedAuthContext | null,
  code: PermissionCode,
): boolean {
  if (!ctx) return false;
  return ctx.permissions.has(code);
}

/** True when the context holds at least one of the codes. */
export function canAny(
  ctx: ResolvedAuthContext | null,
  codes: PermissionCode[],
): boolean {
  if (!ctx) return false;
  return codes.some((c) => ctx.permissions.has(c));
}

/** True only when the context holds every code. */
export function canAll(
  ctx: ResolvedAuthContext | null,
  codes: PermissionCode[],
): boolean {
  if (!ctx) return false;
  return codes.every((c) => ctx.permissions.has(c));
}

/** Every action the context may perform on a resource. */
export function actionsFor(
  ctx: ResolvedAuthContext | null,
  resource: string,
): string[] {
  if (!ctx) return [];
  const prefix = `${resource}.`;
  return [...ctx.permissions]
    .filter((c) => c.startsWith(prefix))
    .map((c) => c.slice(prefix.length));
}

// ── Role checks ──────────────────────────────────────────────────────────────

export function hasRole(
  ctx: ResolvedAuthContext | null,
  code: RoleCode,
): boolean {
  if (!ctx) return false;
  return ctx.roles.some((r) => r.code === code);
}

export function hasAnyRole(
  ctx: ResolvedAuthContext | null,
  codes: RoleCode[],
): boolean {
  if (!ctx) return false;
  return ctx.roles.some((r) => codes.includes(r.code));
}

export function isSuperAdmin(ctx: ResolvedAuthContext | null): boolean {
  return hasRole(ctx, "super_admin");
}

// ── Department checks ────────────────────────────────────────────────────────

export function inDepartment(
  ctx: ResolvedAuthContext | null,
  departmentCode: string,
): boolean {
  return ctx?.employee?.department_code === departmentCode;
}

export function inAnyDepartment(
  ctx: ResolvedAuthContext | null,
  departmentCodes: string[],
): boolean {
  const code = ctx?.employee?.department_code;
  return code ? departmentCodes.includes(code) : false;
}

// ── Scope checks ─────────────────────────────────────────────────────────────

/** True when the context's scope is at least as wide as `minimum`. */
export function hasScope(
  ctx: ResolvedAuthContext | null,
  minimum: ScopeLevel,
): boolean {
  if (!ctx) return false;
  return SCOPE_RANK[ctx.scopeLevel] >= SCOPE_RANK[minimum];
}

/** True when the context manages at least one other person. */
export function isManager(ctx: ResolvedAuthContext | null): boolean {
  if (!ctx) return false;
  return SCOPE_RANK[ctx.scopeLevel] >= SCOPE_RANK.team;
}

// ── Ownership ────────────────────────────────────────────────────────────────

/**
 * Client-side mirror of the database's `can_access_case()`.
 *
 * DELIBERATELY INCOMPLETE: the browser does not hold the org-unit or team
 * closure sets, so the branch/team branches cannot be evaluated here. It
 * therefore answers only the questions it can answer with certainty, and
 * returns `false` where the database might still say yes.
 *
 * That asymmetry is intentional — a false negative hides a button the user
 * could have pressed; a false positive shows a button that then fails. Use it
 * for "is this obviously mine?", never as the last word.
 */
export function ownsResource(
  ctx: ResolvedAuthContext | null,
  resource: OwnableResource,
): boolean {
  if (!ctx) return false;

  if (isSuperAdmin(ctx) || ctx.scopeLevel === "company") return true;

  if (
    resource.assignedToEmployeeId &&
    ctx.employee &&
    resource.assignedToEmployeeId === ctx.employee.id
  ) {
    return true;
  }

  if (resource.partnerId && ctx.partnerId && resource.partnerId === ctx.partnerId) {
    return true;
  }

  if (
    resource.customerId &&
    ctx.customerId &&
    resource.customerId === ctx.customerId
  ) {
    return true;
  }

  if (
    resource.createdByUserId &&
    resource.createdByUserId === ctx.user.id
  ) {
    return true;
  }

  return false;
}

// ── Composite guard ──────────────────────────────────────────────────────────

export type AccessRequirement = {
  /** All of these permission codes are required. */
  permissions?: PermissionCode[];
  /** Any one of these permission codes is sufficient. */
  anyPermission?: PermissionCode[];
  /** Any one of these role codes is sufficient. */
  roles?: RoleCode[];
  /** Any one of these department codes is sufficient. */
  departments?: string[];
  /** Minimum data scope. */
  minScope?: ScopeLevel;
  /** Ownership subject; when supplied, the user must own it. */
  resource?: OwnableResource;
};

export type AccessResult = {
  allowed: boolean;
  /** Machine-readable reason, matching audit.authorization_denials.denial_reason. */
  reason?:
    | "missing_permission"
    | "missing_role"
    | "wrong_department"
    | "out_of_scope"
    | "not_owner"
    | "inactive_user";
  /** The specific requirement that failed, for the audit record. */
  detail?: string;
};

/**
 * Evaluate a full requirement set. Super admin short-circuits everything —
 * matching `is_super_admin()` in the RLS helpers, so client and database agree.
 */
export function checkAccess(
  ctx: ResolvedAuthContext | null,
  req: AccessRequirement,
): AccessResult {
  if (!ctx) return { allowed: false, reason: "inactive_user" };
  if (ctx.user.status !== "active") {
    return { allowed: false, reason: "inactive_user", detail: ctx.user.status };
  }
  if (isSuperAdmin(ctx)) return { allowed: true };

  if (req.permissions?.length && !canAll(ctx, req.permissions)) {
    const missing = req.permissions.filter((p) => !ctx.permissions.has(p));
    return { allowed: false, reason: "missing_permission", detail: missing.join(", ") };
  }

  if (req.anyPermission?.length && !canAny(ctx, req.anyPermission)) {
    return {
      allowed: false,
      reason: "missing_permission",
      detail: `one of: ${req.anyPermission.join(", ")}`,
    };
  }

  if (req.roles?.length && !hasAnyRole(ctx, req.roles)) {
    return { allowed: false, reason: "missing_role", detail: req.roles.join(", ") };
  }

  if (req.departments?.length && !inAnyDepartment(ctx, req.departments)) {
    return {
      allowed: false,
      reason: "wrong_department",
      detail: req.departments.join(", "),
    };
  }

  if (req.minScope && !hasScope(ctx, req.minScope)) {
    return { allowed: false, reason: "out_of_scope", detail: req.minScope };
  }

  if (req.resource && !ownsResource(ctx, req.resource)) {
    return { allowed: false, reason: "not_owner" };
  }

  return { allowed: true };
}
