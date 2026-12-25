/** Lead management, login desk, customer management and customer portfolio screens. */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { toAppError } from "@/lib/errors.ts";
import { convertLead } from "@/data/leads.ts";
import {
  ACTIVITY_TYPES, CUSTOMER_CATEGORIES, EMBED_EMP, L, PRIORITIES, TICKET_TYPES, c, count, empName, f, lk, one, partnerName, person, sel, sum, thisMonth,
} from "./common.ts";
import type { Ctx, Register, Report, Row, RowAction, Screen } from "./types.ts";
import RelationshipHistory from "./custom/RelationshipHistory.tsx";

const LEADS_V = ["leads.view"], APPS = ["applications.view"], CUST = ["customers.view"];

// ── follow-ups (used by Lead Management and Customer Portfolio) ──────────────
function followups(customersOnly: boolean): Register {
  return {
    kind: "register", table: "followups",
    select: `*,leads(first_name,last_name,lead_number),customers(first_name,last_name,phone),employees(${EMBED_EMP})`,
    order: ["scheduled_at", true],
    where: customersOnly ? (q) => q.not("customer_id", "is", null) : undefined,
    columns: [
      c("who", "Who", "text", (r) => person(r.customers) ?? person(r.leads)),
      c("followup_type", "Type", "badge"),
      c("scheduled_at", "Scheduled", "datetime"),
      c("owner", "Owner", "text", (r) => empName(r.employees)),
      c("status", "Status", "badge"),
      c("outcome_notes", "Notes"),
    ],
    stats: [
      { label: "Open", value: (r) => count(r, "status", "scheduled", "rescheduled") },
      { label: "Overdue", tone: "danger", value: (r) => r.filter((x) => ["scheduled", "rescheduled"].includes(x.status) && new Date(x.scheduled_at) < new Date()).length },
      { label: "Today", tone: "warning", value: (r) => r.filter((x) => String(x.scheduled_at).slice(0, 10) === new Date().toISOString().slice(0, 10)).length },
      { label: "Completed", tone: "success", value: (r) => count(r, "status", "completed") },
    ],
    tabs: [
      { id: "open", label: "Open", filter: (r) => ["scheduled", "rescheduled", "no_response", "customer_busy"].includes(r.status) },
      { id: "mine", label: "Mine", filter: (r, x) => r.assigned_to_id === x.employeeId },
      { id: "done", label: "Completed", filter: (r) => r.status === "completed" },
      { id: "all", label: "All" },
    ],
    addLabel: "Schedule follow-up",
    createPerms: ["followups.create"], removePerms: ["followups.edit"],
    fields: [
      customersOnly ? lk("customer_id", "Customer", L.customer, { required: true }) : lk("lead_id", "Lead", L.lead),
      ...(customersOnly ? [] : [lk("customer_id", "or Customer", L.customer)]),
      sel("followup_type", "Type", ACTIVITY_TYPES, { required: true, default: "call" }),
      f("scheduled_at", "When", "datetime", { required: true }),
      lk("assigned_to_id", "Owner", L.employee, { required: true, default: (x: Ctx) => x.employeeId ?? "" }),
      f("outcome_notes", "Notes", "textarea"),
    ],
    validate: (v) => (!customersOnly && !v.lead_id && !v.customer_id ? { lead_id: "Pick a lead or a customer" } : {}),
    actions: [
      { label: "Done", perms: ["followups.edit"], show: (r) => r.status !== "completed", fields: [f("outcome_notes", "What happened", "textarea", { required: true })], done: "Follow-up completed",
        run: async (r, v, x) => { const { error } = await x.sb.from("followups").update({ status: "completed", completed_at: new Date().toISOString(), outcome_notes: v.outcome_notes }).eq("id", r.id); if (error) throw toAppError(error); } },
      { label: "Reschedule", perms: ["followups.edit"], show: (r) => r.status !== "completed", fields: [f("scheduled_at", "New time", "datetime", { required: true })],
        run: async (r, v, x) => { const { error } = await x.sb.from("followups").update({ status: "rescheduled", scheduled_at: v.scheduled_at }).eq("id", r.id); if (error) throw toAppError(error); } },
    ],
    remove: "hard",
    emptyText: "Schedule calls, meetings and reminders so no customer is forgotten.",
  };
}

