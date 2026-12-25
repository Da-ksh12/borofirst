/**
 * Dynamic navigation — Phase 05 Step 10.
 *
 * "Menus must be generated dynamically. A user only sees menus they have
 *  permission to access. No hidden-but-accessible routes."
 *
 * ── THE DESIGN RULE ──────────────────────────────────────────────────────────
 * The nav registry is the SINGLE source of both the menu and the route guard.
 * `NAV_REGISTRY` declares each route's requirement once; `buildNavigation()`
 * renders the menu from it and `requirementForPath()` guards the route from it.
 *
 * That is what makes "no hidden-but-accessible routes" true by construction: a
 * route cannot be hidden from the menu yet left reachable, because both read
 * the same declaration. The old approach — a hard-coded `NAV_STRUCTURE` keyed
 * by role in `src/lib/nav.ts` — could drift, because the menu and the guard
 * were separate lists.
 */
import { SCREENS } from "../screens/index.ts";
import type { AccessRequirement } from "./engine.ts";
import type { ResolvedAuthContext } from "./types.ts";
import { checkAccess, hasAnyRole } from "./engine.ts";

export type NavEntry = {
  /** Stable key, also used as the React key. */
  id: string;
  label: string;
  path: string;
  /** Lucide icon name; resolved by the Sidebar to avoid importing icons here. */
  icon: string;
  /** Section heading this entry belongs under. */
  section: string;
  /** What the user must hold to see AND reach it. */
  requirement: AccessRequirement;
  /** Lower sorts first. */
  order: number;
  /** Once the database permission rules are installed, the person must also hold this tick. */
  wiredPermission?: string;
};

export type NavSection = {
  title: string;
  items: NavEntry[];
};

/**
 * Route registry — the single source of both the menu and the route guard.
 *
 * Extended in the Stabilization Sprint to cover the department routes that
 * `App.tsx` declared but this file did not. Until then the desktop sidebar
 * rendered from a hardcoded `Record<Role, …>` map in `lib/nav.ts`, so a
 * permission change did not alter the menu and 21 routes were reachable
 * without ever appearing in it (BUG-05).
 *
 * Any new route MUST get an entry here, or it is invisible to the menu while
 * remaining reachable by URL.
 */
