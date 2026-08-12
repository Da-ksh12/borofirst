/**
 * Adapter from the IAM context to the shape the chrome components render.
 *
 * Sidebar and TopNav were written against `Doc<"users">` — the Convex document,
 * which carried a single `role` string, a `name` and an `email`. The Supabase
 * IAM context is a different and richer shape: many roles, a department, a
 * scope level, and a permission set.
 *
 * Rather than rewrite both components' internals, this maps the new context
 * onto the small surface they actually use. It keeps the diff of this cutover
 * proportionate to what changed, and leaves one obvious place to delete once
 * those components are rebuilt against permissions directly.
 */
import type { ResolvedAuthContext } from "@/permissions/types.ts";
import type { Role } from "@/lib/nav.ts";

/** The subset of user data the navigation chrome renders. */
export type ChromeUser = {
  name: string;
  email: string;
  role: Role;
  /** Every role code held, for callers that need more than the primary. */
  roles: string[];
  department: string | null;
  initial: string;
};

/**
 * Legacy nav buckets, in descending authority.
 *
 * The nav/theme layer still keys off a single coarse role. Borofirst users hold
 * many fine-grained roles (54 seeded), so the most privileged one is chosen —
 * anything else would show a Head of Credit the Employee menu.
 */
const ROLE_PRECEDENCE: Role[] = [
  "super_admin",
  "admin",
  "manager",
  "finance",
  "accounts",
  "bank",
  "employee",
  "partner",
  "customer",
];

/**
 * Fine-grained role codes → the coarse bucket the navigation understands.
 * Codes not listed here fall through to their own name if it is a valid bucket,
 * and to `employee` otherwise — an internal user with an unmapped role sees the
 * employee menu rather than the customer one.
 */
const ROLE_BUCKET: Record<string, Role> = {
  super_admin: "super_admin",
  admin: "admin",
  coo: "admin",
  ceo: "admin",

  head_credit: "manager",
  head_operations: "manager",
  head_legal: "manager",
  head_technical: "manager",
  head_banking: "manager",
  head_sales: "manager",
  regional_sales_manager: "manager",
  branch_manager: "manager",
  team_leader: "manager",
  credit_manager: "manager",
  senior_credit_manager: "manager",
  legal_manager: "manager",
  technical_manager: "manager",
  operations_manager: "manager",
  banking_manager: "manager",

  head_finance: "finance",
  finance_manager: "finance",
  finance_executive: "finance",
  accounts_manager: "accounts",
  accounts_executive: "accounts",

  banking_executive: "bank",
  login_executive: "bank",

  credit_executive: "employee",
  legal_officer: "employee",
  technical_officer: "employee",
  operations_executive: "employee",
  relationship_manager: "employee",
  telecaller: "employee",
  panel_advocate_coordinator: "employee",
  panel_valuer_coordinator: "employee",

  partner: "partner",
  master_partner: "partner",
  sub_partner: "partner",
  customer: "customer",
};

const VALID_BUCKETS = new Set<string>(ROLE_PRECEDENCE);

function bucketFor(code: string): Role {
  if (ROLE_BUCKET[code]) return ROLE_BUCKET[code];
  if (VALID_BUCKETS.has(code)) return code as Role;
  return "employee";
}

/** Highest-authority bucket among the roles held. */
export function primaryRole(context: ResolvedAuthContext | null): Role {
  if (!context || context.roles.length === 0) return "customer";
  const buckets = context.roles.map((r) => bucketFor(r.code));
  return ROLE_PRECEDENCE.find((r) => buckets.includes(r)) ?? "customer";
}

/** Map the IAM context onto the chrome's user shape. */
export function toChromeUser(
  context: ResolvedAuthContext | null,
): ChromeUser | null {
  if (!context) return null;

  // `get_my_auth_context()` returns the raw row shape, so these stay snake_case.
  const name = context.user.full_name?.trim() || context.user.email || "User";

  return {
    name,
    email: context.user.email ?? "",
    role: primaryRole(context),
    roles: context.roles.map((r) => r.code),
    department: context.employee?.department_name ?? null,
    initial: name.charAt(0).toUpperCase() || "U",
  };
}