// ── activities (communication logs) ──────────────────────────────────────────
export function activityLog(opts: { who: "customer" | "partner" | "mail"; add: string; empty: string }): Register {
  const mail = opts.who === "mail";
  return {
    kind: "register", table: "activities",
    select: `*,customers(first_name,last_name),partners!activities_partner_id_fkey(full_name,business_name),applications(application_number),employees(${EMBED_EMP})`,
    order: ["occurred_at", false],
    where: (q) => mail ? q.eq("activity_type", "email").ilike("subject", "Disbursement confirmation%") : q.not(opts.who === "customer" ? "customer_id" : "partner_id", "is", null),
    columns: [
      mail ? c("app", "Application", "text", (r) => one(r.applications)?.application_number) : c("who", opts.who === "customer" ? "Customer" : "Partner", "text", (r) => (opts.who === "customer" ? person(r.customers) : partnerName(r.partners))),
      c("activity_type", "Type", "badge"), c("subject", "Subject"), c("body", "Details"), c("outcome", "Outcome"),
      c("by", "By", "text", (r) => empName(r.employees)), c("occurred_at", "When", "datetime"),
    ],
    stats: [
      { label: "Entries", value: (r) => r.length },
      { label: "This month", tone: "success", value: (r) => r.filter((x) => thisMonth(x.occurred_at)).length },
      ...(mail ? [{ label: "Confirmed", tone: "success" as const, value: (r: Row[]) => r.filter((x) => x.outcome === "Confirmed by banker").length }, { label: "Awaiting reply", tone: "warning" as const, value: (r: Row[]) => r.filter((x) => x.outcome === "Awaiting banker reply").length }] : []),
    ],
    addLabel: opts.add,
    createPerms: ["activities.create"],
    editable: false,
    fields: mail ? [
      lk("application_id", "Application", L.application, { required: true }),
      f("subject", "Subject", "text", { required: true, default: "Disbursement confirmation", hint: "Keep it starting with 'Disbursement confirmation'" }),
      f("body", "Amount, date, lender reference and any pending tranche", "textarea", { required: true }),
      sel("outcome", "Banker's reply", [["Awaiting banker reply", "Awaiting banker reply"], ["Confirmed by banker", "Confirmed by banker"], ["Mismatch reported", "Mismatch reported"]], { required: true, default: "Awaiting banker reply" }),
      f("occurred_at", "Sent on", "datetime"),
    ] : [
      opts.who === "customer" ? lk("customer_id", "Customer", L.customer, { required: true }) : lk("partner_id", "Partner", L.partner, { required: true }),
      sel("activity_type", "Type", ACTIVITY_TYPES, { required: true, default: "call" }),
      sel("direction", "Direction", ["outbound", "inbound"], { default: "outbound" }),
      f("subject", "Subject", "text", { required: true, full: true }),
      f("body", "Details", "textarea"), f("outcome", "Outcome"), f("occurred_at", "When", "datetime"),
    ],
    prepare: (v, x) => ({ ...v, activity_type: mail ? "email" : v.activity_type, direction: mail ? "outbound" : v.direction, performed_by_id: x.employeeId, occurred_at: v.occurred_at ?? new Date().toISOString() }),
    validate: (v) => (mail && !String(v.subject ?? "").startsWith("Disbursement confirmation") ? { subject: "Start the subject with 'Disbursement confirmation'" } : {}),
    emptyText: opts.empty,
  };
}

// ── customers ────────────────────────────────────────────────────────────────
const CUSTOMER_SELECT = `*,org_units(name),employees(${EMBED_EMP}),partners(full_name,business_name)`;
const customerColumns = [
  c("customer_code", "Code"), c("name", "Customer", "text", (r) => person(r)), c("phone", "Mobile"), c("email", "Email"),
  c("category", "Category", "badge"), c("branch", "Branch", "text", (r) => one(r.org_units)?.name),
  c("rm", "Relationship manager", "text", (r) => empName(r.employees)), c("kyc_status", "KYC", "badge"), c("created_at", "Added", "date"),
];
const customerStats = [
  { label: "Customers", value: (r: Row[]) => r.length },
  { label: "Added this month", tone: "success" as const, value: (r: Row[]) => r.filter((x) => thisMonth(x.created_at)).length },
  { label: "KYC approved", tone: "success" as const, value: (r: Row[]) => count(r, "kyc_status", "approved") },
  { label: "No relationship manager", tone: "warning" as const, value: (r: Row[]) => r.filter((x) => !x.relationship_manager_id).length },
];
const customerFields = [
  f("first_name", "First name", "text", { required: true }), f("last_name", "Last name"),
  f("phone", "Mobile", "phone", { required: true }), f("email", "Email", "email"),
  sel("category", "Category", CUSTOMER_CATEGORIES), f("date_of_birth", "Date of birth", "date"),
  f("pan", "PAN", "text", { placeholder: "ABCDE1234F" }), lk("occupation_id", "Occupation", L.occupation),
  lk("org_unit_id", "Branch", L.branch), lk("relationship_manager_id", "Relationship manager", L.employee),
];
const customerValidate = (v: Row) => {
  const e: Record<string, string> = {};
  if (v.pan && !/^[A-Za-z]{5}[0-9]{4}[A-Za-z]$/.test(String(v.pan).trim())) e.pan = "PAN looks like ABCDE1234F";
  if (v.date_of_birth && v.date_of_birth > new Date().toISOString().slice(0, 10)) e.date_of_birth = "Date of birth can't be in the future";
  return e;
};
const customerPrepare = async (v: Row, x: Ctx, existing?: Row) => ({
  ...v, pan: v.pan ? String(v.pan).toUpperCase() : null,
  ...(existing ? {} : { company_id: x.companyId, customer_code: await x.nextNumber("customer") }),
});
const customerRegister = (extra: Partial<Register>): Register => ({
  kind: "register", table: "customers", select: CUSTOMER_SELECT, where: (q) => q.is("deleted_at", null),
  columns: customerColumns, stats: customerStats, emptyText: "Customers appear here once registered or converted from a lead.", ...extra,
});

// ── cross-sell (several portfolio screens) ───────────────────────────────────
function crossSell(add: string, empty: string): Register {
  return {
    kind: "register", table: "cross_sell_opportunities",
    select: `*,customers(first_name,last_name,phone),products(name,code),employees(${EMBED_EMP})`,
    columns: [
      c("who", "Customer", "text", (r) => person(r.customers)), c("mobile", "Mobile", "text", (r) => one(r.customers)?.phone),
      c("product", "Offer", "text", (r) => one(r.products)?.name), c("rule_note", "Why"), c("score", "Score", "number"),
      c("owner", "Owner", "text", (r) => empName(r.employees)), c("expires_on", "Follow up by / renews", "date"), c("status", "Status", "badge"),
    ],
    stats: [
      { label: "Open", value: (r) => count(r, "status", "identified", "contacted", "interested") },
      { label: "Interested", tone: "success", value: (r) => count(r, "status", "interested") },
      { label: "Due in 30 days", tone: "warning", value: (r) => r.filter((x) => x.expires_on && x.expires_on <= new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10) && !["declined", "expired", "converted"].includes(x.status)).length },
      { label: "Converted", tone: "success", value: (r) => count(r, "status", "converted") },
    ],
    addLabel: add,
    fields: [
      lk("customer_id", "Customer", L.customer, { required: true }), lk("product_id", "Product offered", L.product, { required: true }),
      sel("status", "Status", ["identified", "contacted", "interested", "declined", "expired"], { required: true, default: "identified" }),
      lk("assigned_to_id", "Owner", L.employee), f("score", "Score (0–100)", "number"), f("expires_on", "Follow up by / renewal date", "date"),
      f("rule_note", "Why this customer", "textarea"),
    ],
    validate: (v) => (v.score !== "" && Number(v.score) > 100 ? { score: "Score is between 0 and 100" } : {}),
    prepare: (v, _x, existing) => ({ ...v, ...(existing ? {} : { origin: "manual" }) }),
    remove: "hard", emptyText: empty,
  };
}