export const NAV_REGISTRY: NavEntry[] = [
  // ── Overview ───────────────────────────────────────────────────────────────
  { id: "dashboard", label: "Dashboard", path: "/dashboard", icon: "LayoutDashboard",
    section: "Overview", order: 10,
    requirement: { permissions: ["dashboard.view"] } },

  { id: "analytics", label: "Analytics", path: "/analytics", icon: "BarChart3",
    section: "Overview", order: 20,
    requirement: { permissions: ["analytics.view"] } },

  // ── Administration ─────────────────────────────────────────────────────────
  { id: "users", label: "Employees & Users", path: "/users", icon: "Users",
    section: "Our Team Management", order: 10,
    requirement: { permissions: ["users.view"] } },

  // Live "what is still missing" checklist for whoever is configuring the system.
  { id: "setup", label: "Setup & Readiness", path: "/setup", icon: "ClipboardCheck",
    section: "Administrations", order: 5,
    requirement: { anyPermission: ["settings.configure", "masters.view"] } },

  { id: "roles", label: "Roles & Permissions", path: "/roles", icon: "Shield",
    section: "Administrations", order: 20,
    requirement: { permissions: ["roles.view"] } },

  // Same audience as Roles & Departments (org structure administration) and
  // the same write gate at the RLS layer — settings.configure.
  { id: "branches", label: "Branches & Hierarchy", path: "/branches", icon: "Building2",
    section: "Our Team Management", order: 20,
    requirement: { anyPermission: ["roles.view", "org_units.view"] } },

  { id: "activity", label: "Activity & Audit Logs", path: "/activity", icon: "History",
    section: "Administrations", order: 30,
    requirement: { anyPermission: ["audit_logs.view", "audit_logs.audit_view"] } },

  // ── Operations ─────────────────────────────────────────────────────────────
  { id: "leads", label: "Leads", path: "/leads", icon: "Target",
    section: "Lead Management", order: 10,
    // "Create" counts too: a role that may add leads must be able to reach the New Lead button.
    requirement: { anyPermission: ["leads.view", "leads.create"] } },

  // Distinct from Leads: this is the file itself once it's a real
  // transaction object, not the CRM intake stage before conversion.
  { id: "applications", label: "Loan Applications", path: "/applications", icon: "Layers",
    section: "Lead Management", order: 30,
    requirement: { permissions: ["applications.view"] } },

  { id: "documents", label: "Eligibility & Documents", path: "/documents", icon: "FileText",
    section: "Lead Management", order: 40,
    requirement: { permissions: ["documents.view"] } },

  { id: "credit", label: "Credit", path: "/credit", icon: "Calculator",
    section: "Lead Management", order: 45,
    requirement: { permissions: ["credit.view"] } },

  { id: "kyc", label: "KYC & Documents", path: "/kyc", icon: "FileCheck",
    section: "Customer Management", order: 10,
    requirement: { permissions: ["kyc.view"] } },

  { id: "bank-process", label: "Lender Tracking", path: "/bank-process", icon: "Building2",
    section: "Lead Management", order: 50,
    requirement: { permissions: ["banking.view"] } },

  // ── Finance ────────────────────────────────────────────────────────────────
  { id: "financials", label: "Financial Overview", path: "/financials", icon: "TrendingUp",
    section: "Financial Management", order: 10,
    requirement: { permissions: ["financials.view"] } },

  { id: "invoices", label: "Invoices to Banks", path: "/invoices", icon: "Receipt",
    section: "Financial Management", order: 15,
    requirement: { anyPermission: ["financials.view", "invoices.view"] } },

  { id: "commissions", label: "Commission Management", path: "/commissions", icon: "Banknote",
    section: "Financial Management", order: 20,
    requirement: { permissions: ["commissions.view"] } },

  { id: "payouts", label: "Payout Management", path: "/payouts", icon: "Wallet",
    section: "Financial Management", order: 30,
    requirement: { permissions: ["payouts.view"] } },

  { id: "transactions", label: "Transactions", path: "/transactions", icon: "ArrowLeftRight",
    section: "Financial Management", order: 40,
    requirement: { permissions: ["financials.view"] } },

  { id: "ledger", label: "Accounting & Reconciliation", path: "/ledger", icon: "BookOpen",
    section: "Financial Management", order: 50,
    requirement: { anyPermission: ["financials.view", "ledger.view"] } },

  // ── Business ───────────────────────────────────────────────────────────────
  { id: "partners", label: "All Channel Partners", path: "/partners", icon: "Handshake",
    section: "Channel Partners Management", order: 10,
    requirement: { permissions: ["partners.view"] } },

  { id: "products", label: "Product Master", path: "/products", icon: "ShoppingBag",
    section: "Financial Support", order: 10,
    requirement: { anyPermission: ["masters.view", "credit.approve"] } },

  // ── Banks & Lenders (sidebar PDF: Financial Support → Banks and Lenders) ────
  // Read is open to every signed-in user at the RLS layer (reference data), so
  // the gate is about who has a reason to be here: the banking team, Credit,
  // and anyone who administers masters.
  { id: "lender-master", label: "Bank Master", path: "/lenders", icon: "Landmark",
    section: "Banks & Lenders", order: 10,
    requirement: { anyPermission: ["banking.view", "masters.view", "settings.configure"] } },

  { id: "lender-contacts", label: "Bank Employee Master", path: "/lenders/contacts", icon: "UsersRound",
    section: "Banks & Lenders", order: 20,
    requirement: { anyPermission: ["banking.view", "masters.view", "settings.configure"] } },

  { id: "lender-policies", label: "Lender Policy Matrix", path: "/lenders/policies", icon: "Scale",
    section: "Banks & Lenders", order: 30,
    requirement: { anyPermission: ["banking.view", "masters.view", "settings.configure", "credit.view"] } },

  // Ref: BF-BP-HRSP v1.1 §23 Target Management — branch/RSM/NSM targets and
  // live achievement against them.
  { id: "targets", label: "Goals & Targets", path: "/targets", icon: "Crosshair",
    section: "Overview", order: 25,
    requirement: { permissions: ["targets.view"] } },

  // ── Team (managers only) ───────────────────────────────────────────────────
  { id: "manager-team", label: "My Team", path: "/manager/team", icon: "Users",
    section: "Team", order: 10,
    requirement: { minScope: "team", permissions: ["dashboard.view"] } },

  { id: "manager-pipeline", label: "Lead Pipeline", path: "/manager/pipeline", icon: "GitMerge",
    section: "Team", order: 20,
    requirement: { minScope: "team", permissions: ["leads.view"] } },

  { id: "manager-performance", label: "Performance", path: "/manager/performance", icon: "UserCheck",
    section: "Team", order: 30,
    requirement: { minScope: "team", permissions: ["reports.view"] } },

  // ── Partner portal ─────────────────────────────────────────────────────────
  // Labelled distinctly from "employee-leads" below (not just "My Leads") —
  // both require only `leads.view`, which `is_super_admin()` bypasses
  // entirely (checkAccess's own blanket short-circuit, by design), so a
  // super admin sees both regardless of the `roles: ["partner"]` line here.
  // Identical labels in two different sidebar sections read as a duplicate
  // for that one account, even though a real partner or employee only ever
  // sees the one that applies to them.
  { id: "partner-hub", label: "Submitted Leads", path: "/partner-hub", icon: "HeartHandshake",
    section: "My Business", order: 10,
    requirement: { roles: ["partner"], permissions: ["leads.view"] } },

  { id: "partner-commissions", label: "My Commissions", path: "/partner/commissions", icon: "PiggyBank",
    section: "My Business", order: 20,
    requirement: { roles: ["partner"], permissions: ["commissions.view"] } },

  { id: "partner-payouts", label: "Payout Status", path: "/partner/payouts", icon: "Receipt",
    section: "My Business", order: 30,
    requirement: { roles: ["partner"], permissions: ["payouts.view"] } },

  // ── Customer portal ────────────────────────────────────────────────────────
  { id: "my-applications", label: "My Applications", path: "/my-applications", icon: "Layers",
    section: "My Portal", order: 10,
    requirement: { roles: ["customer"], permissions: ["applications.view"] } },

  { id: "customer-documents", label: "Upload Documents", path: "/customer/documents", icon: "FileText",
    section: "My Portal", order: 20,
    requirement: { roles: ["customer"], permissions: ["documents.view"] } },

  { id: "customer-kyc", label: "KYC Status", path: "/customer/kyc", icon: "BadgeCheck",
    section: "My Portal", order: 30,
    requirement: { roles: ["customer"], permissions: ["kyc.view"] } },

  { id: "customer-support", label: "Support", path: "/customer/support", icon: "PhoneCall",
    section: "My Portal", order: 40,
    requirement: { roles: ["customer"], permissions: ["tickets.view"] } },

  // ── Reporting ──────────────────────────────────────────────────────────────
  { id: "reports", label: "Reports", path: "/reports", icon: "ClipboardList",
    section: "Reporting", order: 10,
    requirement: { permissions: ["reports.view"] } },

  // ── Account (always available to a signed-in user) ─────────────────────────
  // An empty requirement means "any authenticated context". `checkAccess`
  // still refuses a null context, so these are not public.
  { id: "notifications", label: "Notifications", path: "/notifications", icon: "Bell",
    section: "Account", order: 10, wiredPermission: "notifications.view",
    requirement: {} },

  { id: "profile", label: "My Profile", path: "/profile", icon: "UserCircle",
    section: "Account", order: 15,
    requirement: {} },

  // Any working role with a dashboard gets My Tasks (a custom role code used to be left out). Customers and
  // partners are kept away from it by the outsider page list below.
  { id: "tasks", label: "My Tasks", path: "/tasks", icon: "ListChecks",
    section: "Account", order: 17,
    requirement: { permissions: ["dashboard.view"] } },

  { id: "help", label: "Help & Support", path: "/help", icon: "LifeBuoy",
    section: "Account", order: 40,
    requirement: {} },

  { id: "settings", label: "Settings", path: "/settings", icon: "Settings",
    section: "Account", order: 20,
    requirement: {} },

  // ═══════════════════════════════════════════════════════════════════════════
  // DEPARTMENT ROUTES  (added in the Stabilization Sprint — BUG-05)
  // ═══════════════════════════════════════════════════════════════════════════
  // These 21 routes existed in App.tsx but not here, so they were reachable
  // without appearing in the menu — precisely the "hidden-but-accessible
  // route" this registry exists to prevent. Every one now declares the
  // permission that governs both its menu entry and its guard.

  // Credit's own workbench lives at /credit (Operations section, above) —
  // finance/verification, finance/eligibility and finance/pending were
  // placeholder categorizations for the same credit_queue() data and are
  // now redirects (App.tsx), so no registry entry for them here.

  // ── Banking department ────────────────────────────────────────────────────
  { id: "bank-eligible", label: "Eligible Files", path: "/bank/eligible", icon: "Landmark",
    section: "Lead Management", order: 51,
    requirement: { permissions: ["banking.view"] } },

  { id: "bank-approvals", label: "Approval Workflow", path: "/bank/approvals", icon: "BadgeCheck",
    section: "Lead Management", order: 52,
    requirement: { permissions: ["banking.view"] } },

  { id: "bank-disbursement", label: "Disbursement", path: "/bank/disbursement", icon: "Banknote",
    section: "Lead Management", order: 53,
    requirement: { permissions: ["banking.view"] } },

  // ── Employee workspace ────────────────────────────────────────────────────
  // No separate nav entry for /employee/tasks: it renders the exact same
  // page as "tasks" above (see App.tsx's comment — /tasks is a deliberate
  // alias), so a second registry entry only produced a second "My Tasks"
  // row in the sidebar for every staff account. The route itself still
  // works — RoleGuard falls back to its `roles={EMPLOYEE}` prop for any
  // path with no registry entry.
  { id: "employee-leads", label: "My Leads", path: "/employee/leads", icon: "Target",
    section: "Overview", order: 31,
    requirement: { permissions: ["leads.view"] } },

  { id: "employee-status", label: "My Status", path: "/employee/status", icon: "Activity",
    section: "Overview", order: 32,
    requirement: { permissions: ["dashboard.view"] } },

  // ── Admin ─────────────────────────────────────────────────────────────────
  { id: "admin-workflow", label: "Approval Workflows", path: "/admin/workflow", icon: "Workflow",
    section: "Administrations", order: 40,
    requirement: { anyPermission: ["workflow.configure", "workflow.view"] } },

  { id: "admin-assignments", label: "Lead Assignment", path: "/admin/assignments", icon: "Shuffle",
    section: "Lead Management", order: 20,
    requirement: { permissions: ["applications.assign"] } },

  // ── Partner onboarding (0078) ─────────────────────────────────────────────
  // Applicant side: the person going through the workflow.
  { id: "my-partner-application", label: "My Application", path: "/onboarding/application", icon: "ClipboardCheck",
    section: "My Business", order: 4,
    requirement: { roles: ["partner_applicant"] } },

  // Staff side: verification, review, approval, agreement, joining, activation.
  { id: "partner-onboarding", label: "Partner Verification & Approval", path: "/team/partner-onboarding", icon: "UserPlus",
    section: "Channel Partners Management", order: 20,
    requirement: { anyPermission: ["onboarding.view", "onboarding.edit", "onboarding.approve", "onboarding.assign", "onboarding_review.view"] } },

  // ── HR recruitment (0079) ─────────────────────────────────────────────────
  // Branch managers (create), RSM/NSM (review), HR (operate), Head Office (approve).
  // Phase 11 "Employee Master" / sidebar PDF "Employee Management": the people
  // record (profile, employment, statutory, salary account, reporting line).
  { id: "employee-master", label: "Employee Master", path: "/employees", icon: "IdCard",
    section: "Human Resources Management", order: 5,
    requirement: { anyPermission: ["employees.view", "users.view"] } },

  { id: "hr-recruitment", label: "Recruitment & Hiring", path: "/hr/recruitment", icon: "UserSquare2",
    section: "Human Resources Management", order: 10,
    requirement: { anyPermission: ["hr_recruit.view", "hr_recruit.create", "hr_recruit.edit", "hr_recruit.approve", "hr_recruit.assign", "hr_recruit_review.view"] } },

  // ── Onboarding (entry points, not menu clutter) ───────────────────────────
  { id: "onboarding-customer", label: "New Application", path: "/onboarding/customer", icon: "FilePlus",
    section: "My Portal", order: 5,
    requirement: { roles: ["customer"] } },

  { id: "onboarding-partner", label: "Partner Onboarding", path: "/onboarding/partner", icon: "Handshake",
    section: "My Business", order: 5,
    requirement: { roles: ["partner"] } },
];

