/**
 * Setup & Readiness — what is configured, and what is still missing, before the
 * business can run on the software.
 *
 * Every check reads LIVE data (counts and completeness), so it stays true as the
 * Admin fills things in. It exists because a fresh system — or one just cleared for
 * a fresh start — fails in quiet ways: public sign-up errors until the `customer`
 * role exists, a lender is never recommended without a product policy, a partner
 * application has nobody to review it until the NSM/RSM roles are filled.
 *
 * Items marked `client` are not software gaps: they are inputs only Borofirst can
 * supply (real commission rates, the legal text of the agreements, an email/SMS
 * provider). They are listed so nothing is forgotten, with who must provide them.
 */
import { useQuery } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";

export type CheckStatus = "ok" | "attention" | "blocked" | "client";

export type SetupCheck = {
  id: string;
  group: string;
  title: string;
  status: CheckStatus;
  detail: string;
  /** Where to go to fix it. */
  to?: string;
  action?: string;
};

type Sb = ReturnType<typeof requireSupabase>;

async function count(sb: Sb, table: string, build?: (q: any) => any): Promise<number> {
  let q = sb.from(table).select("*", { count: "exact", head: true });
  if (build) q = build(q);
  const { count: n, error } = await q;
  if (error) {
    // A table the signed-in person may not read is "unknown", not zero.
    if (error.code === "42501" || error.code === "PGRST205") return -1;
    throw toAppError(error);
  }
  return n ?? 0;
}

/** Roles the software looks up BY CODE. Recreating them with another code silently breaks the behaviour in `why`. */
export const REQUIRED_ROLES: { code: string; alt?: string[]; label: string; critical: boolean; why: string }[] = [
  { code: "customer", label: "Customer", critical: true, why: "public customer sign-up" },
  { code: "partner_applicant", label: "Partner Applicant", critical: true, why: "partner registration and onboarding" },
  { code: "partner", label: "Partner", critical: true, why: "active partner portal access" },
  { code: "md", label: "MD", critical: false, why: "final partner / hiring approval and revenue share" },
  { code: "nsm", label: "NSM", critical: false, why: "reviews RSM and ZSM partner applications and hiring requests" },
  { code: "zsm", label: "ZSM", critical: false, why: "zone level of the sales hierarchy" },
  { code: "rsm", label: "RSM", critical: false, why: "reviews BSM partner applications and hiring requests" },
  { code: "branch_manager", alt: ["bsm"], label: "Branch Manager / BSM", critical: false, why: "branch level: raises manpower requests, reviews channel partners" },
  { code: "hr_manager", alt: ["head_hr"], label: "HR Manager", critical: false, why: "recruitment and the employee master" },
  { code: "finance_manager", alt: ["cfo", "accounts_manager"], label: "Finance Manager", critical: false, why: "commissions, payouts and reconciliation" },
  { code: "credit_manager", alt: ["head_credit"], label: "Credit Manager", critical: false, why: "credit assessment and lender recommendation" },
  { code: "banking_manager", alt: ["banking_executive", "head_banking"], label: "Banking Manager", critical: false, why: "bank login, queries and disbursement" },
  { code: "verification_executive", label: "Verification Executive", critical: false, why: "partner document and background verification" },
];