const referralLeads = (byCustomer: boolean): Register => ({
  kind: "register", table: "leads",
  select: `id,lead_number,first_name,last_name,phone,status,is_duplicate,created_at,partner_id,referred_by_customer_id,partners(full_name,business_name,partner_code),customers!leads_referred_by_customer_id_fkey(first_name,last_name),lead_sources(name)`,
  where: (q) => byCustomer ? q.not("referred_by_customer_id", "is", null).is("deleted_at", null) : q.or("partner_id.not.is.null,referred_by_customer_id.not.is.null,referred_by_employee_id.not.is.null").is("deleted_at", null),
  columns: [
    c("lead_number", "Lead"), c("name", "Prospect", "text", (r) => person(r)), c("phone", "Mobile"),
    c("by", "Referred by", "text", (r) => partnerName(r.partners) ?? person(r.customers) ?? "Employee"),
    c("source", "Source", "text", (r) => one(r.lead_sources)?.name), c("status", "Status", "badge"), c("is_duplicate", "Duplicate", "bool"), c("created_at", "Received", "date"),
  ],
  stats: [
    { label: "Referrals", value: (r) => r.length },
    { label: "Disbursed", tone: "success", value: (r) => count(r, "status", "disbursed", "closed") },
    { label: "In progress", tone: "info", value: (r) => r.filter((x) => !["disbursed", "closed", "lost", "rejected"].includes(x.status)).length },
    { label: "Duplicates", tone: "warning", value: (r) => r.filter((x) => x.is_duplicate).length },
  ],
  tabs: [{ id: "all", label: "All" }, { id: "dup", label: "Duplicates", filter: (r) => r.is_duplicate }, { id: "won", label: "Disbursed", filter: (r) => ["disbursed", "closed"].includes(r.status) }],
  ...(byCustomer ? {
    addLabel: "Add customer referral",
    editable: false,
    fields: [
      lk("referred_by_customer_id", "Referred by customer", L.customer, { required: true }),
      f("first_name", "Prospect first name", "text", { required: true }), f("last_name", "Last name"),
      f("phone", "Mobile", "phone", { required: true }), f("requested_amount", "Loan amount (₹)", "money"),
      lk("lead_source_id", "Lead source", { table: "lead_sources", select: "id,name", label: (r) => r.name, filter: (q) => q.eq("is_active", true) }, { required: true }),
      f("consent_confirmed", "The prospect has agreed to be contacted", "bool"),
    ],
    validate: (v) => (v.consent_confirmed ? {} : { consent_confirmed: "Consent is required" }),
    create: async (v, x) => {
      const { consent_confirmed, ...row } = v;
      const { error } = await x.sb.from("leads").insert({ ...row, consent_confirmed });
      if (error) throw toAppError(error);
    },
  } : {}),
  note: byCustomer ? undefined : "Every lead that came through a partner, an existing customer or an employee, with its attribution and outcome.",
});

// ── login desk ───────────────────────────────────────────────────────────────
const queryActions: RowAction[] = [
  { label: "Respond", perms: ["queries.edit"], show: (r) => !["resolved", "closed"].includes(r.status), fields: [f("body", "Response", "textarea", { required: true })], done: "Response recorded",
    run: async (r, v, x) => { await x.call("respond_to_query", { p_query_id: r.id, p_body: v.body }); } },
  { label: "Close", perms: ["queries.edit"], show: (r) => !["closed"].includes(r.status), fields: [f("notes", "How it was resolved", "textarea", { required: true })], done: "Query closed",
    run: async (r, v, x) => { await x.call("close_query", { p_query_id: r.id, p_notes: v.notes }); } },
];

const loginReport = (groups: Report["groups"]): Report => ({
  kind: "report", table: "bank_logins",
  select: `id,status,submitted_amount,logged_in_at,lenders(name),applications(application_number,products(name,product_categories(name)),org_units(name),employees(${EMBED_EMP}))`,
  where: (q) => q.is("deleted_at", null),
  groups,
  metrics: [
    { label: "Logins", calc: (r) => r.length },
    { label: "Sanctioned", calc: (r) => count(r, "status", "sanctioned") },
    { label: "Rejected", calc: (r) => count(r, "status", "rejected") },
    { label: "Amount logged in", money: true, calc: (r) => sum(r, "submitted_amount") },
  ],
});
const G = {
  product: { id: "product", label: "Product", key: (r: Row) => one(one(r.applications)?.products)?.name },
  lender: { id: "lender", label: "Lender", key: (r: Row) => one(r.lenders)?.name },
  rm: { id: "rm", label: "RM", key: (r: Row) => empName(one(r.applications)?.employees) },
  branch: { id: "branch", label: "Branch", key: (r: Row) => one(one(r.applications)?.org_units)?.name },
  status: { id: "status", label: "Status", key: (r: Row) => String(r.status).replace(/_/g, " ") },
};

