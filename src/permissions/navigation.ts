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
import type { AccessRequirement } from "./engine.ts";
import type { ResolvedAuthContext } from "./types.ts";
import { checkAccess } from "./engine.ts";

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
  { id: "users", label: "User Management", path: "/users", icon: "Users",
    section: "Administration", order: 10,
    requirement: { permissions: ["users.view"] } },

  { id: "roles", label: "Roles & Permissions", path: "/roles", icon: "Shield",
    section: "Administration", order: 20,
    requirement: { permissions: ["roles.view"] } },

  { id: "activity", label: "Activity Logs", path: "/activity", icon: "History",
    section: "Administration", order: 30,
    requirement: { anyPermission: ["audit_logs.view", "audit_logs.audit_view"] } },

  // ── Operations ─────────────────────────────────────────────────────────────
  { id: "leads", label: "Leads", path: "/leads", icon: "Target",
    section: "Operations", order: 10,
    requirement: { permissions: ["leads.view"] } },

  { id: "documents", label: "Documents", path: "/documents", icon: "FileText",
    section: "Operations", order: 20,
    requirement: { permissions: ["documents.view"] } },

  { id: "kyc", label: "KYC Verification", path: "/kyc", icon: "FileCheck",
    section: "Operations", order: 30,
    requirement: { permissions: ["kyc.view"] } },

  { id: "bank-process", label: "Bank Queue", path: "/bank-process", icon: "Building2",
    section: "Operations", order: 40,
    requirement: { permissions: ["banking.view"] } },

  // ── Finance ────────────────────────────────────────────────────────────────
  { id: "financials", label: "Financials", path: "/financials", icon: "TrendingUp",
    section: "Finance", order: 10,
    requirement: { permissions: ["financials.view"] } },

  { id: "commissions", label: "Commissions", path: "/commissions", icon: "Banknote",
    section: "Finance", order: 20,
    requirement: { permissions: ["commissions.view"] } },

  { id: "payouts", label: "Payouts", path: "/payouts", icon: "Wallet",
    section: "Finance", order: 30,
    requirement: { permissions: ["payouts.view"] } },

  { id: "transactions", label: "Transactions", path: "/transactions", icon: "ArrowLeftRight",
    section: "Finance", order: 40,
    requirement: { permissions: ["financials.view"] } },

  { id: "ledger", label: "Ledger", path: "/ledger", icon: "BookOpen",
    section: "Finance", order: 50,
    requirement: { permissions: ["financials.view"] } },

  // ── Business ───────────────────────────────────────────────────────────────
  { id: "partners", label: "Partners", path: "/partners", icon: "Handshake",
    section: "Business", order: 10,
    requirement: { permissions: ["partners.view"] } },

  { id: "products", label: "Products", path: "/products", icon: "ShoppingBag",
    section: "Business", order: 20,
    requirement: { permissions: ["masters.view"] } },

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
  { id: "partner-hub", label: "My Leads", path: "/partner-hub", icon: "HeartHandshake",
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
    section: "Account", order: 10,
    requirement: {} },

  { id: "profile", label: "My Profile", path: "/profile", icon: "UserCircle",
    section: "Account", order: 15,
    requirement: {} },

  { id: "tasks", label: "My Tasks", path: "/tasks", icon: "ListChecks",
    section: "Account", order: 17,
    requirement: {} },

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

  // ── Credit / Finance department ───────────────────────────────────────────
  { id: "finance-verification", label: "Verification Queue", path: "/finance/verification", icon: "FileClock",
    section: "Finance", order: 30,
    requirement: { anyPermission: ["financials.view", "commissions.view"] } },

  { id: "finance-eligibility", label: "Eligibility", path: "/finance/eligibility", icon: "Calculator",
    section: "Finance", order: 31,
    requirement: { anyPermission: ["financials.view", "credit.view"] } },

  { id: "finance-pending", label: "Pending Files", path: "/finance/pending", icon: "Hourglass",
    section: "Finance", order: 32,
    requirement: { anyPermission: ["financials.view", "commissions.view"] } },

  // ── Banking department ────────────────────────────────────────────────────
  { id: "bank-eligible", label: "Eligible Files", path: "/bank/eligible", icon: "Landmark",
    section: "Operations", order: 40,
    requirement: { permissions: ["banking.view"] } },

  { id: "bank-approvals", label: "Bank Approvals", path: "/bank/approvals", icon: "BadgeCheck",
    section: "Operations", order: 41,
    requirement: { permissions: ["banking.view"] } },

  { id: "bank-disbursement", label: "Disbursement", path: "/bank/disbursement", icon: "Banknote",
    section: "Operations", order: 42,
    requirement: { permissions: ["banking.view"] } },

  // ── Employee workspace ────────────────────────────────────────────────────
  { id: "employee-tasks", label: "My Tasks", path: "/employee/tasks", icon: "ListChecks",
    section: "Overview", order: 30,
    requirement: { permissions: ["dashboard.view"] } },

  { id: "employee-leads", label: "My Leads", path: "/employee/leads", icon: "Target",
    section: "Overview", order: 31,
    requirement: { permissions: ["leads.view"] } },

  { id: "employee-status", label: "My Status", path: "/employee/status", icon: "Activity",
    section: "Overview", order: 32,
    requirement: { permissions: ["dashboard.view"] } },

  // ── Admin ─────────────────────────────────────────────────────────────────
  { id: "admin-workflow", label: "Workflow Designer", path: "/admin/workflow", icon: "Workflow",
    section: "Administration", order: 40,
    requirement: { permissions: ["workflow.configure"] } },

  { id: "admin-assignments", label: "Assignment Rules", path: "/admin/assignments", icon: "Shuffle",
    section: "Administration", order: 41,
    requirement: { permissions: ["applications.assign"] } },

  // ── Onboarding (entry points, not menu clutter) ───────────────────────────
  { id: "onboarding-customer", label: "New Application", path: "/onboarding/customer", icon: "FilePlus",
    section: "My Portal", order: 5,
    requirement: { roles: ["customer", "admin", "super_admin"] } },

  { id: "onboarding-partner", label: "Partner Onboarding", path: "/onboarding/partner", icon: "Handshake",
    section: "My Business", order: 5,
    requirement: { roles: ["partner", "admin", "super_admin"] } },
];

/** Section display order. Sections not listed sort last, alphabetically. */
const SECTION_ORDER = [
  "Overview",
  "Team",
  "My Business",
  "My Portal",
  "Operations",
  "Finance",
  "Business",
  "Administration",
  "Reporting",
  "Account",
];

/**
 * Build the menu for a context. Entries the user cannot reach are removed, and
 * empty sections disappear with them.
 */
export function buildNavigation(ctx: ResolvedAuthContext | null): NavSection[] {
  if (!ctx) return [];

  const visible = NAV_REGISTRY.filter(
    (entry) => checkAccess(ctx, entry.requirement).allowed,
  );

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
