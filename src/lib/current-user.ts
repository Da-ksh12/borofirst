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
  /** The full name of the person's role exactly as written in Roles & Permissions, like "Branch Sales Manager". */
  roleName: string;
  /** Every role code held, for callers that need more than the primary. */
  roles: string[];
  department: string | null;
  initial: string;
  /** Storage path for `useAvatarUrl()`; null shows the initial badge instead. */
  avatarPath: string | null;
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

  // Sales hierarchy and HR roles that used to fall through to "employee" —
  // an NSM/RSM/BSM or HR manager saw the plain Employee dashboard and menu.
  md: "admin",
  cto: "admin",
  nsm: "manager",
  zsm: "manager",
  rsm: "manager",
  bsm: "manager",
  asm: "manager",
  head_hr: "manager",
  head_compliance: "manager",
  head_partner: "manager",
  hr_manager: "manager",
  hr_executive: "employee",
  cfo: "finance",
  payout_manager: "finance",
  verification_executive: "employee",
  commission_based_employee: "employee",
  rm: "employee",
  // A partner applicant has no operating portal yet; they are sent straight
  // to their application. Bucketed as partner for the menu chip and colour.
  partner_applicant: "partner",

  partner: "partner",
  master_partner: "partner",
  sub_partner: "partner",
  customer: "customer",
};

const VALID_BUCKETS = new Set<string>(ROLE_PRECEDENCE);

/**
 * A role code the portal does not know (one an administrator created) is placed by what the person can
 * actually do, not by its name, so a finance role made in Roles & Permissions gets a finance dashboard.
 */
function inferBucket(ctx: ResolvedAuthContext): Role {
  const has = (c: string) => ctx.permissions.has(c);
  if (ctx.user.principal_type === "partner") return "partner";
  if (ctx.user.principal_type === "customer") return "customer";
  if (has("settings.configure") && has("roles.view")) return "admin";
  if (has("financials.edit") || has("commissions.approve") || has("payouts.approve")) return "finance";
  if (has("financials.view") || has("ledger.view")) return "accounts";
  if (has("banking.edit")) return "bank";
  if (ctx.scopeLevel !== "self" && (has("leads.view") || has("applications.view"))) return "manager";
  return "employee";
}

function bucketFor(code: string, ctx: ResolvedAuthContext): Role {
  if (ROLE_BUCKET[code]) return ROLE_BUCKET[code];
  if (VALID_BUCKETS.has(code)) return code as Role;
  return inferBucket(ctx);
}

/** Highest-authority bucket among the roles held. */
export function primaryRole(context: ResolvedAuthContext | null): Role {
  if (!context || context.roles.length === 0) return "customer";
  const buckets = context.roles.map((r) => bucketFor(r.code, context));
  return ROLE_PRECEDENCE.find((r) => buckets.includes(r)) ?? "customer";
}

/** Map the IAM context onto the chrome's user shape. */
export function toChromeUser(
  context: ResolvedAuthContext | null,
): ChromeUser | null {
  if (!context) return null;

  // `get_my_auth_context()` returns the raw row shape, so these stay snake_case.
  const name = context.user.full_name?.trim() || context.user.email || "User";

  const bucket = primaryRole(context);
  // The role that put them in this group; with several roles, the one of highest authority leads.
  const lead = context.roles.find((r) => bucketFor(r.code, context) === bucket) ?? context.roles[0];
  return {
    name,
    email: context.user.email ?? "",
    role: bucket,
    roleName: lead?.name?.trim() || "",
    roles: context.roles.map((r) => r.code),
    department: context.employee?.department_name ?? null,
    initial: name.charAt(0).toUpperCase() || "U",
    avatarPath: context.user.avatar_path ?? null,
  };
}