const APP_SELECT = `id,application_number,stage,requested_amount,created_at,lead_id,product_id,assigned_to_id,customers(first_name,last_name),products(name),lenders(name),org_units(name),employees(${EMBED_EMP}),application_document_checklist(status,is_mandatory,waived)`;
const docsProgress = (r: Row) => { const d = (r.application_document_checklist ?? []).filter((x: any) => x.is_mandatory && !x.waived); return d.length ? `${d.filter((x: any) => x.status === "approved").length}/${d.length}` : "No checklist"; };
const PRE_LOGIN = ["draft", "customer_registered", "documents_pending", "documents_received", "credit_review", "credit_approved", "operations_review", "login_ready"];
const appColumns = [
  c("application_number", "Application"), c("customer", "Customer", "text", (r) => person(r.customers)), c("product", "Product", "text", (r) => one(r.products)?.name),
  c("requested_amount", "Amount", "money"), c("rm", "RM", "text", (r) => empName(r.employees)), c("docs", "Documents approved", "text", docsProgress), c("stage", "Stage", "badge"),
];
const makeChecklist: RowAction = {
  label: "Build checklist", confirm: "Adds every document the product requires that is not already on this file.", done: "Checklist updated",
  run: async (r, _v, x) => {
    const [req, have] = await Promise.all([
      x.sb.from("document_requirements").select("id,document_type_id,is_mandatory,min_count,applies_to").eq("is_active", true).or(`product_id.is.null,product_id.eq.${r.product_id}`),
      x.sb.from("application_document_checklist").select("document_type_id").eq("application_id", r.id),
    ]);
    if (req.error) throw toAppError(req.error);
    if (have.error) throw toAppError(have.error);
    const added = new Set((have.data ?? []).map((d: any) => d.document_type_id));
    const fresh: any[] = [];
    for (const d of (req.data ?? []) as any[]) {
      if (added.has(d.document_type_id)) continue;
      added.add(d.document_type_id);
      fresh.push({ application_id: r.id, document_type_id: d.document_type_id, requirement_id: d.id, applies_to: d.applies_to, is_mandatory: d.is_mandatory, required_count: d.min_count ?? 1 });
    }
    if (!fresh.length) throw toAppError(new Error("Nothing to add — the checklist is already complete, or the product has no document rules yet."));
    const { error } = await x.sb.from("application_document_checklist").insert(fresh);
    if (error) throw toAppError(error);
  },
};

