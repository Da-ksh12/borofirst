/**
 * Presentation constants for the app chrome.
 *
 * ── This file no longer decides what anyone can see ──────────────────────────
 * It used to export `getNavGroups(role)` backed by a hardcoded
 * `Record<Role, NavGroup[]>`. That was BUG-05: the menu was built from a role
 * string while the route guard read the permission registry, so the two could
 * disagree — a link could stay visible after its permission was revoked, or
 * vanish while the route still resolved.
 *
 * The menu now comes from `permissions/navigation.ts` for every surface
 * (Sidebar, BottomNav, TopNav titles, RoleGuard). What remains here is
 * strictly cosmetic: how to spell a role and what colour to tint its chip.
 *
 * `Role` is the nine-way COARSE bucket used for that chip and for a few legacy
 * prop types. It is not the authorisation role — users hold many of those, from
 * `context.roles`. Do not reintroduce access decisions here.
 */

import type { Role } from "@/lib/permissions.ts";

export type { Role };

export const ROLE_LABELS: Record<Role, string> = {
  super_admin: "Super Admin",
  admin:       "Administrator",
  manager:     "Manager",
  employee:    "Employee",
  finance:     "Finance",
  accounts:    "Accounts",
  bank:        "Bank",
  partner:     "Partner",
  customer:    "Customer",
};

export const ROLE_COLORS: Record<Role, { bg: string; text: string; dot: string }> = {
  super_admin: { bg: "bg-purple-100",  text: "text-purple-700",  dot: "bg-purple-500"  },
  admin:       { bg: "bg-blue-100",    text: "text-blue-700",    dot: "bg-blue-500"    },
  manager:     { bg: "bg-indigo-100",  text: "text-indigo-700",  dot: "bg-indigo-500"  },
  employee:    { bg: "bg-slate-100",   text: "text-slate-600",   dot: "bg-slate-400"   },
  finance:     { bg: "bg-emerald-100", text: "text-emerald-700", dot: "bg-emerald-500" },
  accounts:    { bg: "bg-teal-100",    text: "text-teal-700",    dot: "bg-teal-500"    },
  bank:        { bg: "bg-cyan-100",    text: "text-cyan-700",    dot: "bg-cyan-500"    },
  partner:     { bg: "bg-amber-100",   text: "text-amber-700",   dot: "bg-amber-500"   },
  customer:    { bg: "bg-orange-100",  text: "text-orange-700",  dot: "bg-orange-500"  },
};

export const PAGE_TITLES: Record<string, string> = {
  "/dashboard":              "Dashboard",
  "/analytics":              "Analytics",
  "/users":                  "User Management",
  "/roles":                  "Roles & Permissions",
  "/leads":                  "Lead Management",
  "/documents":              "Documents",
  "/kyc":                    "KYC Verification",
  "/commissions":            "Commissions",
  "/payouts":                "Payouts",
  "/bank-process":           "Bank Queue",
  "/notifications":          "Notifications",
  "/activity":               "Activity Logs",
  "/reports":                "Reports",
  "/settings":               "Settings",
  "/financials":             "Financials",
  "/transactions":           "Transactions",
  "/ledger":                 "Ledger",
  "/insurance":              "Insurance",
  "/banking":                "Banking",
  "/partners":               "Partners",
  "/tasks":                  "Tasks",
  "/performance":            "Performance",
  "/partner-hub":            "My Leads",
  "/my-applications":        "My Applications",
  "/products":               "Products",
  "/profile":                "My Profile",
  "/help":                   "Help & Support",
  "/onboarding/customer":    "Customer Application",
  "/onboarding/partner":     "Partner Registration",
  // Finance dept
  "/finance/verification":   "Verification Queue",
  "/finance/eligibility":    "Eligibility Review",
  "/finance/pending":        "Pending Cases",
  // Bank dept
  "/bank/eligible":          "Eligible Leads",
  "/bank/approvals":         "Approvals",
  "/bank/disbursement":      "Disbursement",
  // Partner panel
  "/partner/commissions":    "My Commissions",
  "/partner/payouts":        "Payout Status",
  // Customer portal
  "/customer/documents":     "Upload Documents",
  "/customer/kyc":           "KYC Status",
  "/customer/support":       "Support",
  // Employee
  "/employee/tasks":         "Task Queue",
  "/employee/leads":         "Assigned Leads",
  "/employee/status":        "Status Updates",
  // Manager
  "/manager/team":           "My Team",
  "/manager/pipeline":       "Lead Pipeline",
  "/manager/performance":    "Performance",
  // Admin
  "/admin/workflow":         "Workflow Monitor",
  "/admin/assignments":      "Assignments",
};