// Screens built on the screen engine register themselves from one list.
NAV_REGISTRY.push(
  ...SCREENS.map((s): NavEntry => ({
    id: s.id, label: s.label, path: s.path, icon: s.icon, section: s.section, order: s.order,
    requirement: { anyPermission: s.perms as AccessRequirement["anyPermission"] },
  })),
);

/** Section display order. Sections not listed sort last, alphabetically. */
const SECTION_ORDER = [
  "Overview",
  "Team",
  "My Business",
  "My Portal",
  "Lead Management",
  "Login Management",
  "Operations Management",
  "Customer Management",
  "Channel Partners Management",
  "Our Team Management",
  "Human Resources Management",
  "Financial Management",
  "Financial Support",
  "Banks & Lenders",
  "Customer Portfolio",
  "Operations",
  "Business",
  "Administrations",
  "Administration",
  "Reporting",
  "Account",
];

/**
 * Build the menu for a context. Entries the user cannot reach are removed, and
 * empty sections disappear with them.
 *
 * `checkAccess()` deliberately waves every requirement through for
 * `super_admin` — that bypass exists for ACCESS (routes, the RLS mirror),
 * the same way `is_super_admin()` bypasses Postgres RLS. Left alone here, it
 * means a super admin's sidebar renders "My Business" (the partner
 * self-service portal) and "My Portal" (the customer self-service portal)
 * in full alongside every staff section — every panel merged into one,
 * regardless of the account's actual role. A role-scoped entry (`roles:
 * [...]`) only belongs in the MENU for someone who actually holds one of
 * those roles; `hasAnyRole` doesn't carry the super-admin bypass, so it
 * re-checks that literally. This changes what renders, not what a route or
 * RLS allows — an entry hidden here is still reachable by URL, same as any
 * other menu-only decision in this file.
 */