export const SALES_SCREENS: Screen[] = [
  // ── Lead management ────────────────────────────────────────────────────────
  { id: "referrals", path: "/referrals", label: "Referral Management", section: "Lead Management", order: 40, icon: "HeartHandshake", perms: LEADS_V,
    subtitle: "Partner, customer and employee referrals with source attribution.", view: referralLeads(false) },
  { id: "followups", path: "/followups", label: "Follow-ups & CRM", section: "Lead Management", order: 50, icon: "PhoneCall", perms: LEADS_V,
    subtitle: "Calls, meetings, reminders and notes.", view: followups(false) },

  // ── Login management ───────────────────────────────────────────────────────
  { id: "login-overview", path: "/login/overview", label: "Login Overview", section: "Login Management", order: 10, icon: "LayoutDashboard", perms: APPS,
    subtitle: "Applications waiting for login, completed logins and overdue cases.",
    view: { kind: "overview",
      stats: [
        { label: "Waiting for login", table: "applications", where: (q) => q.eq("stage", "login_ready").is("deleted_at", null), tone: "warning", to: "/bank/eligible" },
        { label: "With lenders", table: "bank_logins", where: (q) => q.in("status", ["logged_in", "initial_scrutiny", "under_credit", "legal_review", "technical_review", "approval_committee"]), to: "/bank-process" },
        { label: "Open queries", table: "application_queries", where: (q) => q.in("status", ["open", "assigned", "escalated"]), tone: "danger", to: "/login/queries" },
        { label: "Sanctioned", table: "bank_logins", where: (q) => q.eq("status", "sanctioned"), tone: "success" },
      ],
      panels: [
        { title: "Latest logins", table: "bank_logins", select: "id,login_reference,status,logged_in_at,lenders(name),applications(application_number)", order: ["logged_in_at", false], to: "/login/register",
          columns: [c("app", "Application", "text", (r) => one(r.applications)?.application_number), c("lender", "Lender", "text", (r) => one(r.lenders)?.name), c("status", "Status", "badge"), c("logged_in_at", "On", "date")] },
        { title: "Ready to log in", table: "applications", select: "id,application_number,requested_amount,customers(first_name,last_name)", where: (q) => q.eq("stage", "login_ready").is("deleted_at", null), to: "/bank/eligible",
          columns: [c("application_number", "Application"), c("customer", "Customer", "text", (r) => person(r.customers)), c("requested_amount", "Amount", "money")] },
      ] } },
  { id: "login-products", path: "/login/products", label: "Product-wise Login", section: "Login Management", order: 20, icon: "ShoppingBag", perms: APPS,
    subtitle: "Logins, sanctions and amounts by product.", view: loginReport([G.product, G.lender, G.status]) },
  { id: "login-files", path: "/login/files", label: "Login File Management", section: "Login Management", order: 30, icon: "FileCheck", perms: APPS, writePerms: ["applications.edit"],
    subtitle: "Every document on every file: what is received, approved, missing or waived.",
    view: { kind: "register", table: "application_document_checklist", select: "*,applications(application_number),document_types(name)",
      columns: [c("app", "Application", "text", (r) => one(r.applications)?.application_number), c("doc", "Document", "text", (r) => one(r.document_types)?.name), c("is_mandatory", "Mandatory", "bool"), c("required_count", "Needed", "number"), c("received_count", "Received", "number"), c("status", "Status", "badge"), c("waived", "Waived", "bool")],
      stats: [{ label: "Documents", value: (r) => r.length }, { label: "Missing", tone: "danger", value: (r) => r.filter((x) => x.is_mandatory && !x.waived && x.received_count < x.required_count).length }, { label: "Under review", tone: "warning", value: (r) => count(r, "status", "uploaded", "under_review") }, { label: "Approved", tone: "success", value: (r) => count(r, "status", "approved") }],
      tabs: [{ id: "missing", label: "Missing", filter: (r) => !r.waived && r.received_count < r.required_count }, { id: "review", label: "To review", filter: (r) => ["uploaded", "under_review"].includes(r.status) }, { id: "all", label: "All" }],
      addLabel: "Add document to a file",
      fields: [lk("application_id", "Application", L.application, { required: true, createOnly: true }), lk("document_type_id", "Document", L.docType, { required: true, createOnly: true }), f("is_mandatory", "Mandatory", "bool", { default: true }), f("required_count", "Copies needed", "number", { default: 1, required: true }), f("received_count", "Copies received", "number", { default: 0, required: true }), sel("status", "Status", ["requested", "uploaded", "under_review", "approved", "rejected", "correction_required", "expired"], { required: true, default: "requested" }), f("waived", "Waived", "bool"), f("waiver_reason", "Reason for waiving", "textarea")],
      validate: (v) => (v.waived && !String(v.waiver_reason ?? "").trim() ? { waiver_reason: "Say why it is waived" } : {}),
      remove: "hard" } },
  { id: "login-rm-desk", path: "/login/rm-desk", label: "RM Login Desk", section: "Login Management", order: 40, icon: "UserSquare2", perms: APPS,
    subtitle: "Applications prepared and managed by each RM.",
    view: { kind: "register", table: "applications", select: APP_SELECT, where: (q) => q.is("deleted_at", null), columns: appColumns,
      stats: [{ label: "Files", value: (r) => r.length }, { label: "Before login", tone: "warning", value: (r) => r.filter((x) => PRE_LOGIN.includes(x.stage)).length }, { label: "Without an RM", tone: "danger", value: (r) => r.filter((x) => !x.assigned_to_id).length }, { label: "Value", value: (r) => "₹" + (sum(r, "requested_amount") / 1e5).toFixed(1) + " L" }],
      tabs: [{ id: "all", label: "All files" }, { id: "mine", label: "My files", filter: (r, x) => r.assigned_to_id === x.employeeId }, { id: "pre", label: "Before login", filter: (r) => PRE_LOGIN.includes(r.stage) }] } },
  { id: "login-new", path: "/login/new-application", label: "New Application", section: "Login Management", order: 50, icon: "FilePlus", perms: ["applications.create"],
    subtitle: "Open a loan application directly with the step-by-step form, or turn a qualified lead into an application.",
    view: { kind: "register", table: "leads", addLabel: "New application", createLink: "/applications/new", createPerms: ["applications.create"], select: "id,lead_number,first_name,last_name,phone,status,requested_amount,product_id,org_unit_id,created_at,products(name),applications(id)",
      where: (q) => q.is("deleted_at", null).not("status", "in", "(closed,lost,rejected,disbursed)"),
      columns: [c("lead_number", "Lead"), c("name", "Customer", "text", (r) => person(r)), c("phone", "Mobile"), c("product", "Product", "text", (r) => one(r.products)?.name), c("requested_amount", "Amount", "money"), c("status", "Lead status", "badge"), c("done", "Application", "text", (r) => ((r.applications ?? []).length ? "Created" : "Not yet"))],
      tabs: [{ id: "open", label: "Without an application", filter: (r) => !(r.applications ?? []).length }, { id: "all", label: "All open leads" }],
      actions: [{ label: "Create application", show: (r) => !(r.applications ?? []).length, done: "Application created",
        fields: [lk("product", "Product", L.product, { required: true }), lk("branch", "Branch", L.branch, { required: true }), lk("lender", "Preferred lender", L.lender)],
        run: async (r, v, x) => {
          // A lead nobody owns has no branch, which an application must have.
          if (!r.org_unit_id) {
            const { error } = await x.sb.from("leads").update({ org_unit_id: v.branch }).eq("id", r.id);
            if (error) throw toAppError(error);
          }
          await convertLead({ leadId: r.id, productId: v.product, lenderId: v.lender || undefined });
        } }],
      emptyText: "Leads appear here until an application is created for them. Add leads from the Leads screen." } },
  { id: "login-preparation", path: "/login/preparation", label: "Application Preparation", section: "Login Management", order: 60, icon: "ClipboardList", perms: APPS, writePerms: ["applications.edit"],
    subtitle: "Complete the form, build the document checklist and check readiness before login.",
    view: { kind: "register", table: "applications", select: APP_SELECT, where: (q) => q.is("deleted_at", null).in("stage", PRE_LOGIN), columns: appColumns,
      stats: [{ label: "In preparation", value: (r) => r.length }, { label: "No checklist yet", tone: "danger", value: (r) => r.filter((x) => !(x.application_document_checklist ?? []).length).length }, { label: "Ready for bank", tone: "success", value: (r) => count(r, "stage", "login_ready") }],
      fields: [f("requested_amount", "Loan amount (₹)", "money", { required: true }), f("requested_tenure_months", "Tenure (months)", "number"), f("property_value", "Property value (₹)", "money"), f("loan_purpose", "Purpose of loan", "textarea")],
      actions: [makeChecklist] } },
  { id: "login-queries", path: "/login/queries", label: "Login Queries & Rework", section: "Login Management", order: 70, icon: "LifeBuoy", perms: ["applications.view", "queries.view"], writePerms: ["applications.edit", "queries.create", "queries.edit"], legacyWritePerms: ["applications.edit"],
    subtitle: "Missing information, corrections and additional document requests.",
    view: { kind: "register", table: "application_queries", select: "*,applications(application_number)", order: ["raised_at", false],
      columns: [c("query_number", "Query"), c("app", "Application", "text", (r) => one(r.applications)?.application_number), c("source", "From", "badge"), c("subject", "Subject"), c("priority", "Priority", "badge"), c("due_at", "Due", "datetime"), c("status", "Status", "badge")],
      stats: [{ label: "Open", tone: "warning", value: (r) => count(r, "status", "open", "assigned", "escalated") }, { label: "Overdue", tone: "danger", value: (r) => r.filter((x) => x.due_at && new Date(x.due_at) < new Date() && !["resolved", "closed"].includes(x.status)).length }, { label: "Responded", value: (r) => count(r, "status", "responded") }, { label: "Closed", tone: "success", value: (r) => count(r, "status", "resolved", "closed") }],
      tabs: [{ id: "open", label: "Open", filter: (r) => !["resolved", "closed"].includes(r.status) }, { id: "all", label: "All" }],
      addLabel: "Raise query", editable: false, createPerms: ["queries.create"],
      fields: [lk("application_id", "Application", L.application, { required: true }), sel("source", "Raised by", ["lender", "customer", "credit", "operations", "legal", "technical", "finance"], { required: true, default: "lender" }), sel("priority", "Priority", PRIORITIES, { required: true, default: "medium" }), lk("employee", "Assign to", L.employee, { perms: ["queries.assign"] }), f("subject", "Subject", "text", { required: true, full: true }), f("description", "Details", "textarea")],
      create: async (v, x) => { await x.call("raise_query", { p_application_id: v.application_id, p_source: v.source, p_subject: v.subject, p_description: v.description, p_assign_to_department_id: null, p_assign_to_employee_id: v.employee, p_priority: v.priority, p_reason_code: null, p_due_hours: 48 }); },
      actions: queryActions } },
  { id: "login-register", path: "/login/register", label: "Login Register & Reports", section: "Login Management", order: 80, icon: "BookOpen", perms: APPS,
    subtitle: "Product, RM, banker, branch and lender-wise login reports.",
    view: { kind: "tabs", tabs: [
      { id: "register", label: "Register", view: { kind: "register", table: "bank_logins", select: `*,lenders(name),applications(application_number,requested_amount,customers(first_name,last_name))`, where: (q) => q.is("deleted_at", null), order: ["logged_in_at", false],
        columns: [c("logged_in_at", "Logged in", "date"), c("app", "Application", "text", (r) => one(r.applications)?.application_number), c("customer", "Customer", "text", (r) => person(one(r.applications)?.customers)), c("lender", "Lender", "text", (r) => one(r.lenders)?.name), c("login_reference", "Reference"), c("submitted_amount", "Amount", "money"), c("status", "Status", "badge")] } },
      { id: "reports", label: "Reports", view: loginReport([G.lender, G.rm, G.branch, G.product]) },
    ] } },

  // ── Customer management ────────────────────────────────────────────────────
  { id: "customer-overview", path: "/customers/overview", label: "Customer Overview", section: "Customer Management", order: 10, icon: "LayoutDashboard", perms: CUST,
    subtitle: "Customer figures, activity and pending actions.",
    view: { kind: "overview",
      stats: [
        { label: "Customers", table: "customers", where: (q) => q.is("deleted_at", null), to: "/customers/all" },
        { label: "KYC pending", table: "customers", where: (q) => q.is("deleted_at", null).neq("kyc_status", "approved"), tone: "warning", to: "/kyc" },
        { label: "Follow-ups open", table: "followups", where: (q) => q.not("customer_id", "is", null).in("status", ["scheduled", "rescheduled"]), tone: "info", to: "/customers/followups" },
        { label: "Open tickets", table: "tickets", where: (q) => q.not("customer_id", "is", null).not("status", "in", "(resolved,closed)"), tone: "danger", to: "/customers/service" },
      ],
      panels: [
        { title: "Newest customers", table: "customers", select: "id,customer_code,first_name,last_name,phone,created_at", where: (q) => q.is("deleted_at", null), to: "/customers/all", columns: [c("customer_code", "Code"), c("name", "Customer", "text", (r) => person(r)), c("phone", "Mobile"), c("created_at", "Added", "date")] },
        { title: "Recent contact", table: "activities", select: "id,activity_type,subject,occurred_at,customers(first_name,last_name)", where: (q) => q.not("customer_id", "is", null), order: ["occurred_at", false], to: "/customers/communication", columns: [c("who", "Customer", "text", (r) => person(r.customers)), c("activity_type", "Type", "badge"), c("subject", "Subject"), c("occurred_at", "When", "date")] },
      ] } },
  { id: "customer-register", path: "/customers/register", label: "Customer Registration", section: "Customer Management", order: 20, icon: "UserPlus", perms: ["customers.create"],
    subtitle: "Register a new customer with consent and basic KYC.",
    view: customerRegister({ addLabel: "Register customer", fields: customerFields, validate: customerValidate, prepare: customerPrepare }) },
  { id: "customer-history", path: "/customers/history", label: "Lead & Referral History", section: "Customer Management", order: 30, icon: "History", perms: LEADS_V,
    subtitle: "Where each customer came from: source, partner, employee and conversion.",
    view: { kind: "register", table: "leads", select: `id,lead_number,first_name,last_name,phone,status,created_at,lead_sources(name),partners(full_name,business_name),employees!leads_assigned_to_id_fkey(${EMBED_EMP}),applications(application_number,stage)`, where: (q) => q.is("deleted_at", null),
      columns: [c("created_at", "Date", "date"), c("name", "Person", "text", (r) => person(r)), c("phone", "Mobile"), c("source", "Source", "text", (r) => one(r.lead_sources)?.name), c("partner", "Partner", "text", (r) => partnerName(r.partners)), c("employee", "Employee", "text", (r) => empName(r.employees)), c("status", "Lead", "badge"), c("application", "Converted to", "text", (r) => one(r.applications)?.application_number)],
      stats: [{ label: "Leads", value: (r) => r.length }, { label: "Converted", tone: "success", value: (r) => r.filter((x) => (x.applications ?? []).length).length }, { label: "Via partners", value: (r) => r.filter((x) => x.partners).length }, { label: "Lost / rejected", tone: "danger", value: (r) => count(r, "status", "lost", "rejected") }] } },
  { id: "customer-communication", path: "/customers/communication", label: "Customer Communication", section: "Customer Management", order: 40, icon: "PhoneCall", perms: CUST,
    subtitle: "Calls, messages, follow-ups and service history.", view: activityLog({ who: "customer", add: "Log communication", empty: "Log calls, messages and visits so anyone can see the history." }) },
  { id: "customer-assignment", path: "/customers/assignment", label: "Customer Assignment", section: "Customer Management", order: 60, icon: "Shuffle", perms: CUST, writePerms: ["customers.edit"],
    subtitle: "The responsible employee, branch and referral source for each customer.",
    view: customerRegister({ fields: [lk("relationship_manager_id", "Relationship manager", L.employee), lk("org_unit_id", "Branch", L.branch), lk("source_partner_id", "Referred by partner", L.partner)],
      tabs: [{ id: "all", label: "All" }, { id: "none", label: "Unassigned", filter: (r) => !r.relationship_manager_id }] }) },

  // ── Customer portfolio ─────────────────────────────────────────────────────
  { id: "portfolio-overview", path: "/portfolio/overview", label: "Portfolio Overview", section: "Customer Portfolio", order: 10, icon: "LayoutDashboard", perms: CUST,
    subtitle: "Relationships, service requests, renewal alerts and referrals.",
    view: { kind: "overview",
      stats: [
        { label: "Customers", table: "customers", where: (q) => q.is("deleted_at", null), to: "/customers/all" },
        { label: "Open opportunities", table: "cross_sell_opportunities", where: (q) => q.in("status", ["identified", "contacted", "interested"]), tone: "success", to: "/portfolio/cross-sell" },
        { label: "Open service requests", table: "tickets", where: (q) => q.not("customer_id", "is", null).not("status", "in", "(resolved,closed)"), tone: "warning", to: "/customers/service" },
        { label: "Customer referrals", table: "leads", where: (q) => q.not("referred_by_customer_id", "is", null), to: "/portfolio/referrals" },
      ],
      panels: [
        { title: "Due soon", table: "cross_sell_opportunities", select: "id,status,expires_on,customers(first_name,last_name),products(name)", where: (q) => q.not("expires_on", "is", null).in("status", ["identified", "contacted", "interested"]), order: ["expires_on", true], to: "/portfolio/cross-sell", columns: [c("who", "Customer", "text", (r) => person(r.customers)), c("product", "Offer", "text", (r) => one(r.products)?.name), c("expires_on", "By", "date")] },
        { title: "Latest feedback", table: "customer_feedback", select: "id,rating,comment,created_at,customers(first_name,last_name)", to: "/portfolio/feedback", columns: [c("who", "Customer", "text", (r) => person(r.customers)), c("rating", "Rating", "number"), c("comment", "Comment")] },
      ] } },
  { id: "customers-all", path: "/customers/all", label: "All Customers", section: "Customer Portfolio", order: 20, icon: "Users", perms: CUST, writePerms: ["customers.edit"],
    subtitle: "Central customer directory with contact details and relationship owner.",
    view: customerRegister({ fields: customerFields, validate: customerValidate, prepare: customerPrepare, remove: "soft", removePerms: ["customers.delete"], removeNeedsWiring: true }) },
  { id: "customer-service", path: "/customers/service", label: "Customer Service & Complaints", section: "Customer Portfolio", order: 30, icon: "LifeBuoy", perms: ["tickets.view"],
    subtitle: "Queries, service requests, complaints and their resolution.", view: ticketRegister("customer") },
  { id: "portfolio-cross-sell", path: "/portfolio/cross-sell", label: "Cross-Selling & Services", section: "Customer Portfolio", order: 40, icon: "TrendingUp", perms: LEADS_V,
    subtitle: "Insurance, additional loans, top-ups and other eligible products.", view: crossSell("Add opportunity", "Record what else a customer could benefit from.") },
  { id: "portfolio-referrals", path: "/portfolio/referrals", label: "Customer Referral Program", section: "Customer Portfolio", order: 50, icon: "HeartHandshake", perms: LEADS_V, writePerms: ["leads.create"],
    subtitle: "Referral leads from existing customers and their outcomes.", view: referralLeads(true) },
  { id: "portfolio-topup", path: "/portfolio/top-up", label: "Top-Up & Repeat Loans", section: "Customer Portfolio", order: 60, icon: "Layers", perms: LEADS_V,
    subtitle: "Top-up, balance transfer and repeat borrowing requests.", view: crossSell("Add top-up request", "Record customers asking for a top-up, balance transfer or repeat loan.") },
  { id: "portfolio-insurance", path: "/portfolio/insurance", label: "Insurance & Renewals", section: "Customer Portfolio", order: 70, icon: "Shield", perms: LEADS_V,
    subtitle: "Insurance referrals and renewal dates.", view: crossSell("Add insurance / renewal", "Pick the insurance product and set the renewal date.") },
  { id: "portfolio-feedback", path: "/portfolio/feedback", label: "Customer Feedback", section: "Customer Portfolio", order: 80, icon: "BadgeCheck", perms: CUST,
    subtitle: "Ratings, complaints and testimonials with permission.",
    view: { kind: "register", table: "customer_feedback", select: "*,customers(first_name,last_name),applications(application_number)",
      columns: [c("who", "Customer", "text", (r) => person(r.customers)), c("rating", "Rating (1–5)", "number"), c("comment", "Comment"), c("channel", "Collected by", "badge"), c("allow_testimonial", "May publish", "bool"), c("created_at", "Date", "date")],
      stats: [{ label: "Responses", value: (r) => r.length }, { label: "Average rating", tone: "success", value: (r) => (r.length ? (sum(r, "rating") / r.length).toFixed(1) : "—") }, { label: "Low (1–2)", tone: "danger", value: (r) => r.filter((x) => x.rating <= 2).length }, { label: "Testimonials", value: (r) => r.filter((x) => x.allow_testimonial).length }],
      addLabel: "Record feedback",
      fields: [lk("customer_id", "Customer", L.customer, { required: true }), lk("application_id", "Application", L.application), sel("rating", "Rating", [["5", "5 — Excellent"], ["4", "4 — Good"], ["3", "3 — Average"], ["2", "2 — Poor"], ["1", "1 — Very poor"]], { required: true }), sel("channel", "Collected by", ["call", "whatsapp", "email", "visit", "form"], { default: "call" }), f("allow_testimonial", "Customer allows this to be published", "bool"), f("comment", "Comment", "textarea")],
      prepare: (v, x, existing) => ({ ...v, rating: Number(v.rating), ...(existing ? {} : { company_id: x.companyId }) }), remove: "hard" } },
  { id: "portfolio-followups", path: "/customers/followups", label: "Follow-ups & Reminders", section: "Customer Portfolio", order: 90, icon: "Bell", perms: CUST,
    subtitle: "Relationship calls, service follow-ups and renewal reminders.", view: followups(true) },
  { id: "portfolio-history", path: "/portfolio/history", label: "Relationship History", section: "Customer Portfolio", order: 100, icon: "History", perms: CUST,
    subtitle: "One customer's loans, leads, contacts, requests and feedback on a single timeline.", view: { kind: "custom", component: RelationshipHistory } },
  { id: "portfolio-reports", path: "/portfolio/reports", label: "Portfolio Reports", section: "Customer Portfolio", order: 110, icon: "BarChart3", perms: CUST,
    subtitle: "Repeat business, referrals and retention.",
    view: { kind: "report", table: "customers", select: `id,category,kyc_status,created_at,org_units(name),employees(${EMBED_EMP}),applications(id,stage,disbursed_amount),partners(full_name,business_name)`, where: (q) => q.is("deleted_at", null),
      groups: [{ id: "branch", label: "Branch", key: (r) => one(r.org_units)?.name }, { id: "rm", label: "Relationship manager", key: (r) => empName(r.employees) }, { id: "category", label: "Category", key: (r) => r.category }, { id: "partner", label: "Partner", key: (r) => partnerName(r.partners) ?? "Direct" }],
      metrics: [{ label: "Customers", calc: (r) => r.length }, { label: "With a loan", calc: (r) => r.filter((x) => (x.applications ?? []).length).length }, { label: "Repeat customers", calc: (r) => r.filter((x) => (x.applications ?? []).length > 1).length }, { label: "Disbursed", money: true, calc: (r) => r.reduce((a, x) => a + (x.applications ?? []).reduce((b: number, y: any) => b + Number(y.disbursed_amount ?? 0), 0), 0) }] } },
];

