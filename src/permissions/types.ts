/**
 * IAM types — the shape returned by the `get_my_auth_context()` RPC.
 *
 * NOTHING here enumerates roles or permissions as a union type. Phase 05 is
 * explicit: "Do NOT hardcode roles. Roles must come from the database."
 * A `type Role = 'admin' | ...` would put the catalogue back in the bundle and
 * require a release every time the business adds a role.
 *
 * Codes are therefore plain strings, validated at runtime against what the
 * database actually returned.
 */

/** `resource.action`, e.g. `leads.approve`. */
export type PermissionCode = string;

/** Role code, e.g. `credit_manager`. */
export type RoleCode = string;

/** Horizontal data scope granted by a role. Mirrors roles.scope_level. */
export type ScopeLevel = "self" | "team" | "branch" | "department" | "company";

export const SCOPE_RANK: Record<ScopeLevel, number> = {
  self: 0,
  team: 1,
  branch: 2,
  department: 3,
  company: 4,
};

export type AuthUser = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  avatar_path: string | null;
  status: string;
  principal_type: "employee" | "partner" | "customer" | "system";
  mfa_enabled: boolean;
  must_change_password: boolean;
  last_login_at: string | null;
};

export type AuthEmployee = {
  id: string;
  employee_code: string;
  department_id: string;
  department_name: string;
  department_code: string;
  designation_id: string | null;
  designation_name: string | null;
  org_unit_id: string;
  org_unit_name: string;
  reporting_manager_id: string | null;
};

export type AuthRole = {
  code: RoleCode;
  name: string;
  scope_level: ScopeLevel;
};

/** Exactly the payload of `get_my_auth_context()`. */
export type AuthContext = {
  authenticated: boolean;
  user?: AuthUser;
  employee?: AuthEmployee | null;
  partner_id?: string | null;
  customer_id?: string | null;
  roles?: AuthRole[];
  permissions?: PermissionCode[];
  scope_level?: ScopeLevel;
};

/** Resolved, non-nullable context for a signed-in user. */
export type ResolvedAuthContext = {
  authenticated: true;
  user: AuthUser;
  employee: AuthEmployee | null;
  partnerId: string | null;
  customerId: string | null;
  roles: AuthRole[];
  permissions: ReadonlySet<PermissionCode>;
  scopeLevel: ScopeLevel;
};

/** Subject of an ownership check. */
export type OwnableResource = {
  assignedToEmployeeId?: string | null;
  orgUnitId?: string | null;
  partnerId?: string | null;
  customerId?: string | null;
  createdByUserId?: string | null;
};