/**
 * Customers and channel partners see only these pages; everything else is staff
 * work. Permissions alone could not express this: those roles hold
 * "applications.view" or "tickets.view" for their OWN records, which also
 * opened the staff screens guarded by the same permission.
 */
const OUTSIDER_PATHS = [
  "/dashboard", "/notifications", "/profile", "/help", "/settings",
  "/onboarding/customer", "/my-applications", "/customer/documents", "/customer/kyc", "/customer/support",
  "/onboarding/application", "/onboarding/partner", "/leads", "/partner-hub", "/partner/commissions", "/partner/payouts",
];

/** A customer or partner account that is not also on the staff list. */
export const isOutsider = (ctx: ResolvedAuthContext) =>
  !ctx.employee && (ctx.user.principal_type === "customer" || ctx.user.principal_type === "partner");

// Exact matches only: "/leads" is theirs, "/leads/inbox" is a staff screen.
export const outsiderMayOpen = (path: string) => OUTSIDER_PATHS.includes(path.replace(/\/+$/, "") || "/");

export function buildNavigation(ctx: ResolvedAuthContext | null, wired = false): NavSection[] {
  if (!ctx) return [];

  const visible = NAV_REGISTRY.filter((entry) => {
    if (!checkAccess(ctx, entry.requirement).allowed) return false;
    if (entry.requirement.roles?.length && !hasAnyRole(ctx, entry.requirement.roles)) return false;
    if (isOutsider(ctx) && !outsiderMayOpen(entry.path)) return false;
    if (wired && entry.wiredPermission && !ctx.permissions.has(entry.wiredPermission) && !hasAnyRole(ctx, ["super_admin"])) return false;
    return true;
  });

  const grouped = new Map<string, NavEntry[]>();
  for (const entry of visible) {
    const list = grouped.get(entry.section) ?? [];
    list.push(entry);
    grouped.set(entry.section, list);
  }

  return [...grouped.entries()]
    .map(([title, items]) => ({
      title,
      items: items.sort((a, b) => a.order - b.order),
    }))
    .sort((a, b) => {
      const ai = SECTION_ORDER.indexOf(a.title);
      const bi = SECTION_ORDER.indexOf(b.title);
      if (ai === -1 && bi === -1) return a.title.localeCompare(b.title);
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    });
}

/**
 * The requirement guarding a path. Returned to the router so the guard and the
 * menu can never disagree.
 *
 * Longest-prefix match, so `/manager/team` resolves to its own entry rather
 * than to a shorter one that happens to share a prefix.
 */
export function requirementForPath(path: string): AccessRequirement | null {
  let best: NavEntry | null = null;
  for (const entry of NAV_REGISTRY) {
    if (path === entry.path || path.startsWith(entry.path + "/")) {
      if (!best || entry.path.length > best.path.length) best = entry;
    }
  }
  return best?.requirement ?? null;
}

/** Page title for a path, derived from the same registry. */
export function titleForPath(path: string): string | null {
  let best: NavEntry | null = null;
  for (const entry of NAV_REGISTRY) {
    if (path === entry.path || path.startsWith(entry.path + "/")) {
      if (!best || entry.path.length > best.path.length) best = entry;
    }
  }
  return best?.label ?? null;
}

/** Every path the context may reach — used by tests to assert no leakage. */
export function reachablePaths(ctx: ResolvedAuthContext | null): string[] {
  if (!ctx) return [];
  return NAV_REGISTRY.filter((e) => checkAccess(ctx, e.requirement).allowed).map(
    (e) => e.path,
  );
}