// ── tickets (customer service, partner support, grievances) ──────────────────
export function ticketRegister(who: "customer" | "partner" | "staff"): Register {
  return {
    kind: "register", table: "tickets",
    select: `*,customers(first_name,last_name),partners(full_name,business_name),employees(${EMBED_EMP})`,
    where: (q) => who === "customer" ? q.not("customer_id", "is", null) : who === "partner" ? q.not("partner_id", "is", null) : q.is("customer_id", null).is("partner_id", null),
    columns: [
      c("ticket_number", "Ticket"),
      ...(who === "customer" ? [c("who", "Customer", "text", (r) => person(r.customers))] : who === "partner" ? [c("who", "Partner", "text", (r) => partnerName(r.partners))] : []),
      c("ticket_type", "Type", "badge"), c("subject", "Subject"), c("priority", "Priority", "badge"), c("owner", "Assigned to", "text", (r) => empName(r.employees)), c("status", "Status", "badge"), c("created_at", "Raised", "date"),
    ],
    stats: [
      { label: "Open", tone: "warning", value: (r) => r.filter((x) => !["resolved", "closed"].includes(x.status)).length },
      { label: "Complaints", tone: "danger", value: (r) => count(r, "ticket_type", "complaint") },
      { label: "Resolved", tone: "success", value: (r) => count(r, "status", "resolved", "closed") },
      { label: "Raised this month", value: (r) => r.filter((x) => thisMonth(x.created_at)).length },
    ],
    tabs: [{ id: "open", label: "Open", filter: (r) => !["resolved", "closed"].includes(r.status) }, { id: "all", label: "All" }],
    addLabel: who === "staff" ? "Raise request" : "Raise ticket",
    createPerms: ["tickets.create"],
    fields: [
      ...(who === "customer" ? [lk("customer_id", "Customer", L.customer, { required: true })] : who === "partner" ? [lk("partner_id", "Partner", L.partner, { required: true })] : []),
      sel("ticket_type", "Type", TICKET_TYPES, { required: true, default: "support_query" }), sel("priority", "Priority", PRIORITIES, { required: true, default: "medium" }),
      lk("assigned_to_id", "Assign to", L.employee, { perms: ["tickets.assign"] }), f("subject", "Subject", "text", { required: true, full: true }), f("description", "Details", "textarea"),
    ],
    prepare: async (v, x, existing) => ({ ...v, ...(existing ? {} : { company_id: x.companyId, ticket_number: await x.nextNumber("ticket"), raised_by_user_id: x.userId }) }),
    actions: [{ label: "Resolve", show: (r) => !["resolved", "closed"].includes(r.status), fields: [f("resolution_notes", "How it was resolved", "textarea", { required: true })], done: "Ticket resolved",
      run: async (r, v, x) => { const { error } = await x.sb.from("tickets").update({ status: "resolved", resolved_at: new Date().toISOString(), resolution_notes: v.resolution_notes }).eq("id", r.id); if (error) throw toAppError(error); } }],
    emptyText: "Raise a ticket to track a request until it is resolved.",
  };
}