export function useSetupChecks() {
  return useQuery({
    queryKey: ["setup-readiness"],
    enabled: isSupabaseConfigured,
    staleTime: 10_000,
    queryFn: async (): Promise<SetupCheck[]> => {
      const sb = requireSupabase();
      const today = new Date().toISOString().slice(0, 10);
      const in60 = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);

      const [roles, company, nUsers, nEmployees, noMgr, branches, branchNoHead, depts, desigs, cats, products, lenders, empanelled, lenderPolicies,
        lenderExpiring, rules, matrix, sources, docTypes, workflows, series, noPan, partners] = await Promise.all([
        sb.from("roles").select("code").is("deleted_at", null).eq("is_active", true),
        sb.from("companies").select("legal_name,cin,pan,gstin,registered_address,contact_email,contact_phone").is("deleted_at", null).limit(1).maybeSingle(),
        count(sb, "users", (q) => q.is("deleted_at", null)),
        count(sb, "employees", (q) => q.is("deleted_at", null).in("status", ["joined", "probation", "confirmed", "on_notice"])),
        count(sb, "employees", (q) => q.is("deleted_at", null).is("reporting_manager_id", null).in("status", ["joined", "probation", "confirmed", "on_notice"])),
        count(sb, "org_units", (q) => q.eq("unit_type", "branch").is("deleted_at", null)),
        count(sb, "org_units", (q) => q.eq("unit_type", "branch").is("deleted_at", null).is("head_employee_id", null)),
        count(sb, "departments", (q) => q.is("deleted_at", null)),
        count(sb, "designations", (q) => q.is("deleted_at", null)),
        count(sb, "product_categories", (q) => q.eq("is_active", true)),
        count(sb, "products", (q) => q.is("deleted_at", null).eq("is_active", true).eq("is_approved", true)),
        count(sb, "lenders", (q) => q.is("deleted_at", null).eq("is_active", true)),
        count(sb, "lenders", (q) => q.is("deleted_at", null).eq("is_active", true).eq("is_empanelled", true)),
        count(sb, "lender_products", (q) => q.eq("is_active", true)),
        count(sb, "lenders", (q) => q.is("deleted_at", null).eq("is_active", true).lte("agreement_valid_till", in60)),
        count(sb, "commission_rules", (q) => q.eq("is_active", true)),
        count(sb, "revenue_share_matrix_versions", (q) => q.eq("status", "active")),
        count(sb, "lead_sources", (q) => q.eq("is_active", true)),
        count(sb, "document_types", (q) => q.eq("is_active", true)),
        count(sb, "workflow_definitions", (q) => q.eq("is_active", true)),
        count(sb, "number_series", (q) => q.eq("is_active", true)),
        count(sb, "employees", (q) => q.is("deleted_at", null).is("pan", null).in("status", ["joined", "probation", "confirmed", "on_notice"])),
        count(sb, "partners", (q) => q.is("deleted_at", null)),
      ]);
      void today; void partners;

      const out: SetupCheck[] = [];
      const add = (c: SetupCheck) => out.push(c);
      const n = (v: number) => (v < 0 ? "unknown (no access)" : String(v));

      // ── Access & roles ───────────────────────────────────────────────────────
      const have = new Set(((roles.data ?? []) as Array<{ code: string }>).map((r) => r.code));
      const missing = REQUIRED_ROLES.filter((r) => !have.has(r.code) && !(r.alt ?? []).some((a) => have.has(a)));
      const missingCritical = missing.filter((m) => m.critical);
      add({
        id: "roles-critical", group: "Access & roles", title: "Roles the sign-up flows depend on",
        status: missingCritical.length ? "blocked" : "ok",
        detail: missingCritical.length
          ? `Missing: ${missingCritical.map((m) => `${m.label} (code "${m.code}")`).join(", ")}. Until they exist, ${missingCritical.map((m) => m.why).join("; ")} will fail.`
          : "Customer, Partner Applicant and Partner roles exist.",
        to: "/roles", action: "Open Roles",
      });
      const missingOther = missing.filter((m) => !m.critical);
      add({
        id: "roles-hierarchy", group: "Access & roles", title: "Roles for the sales hierarchy and departments",
        status: missingOther.length ? "attention" : "ok",
        detail: missingOther.length
          ? `${missingOther.length} of ${REQUIRED_ROLES.length - 3} not created yet: ${missingOther.map((m) => m.label).join(", ")}. Create them with the SAME codes the software looks up (${missingOther.map((m) => `"${m.code}"`).join(", ")}).`
          : "Every role the software looks up by code exists.",
        to: "/roles", action: "Open Roles",
      });
      add({
        id: "users", group: "Access & roles", title: "People with logins",
        status: nUsers <= 1 ? "attention" : "ok",
        detail: nUsers <= 1 ? "Only the Super Admin exists. Create staff in Employees & Users, or hire through Recruitment." : `${n(nUsers)} users, ${n(nEmployees)} current employees.`,
        to: "/users", action: "Open Employees & Users",
      });

      // ── Organisation ─────────────────────────────────────────────────────────
      const c = company.data as { legal_name: string; cin: string | null; pan: string | null; gstin: string | null; registered_address: string | null; contact_email: string | null; contact_phone: string | null } | null;
      const gaps = c ? ([["CIN", c.cin], ["PAN", c.pan], ["GSTIN", c.gstin], ["registered address", c.registered_address], ["contact email", c.contact_email], ["contact phone", c.contact_phone]] as const).filter(([, v]) => !v).map(([k]) => k) : ["the whole company profile"];
      add({
        id: "company", group: "Organisation", title: "Company profile", status: gaps.length ? "attention" : "ok",
        detail: gaps.length ? `Not filled in: ${gaps.join(", ")}. These print on agreements, invoices and offer letters.` : `${c!.legal_name} — complete.`,
        to: "/settings", action: "Open Settings",
      });
      add({
        id: "branches", group: "Organisation", title: "Branches", status: branches === 0 ? "blocked" : branchNoHead > 0 ? "attention" : "ok",
        detail: branches === 0 ? "No branches yet. Leads, employees and partners are all placed in a branch." : branchNoHead > 0 ? `${branchNoHead} of ${branches} branches have no branch head, so their sales hierarchy cannot be resolved.` : `${branches} branches, each with a head.`,
        to: "/branches", action: "Open Branches",
      });
      add({
        id: "dept", group: "Organisation", title: "Departments & designations", status: depts === 0 || desigs === 0 ? "blocked" : "ok",
        detail: depts === 0 || desigs === 0 ? "Departments and designations are needed to create employees." : `${n(depts)} departments, ${n(desigs)} designations.`,
        to: "/roles", action: "Open Departments",
      });
      add({
        id: "mgr", group: "Organisation", title: "Reporting managers", status: noMgr > 1 ? "attention" : "ok",
        detail: noMgr > 1 ? `${noMgr} current employees have no reporting manager (one — the top of the company — is expected). Visibility and approvals follow the reporting line.` : "Reporting lines are set.",
        to: "/employees", action: "Open Employee Master",
      });
      add({
        id: "emp-records", group: "Organisation", title: "Employee records", status: noPan > 0 ? "attention" : "ok",
        detail: noPan > 0 ? `${noPan} employees have no PAN on file. PAN is needed for payroll and TDS.` : "Statutory IDs recorded.",
        to: "/employees", action: "Open Employee Master",
      });

      // ── Products & lenders ───────────────────────────────────────────────────
      add({
        id: "products", group: "Products & lenders", title: "Product catalogue", status: cats === 0 || products === 0 ? "blocked" : "ok",
        detail: cats === 0 ? "No product categories yet." : products === 0 ? "Categories exist but no product is approved and active — leads cannot be matched to a product." : `${n(cats)} categories, ${n(products)} approved products.`,
        to: "/products", action: "Open Product Master",
      });
      add({
        id: "lenders", group: "Products & lenders", title: "Banks & lenders", status: lenders === 0 ? "blocked" : empanelled === 0 ? "attention" : "ok",
        detail: lenders === 0 ? "No lenders in the Bank Master — an application cannot be submitted to a bank." : empanelled === 0 ? `${lenders} lenders, none marked empanelled.` : `${n(lenders)} lenders (${n(empanelled)} empanelled).`,
        to: "/lenders", action: "Open Bank Master",
      });
      add({
        id: "lender-policy", group: "Products & lenders", title: "Lender product policies", status: lenders > 0 && lenderPolicies === 0 ? "blocked" : lenders === 0 ? "attention" : "ok",
        detail: lenders > 0 && lenderPolicies === 0 ? "Lenders exist but none has a product policy, so Credit can recommend no lender." : lenders === 0 ? "Add lenders first." : `${n(lenderPolicies)} active policies.`,
        to: "/lenders/policies", action: "Open Policy Matrix",
      });
      add({
        id: "agreements", group: "Products & lenders", title: "DSA agreement validity", status: lenderExpiring > 0 ? "attention" : "ok",
        detail: lenderExpiring > 0 ? `${lenderExpiring} lender agreement(s) have expired or end within 60 days.` : "No agreement is close to expiry.",
        to: "/lenders", action: "Open Bank Master",
      });
      add({
        id: "commission", group: "Products & lenders", title: "Commission rules", status: rules === 0 ? "blocked" : "ok",
        detail: rules === 0 ? "No commission rules — a disbursement cannot be converted into partner commission. The client must supply the real rates." : `${n(rules)} active rule(s).`,
        to: "/commissions", action: "Open Commission Management",
      });
      add({
        id: "revshare", group: "Products & lenders", title: "Hierarchy revenue-share matrix", status: matrix === 0 ? "attention" : "ok",
        detail: matrix === 0 ? "No active matrix. Without it the MD / NSM / RSM / BSM split of received revenue stays on hold." : "An approved matrix is active.",
        to: "/commissions", action: "Open Commission Management",
      });

      // ── Sales & workflow ─────────────────────────────────────────────────────
      add({ id: "sources", group: "Sales & workflow", title: "Lead sources", status: sources === 0 ? "blocked" : "ok", detail: sources === 0 ? "A lead cannot be created without a source." : `${n(sources)} active sources.` });
      add({ id: "doctypes", group: "Sales & workflow", title: "Document types", status: docTypes === 0 ? "attention" : "ok", detail: docTypes === 0 ? "No document types configured." : `${n(docTypes)} types.` });
      add({ id: "workflows", group: "Sales & workflow", title: "Workflow definitions", status: workflows === 0 ? "blocked" : "ok", detail: workflows === 0 ? "No active workflow — applications cannot move between stages." : `${n(workflows)} active.`, to: "/admin/workflow", action: "Open Approval Workflows" });
      add({ id: "series", group: "Sales & workflow", title: "Number series", status: series === 0 ? "blocked" : "ok", detail: series === 0 ? "No numbering configured for leads, applications and partners." : `${n(series)} series.` });

      // ── Inputs only Borofirst can supply ─────────────────────────────────────
      add({ id: "c-agreements", group: "Needs input from Borofirst", title: "Legal text of the agreements", status: "client", detail: "The partner, employee and DSA agreements still carry placeholder wording. Legal must supply the approved text and versions." });
      add({ id: "c-rates", group: "Needs input from Borofirst", title: "Real commission rates and TDS / GST rules", status: "client", detail: "Only illustrative examples exist in the documents (e.g. 0.35% home loan; 20% of eligible revenue). Finance must confirm the rates, the base they apply to, and TDS / GST treatment." });
      add({ id: "c-comms", group: "Needs input from Borofirst", title: "Email, SMS and WhatsApp provider", status: "client", detail: "Approval emails, review requests and reminders are built but are not sent until a provider is connected." });
      add({ id: "c-hierarchy", group: "Needs input from Borofirst", title: "Decide the sales hierarchy model", status: "client", detail: "The documents describe NSM / ZSM / RSM / BSM both as salaried employees and as commission partners, with BSM meaning two different roles. See the Client Document Review." });

      return out;
    },
  });
}
