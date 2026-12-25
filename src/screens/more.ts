/**
 * The rest of the client's PDFs: Operations Management, the remaining sidebar
 * items, and the process steps (hand-over, PD/FI/RCU, fees, referral review,
 * staff reports, vendor bills, partner changes, master data and security).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { toAppError } from "@/lib/errors.ts";
import { EMBED_EMP, L, c, count, empName, f, lk, one, partnerName, person, sel, sum, thisMonth } from "./common.ts";
import type { Ctx, Register, Row, RowAction, Screen } from "./types.ts";
import LegalDesk from "./custom/LegalDesk.tsx";
import ValuationDesk from "./custom/ValuationDesk.tsx";
import PerformanceDashboard from "./custom/PerformanceDashboard.tsx";
import FinancialReports from "./custom/FinancialReports.tsx";
import GstCentre from "./custom/GstCentre.tsx";
import TallyExport from "./custom/TallyExport.tsx";
import SystemConfig from "./custom/SystemConfig.tsx";

const OPS = ["operations.view", "applications.view"];
const LEADS = ["leads.view"], APPS = ["applications.view"], BANK = ["banking.view", "masters.view"], FIN = ["financials.view"];
const PART = ["partners.view"], HR = ["hr.view"], ADMIN = ["settings.configure"], TEAM = ["employees.view", "users.view"];
const CLOSED_LEAD = "(closed,lost,rejected,disbursed)";
const DONE_FILE = "(closed,rejected,cancelled)";

const today = () => new Date().toISOString().slice(0, 10);
const must = async (q: PromiseLike<{ data: unknown; error: any }>) => {
  const { data, error } = await q;
  if (error) throw toAppError(error);
  return data as Row[] | null;
};
const patch = (table: string, id: string, values: Row, x: Ctx) =>
  must(x.sb.from(table).update(values).eq("id", id).select("id")).then((d) => {
    if (!d?.length) throw toAppError(new Error("Nothing was changed — you may not have permission."));
  });
const mark = (table: string, label: string, values: (r: Row, x: Ctx) => Row, show: (r: Row) => boolean, extra: Partial<RowAction> = {}): RowAction => ({
  label, show, run: (r, _v, x) => patch(table, r.id, values(r, x), x), ...extra,
});

const AEMP = (alias: string, fk: string) => `${alias}:employees!${fk}(${EMBED_EMP})`;
const who = (key: string) => (r: Row) => empName(r[key]);

const LEAD_SELECT = `id,lead_number,first_name,last_name,phone,status,priority,requested_amount,is_duplicate,created_at,next_followup_at,assigned_to_id,org_unit_id,referral_decision,referral_note,${AEMP("owner", "leads_assigned_to_id_fkey")},org_units!leads_org_unit_id_fkey(name),lead_sources(name),products(name),partners(full_name,business_name)`;
const leadColumns = [
  c("lead_number", "Lead"), c("name", "Customer", "text", (r) => person(r)), c("phone", "Mobile"),
  c("source", "Source", "text", (r) => one(r.lead_sources)?.name), c("product", "Product", "text", (r) => one(r.products)?.name),
  c("requested_amount", "Amount", "money"), c("owner", "Owner", "text", who("owner")), c("status", "Status", "badge"), c("created_at", "Received", "date"),
];
const assignLead: RowAction = {
  label: "Assign", done: "Lead assigned",
  fields: [lk("assignee", "Give it to", L.employee, { required: true }), f("reason", "Note", "text", { required: true, default: "Allocated" })],
  run: async (r, v, x) => { await x.call("reassign_lead", { p_lead_id: r.id, p_assignee_id: v.assignee, p_reason: v.reason }); },
};

const APP_SELECT = `id,application_number,stage,requested_amount,disbursed_amount,created_at,updated_at,customers(first_name,last_name),products(name),lenders(name),org_units!applications_org_unit_id_fkey(name),${AEMP("owner", "applications_assigned_to_id_fkey")},partners!applications_partner_id_fkey(full_name,business_name)`;
const appColumns = [
  c("application_number", "File"), c("customer", "Customer", "text", (r) => person(r.customers)), c("product", "Product", "text", (r) => one(r.products)?.name),
  c("lender", "Bank", "text", (r) => one(r.lenders)?.name), c("requested_amount", "Amount", "money"), c("branch", "Branch", "text", (r) => one(r.org_units)?.name),
  c("owner", "Owner", "text", who("owner")), c("stage", "Stage", "badge"), c("updated_at", "Last change", "date"),
];
const ageDays = (iso: string) => Math.floor((Date.now() - Date.parse(iso)) / 864e5);
const WITH_BANK = ["logged_in", "query_raised", "query_resolved", "under_lender_credit"];
const BEFORE_BANK = ["draft", "customer_registered", "documents_pending", "documents_received", "credit_review", "credit_approved", "operations_review", "legal_review", "technical_review", "login_ready"];
const AFTER_SANCTION = ["sanctioned", "sanction_accepted", "documentation_pending", "documentation_complete", "disbursement_initiated", "partially_disbursed"];
const fileTabs = [
  { id: "all", label: "All open" },
  { id: "pre", label: "Before bank", filter: (r: Row) => BEFORE_BANK.includes(r.stage) },
  { id: "bank", label: "With bank", filter: (r: Row) => WITH_BANK.includes(r.stage) },
  { id: "post", label: "Sanctioned", filter: (r: Row) => AFTER_SANCTION.includes(r.stage) },
  { id: "stale", label: "No movement 7+ days", filter: (r: Row) => ageDays(r.updated_at) >= 7 },
];

const taskRegister: Register = {
  kind: "register", table: "tasks", where: (q) => q.is("deleted_at", null), order: ["due_at", true],
  columns: [c("task_number", "Task"), c("title", "What"), c("priority", "Priority", "badge"), c("due_at", "Due", "datetime"), c("status", "Status", "badge")],
  tabs: [
    { id: "open", label: "Open", filter: (r) => !["completed", "cancelled"].includes(r.status) },
    { id: "overdue", label: "Overdue", filter: (r) => !["completed", "cancelled"].includes(r.status) && !!r.due_at && Date.parse(r.due_at) < Date.now() },
    { id: "done", label: "Done", filter: (r) => r.status === "completed" },
    { id: "all", label: "All" },
  ],
  note: "Create and complete tasks from My Tasks; this is the team-wide view.",
};
const queryRegister = (overdueOnly: boolean): Register => ({
  kind: "register", table: "application_queries", order: ["due_at", true],
  select: `*,applications(application_number),${AEMP("owner", "application_queries_assigned_to_id_fkey")}`,
  where: (q) => q.in("status", ["open", "assigned", "escalated"]),
  columns: [c("query_number", "Query"), c("file", "File", "text", (r) => one(r.applications)?.application_number), c("subject", "Subject"), c("owner", "With", "text", who("owner")), c("due_at", "Due", "datetime"), c("status", "Status", "badge")],
  tabs: overdueOnly ? [{ id: "late", label: "Overdue", filter: (r) => !!r.due_at && Date.parse(r.due_at) < Date.now() }, { id: "all", label: "All open" }] : undefined,
  note: "Answer queries under Login Management → Login Queries & Rework.",
});

const commissionRules = (kind: "partner_payable" | "lender_receivable"): Register => ({
  kind: "register", table: "commission_rules",
  select: "*,lenders(name),products(name),product_categories(name),partners(full_name,business_name)",
  where: (q) => q.eq("rule_kind", kind),
  columns: [
    c("name", "Term"), c("product", "Product", "text", (r) => one(r.products)?.name ?? one(r.product_categories)?.name ?? "All products"),
    c("lender", "Bank", "text", (r) => one(r.lenders)?.name ?? "All banks"),
    ...(kind === "partner_payable" ? [c("partner", "Partner", "text", (r) => partnerName(r.partners) ?? "All partners")] : []),
    c("rate_percent", "Rate", "percent"), c("fixed_amount", "Fixed", "money"), c("effective_from", "From", "date"), c("effective_to", "Until", "date"), c("approval_status", "Approval", "badge"),
  ],
  stats: [{ label: "Terms", value: (r) => r.length }, { label: "Approved", tone: "success", value: (r) => count(r, "approval_status", "approved") }, { label: "Awaiting approval", tone: "warning", value: (r) => count(r, "approval_status", "pending") }],
  addLabel: "Add term", editable: false,
  fields: [
    lk("product_id", "Product", L.product, { hint: "Empty = every product" }),
    lk("lender_id", "Bank", L.lender, { hint: "Empty = every bank" }),
    ...(kind === "partner_payable" ? [lk("partner_id", "Only this partner", L.partner)] : []),
    f("rate_percent", "Rate (% of loan)", "number", { required: true }),
    f("effective_from", "Applies from", "date", { required: true, default: () => today() }),
    f("effective_to", "Applies until", "date"),
  ],
  validate: (v) => ({ rate_percent: Number(v.rate_percent) > 100 ? "A rate can't exceed 100%" : undefined, effective_to: v.effective_to && v.effective_to < v.effective_from ? "Ends before it starts" : undefined }),
  prepare: (v, x) => ({ ...v, company_id: x.companyId, rule_kind: kind, calc_type: "percentage", code: `${kind === "partner_payable" ? "PTR" : "LND"}-${Date.now().toString(36).toUpperCase()}`, name: kind === "partner_payable" ? "Partner commission" : "Bank payout", created_by: x.userId }),
  actions: [
    mark("commission_rules", "Approve", (_r, x) => ({ approval_status: "approved", approved_by: x.userId, approved_at: new Date().toISOString() }), (r) => r.approval_status !== "approved", { confirm: "Approve this commission term? It will be used from its start date.", done: "Approved" }),
    mark("commission_rules", "End", () => ({ is_active: false, effective_to: today() }), (r) => r.is_active, { confirm: "Stop using this term?", done: "Ended" }),
  ],
  note: "Each change is a new term with its own start date, so past loans keep the rate that applied to them.",
});

const master = (table: string, name: string, extra: { columns?: Register["columns"]; fields?: Register["fields"]; select?: string; prepare?: Register["prepare"] } = {}): Register => ({
  kind: "register", table, order: ["name", true], select: extra.select,
  columns: [c("code", "Code"), c("name", "Name"), ...(extra.columns ?? []), c("is_active", "Active", "bool")],
  fields: [f("code", "Code", "text", { required: true }), f("name", "Name", "text", { required: true }), ...(extra.fields ?? []), f("is_active", "Active", "bool", { default: true })],
  addLabel: `Add ${name}`, prepare: extra.prepare,
  // A list entry that nothing uses can be deleted; one that is already in use is refused with a hint to switch it off instead.
  remove: "hard", removeInUseHint: "To hide it instead, open Edit and switch Active off.",
});

export const MORE_SCREENS: Screen[] = [
  // ── Lead management ────────────────────────────────────────────────────────
  { id: "lead-inbox", path: "/leads/inbox", label: "Lead Inbox", section: "Lead Management", order: 5, icon: "ClipboardList", perms: LEADS, writePerms: ["leads.assign", "leads.edit"],
    subtitle: "New and unassigned leads waiting for an owner.",
    view: { kind: "register", table: "leads", select: LEAD_SELECT, where: (q) => q.is("deleted_at", null).not("status", "in", CLOSED_LEAD).or("assigned_to_id.is.null,status.eq.new"),
      columns: leadColumns, actions: [assignLead],
      stats: [{ label: "Waiting", value: (r) => r.length }, { label: "No owner", tone: "danger", value: (r) => r.filter((x) => !x.assigned_to_id).length }, { label: "Received today", tone: "info", value: (r) => r.filter((x) => x.created_at.slice(0, 10) === today()).length }],
      tabs: [{ id: "all", label: "All" }, { id: "free", label: "Unassigned", filter: (r) => !r.assigned_to_id }, { id: "dup", label: "Possible duplicates", filter: (r) => r.is_duplicate }],
      emptyText: "Every lead has an owner." } },
  { id: "referral-review", path: "/referrals/review", label: "Partner Referral Review", section: "Lead Management", order: 45, icon: "ClipboardCheck", perms: LEADS, writePerms: ["leads.edit", "leads.assign"],
    subtitle: "Accept, return for correction or mark duplicate each lead a partner sends.",
    view: { kind: "register", table: "leads", select: LEAD_SELECT, where: (q) => q.is("deleted_at", null).not("partner_id", "is", null),
      columns: [c("lead_number", "Lead"), c("partner", "Partner", "text", (r) => partnerName(r.partners)), c("name", "Customer", "text", (r) => person(r)), c("phone", "Mobile"), c("requested_amount", "Amount", "money"), c("is_duplicate", "Duplicate flag", "bool"), c("referral_decision", "Decision", "badge"), c("referral_note", "Note"), c("created_at", "Received", "date")],
      tabs: [{ id: "new", label: "To review", filter: (r) => !r.referral_decision }, { id: "returned", label: "Returned", filter: (r) => r.referral_decision === "returned" }, { id: "all", label: "All" }],
      actions: [
        mark("leads", "Accept", (_r, x) => ({ referral_decision: "accepted", referral_decided_by: x.userId, referral_decided_at: new Date().toISOString() }), (r) => r.referral_decision !== "accepted", { done: "Referral accepted — now assign it" }),
        { label: "Return", show: (r) => r.referral_decision !== "accepted", done: "Returned to the partner", fields: [f("note", "What must be corrected", "textarea", { required: true })],
          run: (r, v, x) => patch("leads", r.id, { referral_decision: "returned", referral_note: v.note, referral_decided_by: x.userId, referral_decided_at: new Date().toISOString() }, x) },
        mark("leads", "Duplicate", (_r, x) => ({ referral_decision: "duplicate", is_duplicate: true, referral_decided_by: x.userId, referral_decided_at: new Date().toISOString() }), (r) => !r.referral_decision, { confirm: "Mark as a duplicate? The earlier lead keeps the credit.", danger: true }),
        assignLead,
      ] } },

  // ── Login management ───────────────────────────────────────────────────────
  { id: "handover", path: "/login/handover", label: "Lead Hand-over", section: "Login Management", order: 45, icon: "ArrowLeftRight", perms: LEADS, writePerms: ["leads.edit", "leads.assign"],
    subtitle: "The lead RM passes a checked lead to the login RM, with what is still outstanding.",
    view: { kind: "register", table: "lead_handovers",
      select: `*,leads(lead_number,first_name,last_name),${AEMP("giver", "lead_handovers_from_employee_id_fkey")},${AEMP("taker", "lead_handovers_to_employee_id_fkey")}`,
      columns: [c("lead", "Lead", "text", (r) => one(r.leads)?.lead_number), c("customer", "Customer", "text", (r) => person(r.leads)), c("from", "From", "text", who("giver")), c("to", "To login RM", "text", who("taker")), c("outstanding_items", "Outstanding"), c("status", "Status", "badge"), c("created_at", "Handed over", "datetime")],
      tabs: [{ id: "pending", label: "To accept", filter: (r) => r.status === "pending" }, { id: "all", label: "All" }],
      addLabel: "Hand over a lead", editable: false,
      fields: [lk("lead_id", "Lead", L.lead, { required: true }), lk("to_employee_id", "Login RM", L.employee, { required: true }), f("outstanding_items", "Items still outstanding", "textarea"), f("note", "Note for the login RM", "textarea")],
      create: async (v, x) => {
        await x.call("reassign_lead", { p_lead_id: v.lead_id, p_assignee_id: v.to_employee_id, p_reason: "Handed over to the login team" });
        await must(x.sb.from("lead_handovers").insert({ ...v, from_employee_id: x.employeeId, created_by: x.userId }).select("id"));
      },
      actions: [
        mark("lead_handovers", "Accept", () => ({ status: "accepted", decided_at: new Date().toISOString() }), (r) => r.status === "pending", { done: "Accepted" }),
        { label: "Send back", danger: true, show: (r) => r.status === "pending", fields: [f("decision_note", "What is missing", "textarea", { required: true })], done: "Sent back",
          run: async (r, v, x) => {
            if (r.from_employee_id) await x.call("reassign_lead", { p_lead_id: r.lead_id, p_assignee_id: r.from_employee_id, p_reason: v.decision_note });
            await patch("lead_handovers", r.id, { status: "returned", decision_note: v.decision_note, decided_at: new Date().toISOString() }, x);
          } },
      ] } },
  { id: "lender-checks", path: "/login/checks", label: "PD, FI & RCU", section: "Login Management", order: 75, icon: "ClipboardCheck", perms: APPS, writePerms: ["applications.edit", "banking.edit"],
    subtitle: "The bank's personal discussion, field investigation and risk checks on each file.",
    view: { kind: "register", table: "lender_checks", select: "*,applications(application_number,customers(first_name,last_name),lenders(name))",
      columns: [c("file", "File", "text", (r) => one(r.applications)?.application_number), c("customer", "Customer", "text", (r) => person(one(r.applications)?.customers)), c("bank", "Bank", "text", (r) => one(one(r.applications)?.lenders)?.name), c("check_type", "Check", "badge"), c("status", "Result", "badge"), c("scheduled_on", "Scheduled", "date"), c("completed_on", "Done", "date"), c("conducted_by", "By"), c("remarks", "Remarks")],
      stats: [{ label: "Pending", tone: "warning", value: (r) => count(r, "status", "pending", "scheduled") }, { label: "Positive", tone: "success", value: (r) => count(r, "status", "positive") }, { label: "Negative / referred", tone: "danger", value: (r) => count(r, "status", "negative", "referred") }],
      tabs: [{ id: "all", label: "All" }, { id: "pd", label: "PD", filter: (r) => r.check_type === "pd" }, { id: "fi", label: "FI", filter: (r) => r.check_type === "fi" }, { id: "rcu", label: "RCU", filter: (r) => r.check_type === "rcu" }],
      addLabel: "Add check",
      fields: [lk("application_id", "Loan file", L.application, { required: true }), sel("check_type", "Check", [["pd", "Personal discussion"], ["fi", "Field investigation"], ["rcu", "RCU (risk containment)"]], { required: true }), sel("status", "Result", ["pending", "scheduled", "positive", "negative", "referred", "waived"], { required: true, default: "pending" }), f("scheduled_on", "Scheduled on", "date"), f("completed_on", "Completed on", "date"), f("conducted_by", "Conducted by"), f("remarks", "Remarks", "textarea")],
      prepare: (v, x, e) => ({ ...v, ...(e ? { updated_at: new Date().toISOString() } : { created_by: x.userId }) }), remove: "hard" } },
  { id: "customer-fees", path: "/login/fees", label: "CIBIL & Customer Fees", section: "Login Management", order: 78, icon: "Banknote", perms: ["applications.view", "financials.view"], writePerms: ["applications.edit", "financials.edit"],
    subtitle: "Fees collected from customers for the CIBIL check and other services, with their references.",
    view: { kind: "register", table: "customer_fees", select: "*,leads(lead_number,first_name,last_name),applications(application_number)",
      columns: [c("who", "Customer", "text", (r) => person(r.leads) ?? one(r.applications)?.application_number), c("fee_type", "Fee", "badge"), c("amount", "Amount", "money"), c("status", "Status", "badge"), c("collected_on", "Collected", "date"), c("method", "Method", "badge"), c("reference", "Reference")],
      stats: [{ label: "Collected", tone: "success", value: (r) => "₹" + sum(r.filter((x) => x.status === "collected"), "amount").toLocaleString("en-IN") }, { label: "Pending", tone: "warning", value: (r) => count(r, "status", "pending") }, { label: "Refunded", value: (r) => count(r, "status", "refunded") }],
      addLabel: "Record fee",
      fields: [lk("lead_id", "Lead", L.lead), lk("application_id", "or loan file", L.application), sel("fee_type", "Fee for", [["cibil", "CIBIL check"], ["login", "Login"], ["processing", "Processing"], ["legal", "Legal"], ["technical", "Valuation"], ["other", "Other"]], { required: true, default: "cibil" }), f("amount", "Amount (₹)", "money", { required: true }), sel("status", "Status", ["collected", "pending", "waived", "refunded"], { required: true, default: "collected" }), f("collected_on", "Collected on", "date", { default: () => today() }), sel("method", "Method", ["upi", "cash", "neft", "imps", "cheque", "bank_transfer"]), f("reference", "Receipt / transaction reference"), f("remarks", "Remarks", "textarea")],
      validate: (v) => ({ lead_id: !v.lead_id && !v.application_id ? "Pick a lead or a loan file" : undefined, amount: !(Number(v.amount) > 0) ? "Enter an amount above zero" : undefined }),
      prepare: (v, x, e) => ({ ...v, ...(e ? {} : { company_id: x.companyId, created_by: x.userId }) }),
      note: "Collect a fee only if Borofirst has approved it and told the customer." } },
  { id: "bankers", path: "/login/bankers", label: "Banker Coordination", section: "Login Management", order: 30, icon: "PhoneCall", perms: ["banking.view"], writePerms: ["banking.edit", "applications.edit"],
    subtitle: "Calls, mails and appointments with bankers, and what was agreed.",
    view: { kind: "register", table: "activities", select: `*,lenders(name),applications(application_number),${AEMP("by", "activities_performed_by_id_fkey")}`, where: (q) => q.not("lender_id", "is", null), order: ["occurred_at", false],
      columns: [c("occurred_at", "When", "datetime"), c("bank", "Bank", "text", (r) => one(r.lenders)?.name), c("activity_type", "Type", "badge"), c("subject", "About"), c("outcome", "Agreed / next step"), c("file", "File", "text", (r) => one(r.applications)?.application_number), c("by", "By", "text", who("by"))],
      addLabel: "Log banker contact",
      fields: [lk("lender_id", "Bank", L.lender, { required: true }), sel("activity_type", "Type", ["call", "email", "meeting", "branch_visit", "whatsapp", "video_meeting"], { required: true }), f("subject", "About", "text", { required: true }), lk("application_id", "Loan file (if any)", L.application), f("occurred_at", "When", "datetime", { required: true }), f("outcome", "Agreed / next step", "textarea"), f("body", "Notes", "textarea")],
      prepare: (v, x, e) => ({ ...v, ...(e ? {} : { performed_by_id: x.employeeId, created_by: x.userId, direction: "outbound" }) }),
      note: "Bank contact persons are kept in Bank Employee Master." } },
  { id: "login-access", path: "/login/links", label: "Login Link & Access", section: "Login Management", order: 40, icon: "IdCard", perms: ["banking.view"], writePerms: ["banking.edit", "settings.configure"],
    subtitle: "Each bank's portal link, how files are logged in, and who has access. Passwords are never stored here.",
    view: { kind: "register", table: "lender_portal_access", select: `*,lenders(name,login_portal_url),${AEMP("holder", "lender_portal_access_employee_id_fkey")}`,
      columns: [c("bank", "Bank", "text", (r) => one(r.lenders)?.name), c("login_method", "Method", "badge"), c("link", "Link", "text", (r) => r.access_link || one(r.lenders)?.login_portal_url), c("holder", "Used by", "text", who("holder")), c("user_label", "User ID / label"), c("status", "Access", "badge"), c("valid_until", "Valid until", "date")],
      stats: [{ label: "Active", tone: "success", value: (r) => count(r, "status", "active") }, { label: "Requested", tone: "warning", value: (r) => count(r, "status", "requested") }, { label: "Suspended", tone: "danger", value: (r) => count(r, "status", "suspended") }],
      addLabel: "Add access",
      fields: [lk("lender_id", "Bank", L.lender, { required: true }), sel("login_method", "Login method", [["portal", "Bank portal (self login)"], ["app_link", "Application link"], ["email", "By email"], ["banker", "Banker logs it in"]], { required: true }), f("access_link", "Portal or application link"), lk("employee_id", "Person with access", L.employee), f("user_label", "User ID / label", "text", { hint: "Never type a password" }), sel("status", "Access", ["requested", "active", "suspended", "closed"], { required: true, default: "requested" }), f("valid_until", "Valid until", "date"), f("notes", "Notes", "textarea")],
      prepare: (v, x, e) => ({ ...v, ...(e ? {} : { created_by: x.userId }) }), remove: "hard" } },

  // ── Legal and valuation ────────────────────────────────────────────────────
  { id: "legal-desk", path: "/legal-desk", label: "Legal Desk", section: "Login Management", order: 90, icon: "Scale", perms: ["legal.view", "applications.view"], writePerms: ["legal.edit", "legal.approve"],
    subtitle: "Title scrutiny, legal opinion and decision for files with property.", view: { kind: "custom", component: LegalDesk } },
  { id: "valuation-desk", path: "/valuation-desk", label: "Valuation Desk", section: "Login Management", order: 95, icon: "Building2", perms: ["technical.view", "applications.view"], writePerms: ["technical.edit", "technical.approve"],
    subtitle: "Site visit, photographs, valuation and decision on the property.", view: { kind: "custom", component: ValuationDesk } },

  // ── Banks ──────────────────────────────────────────────────────────────────
  { id: "panel", path: "/masters/panel", label: "Advocates & Valuers", section: "Banks & Lenders", order: 60, icon: "Scale", perms: BANK, writePerms: ["settings.configure", "masters.configure"],
    subtitle: "Panel advocates, valuers and verification agencies used on files.",
    view: { kind: "register", table: "panel_vendors", where: (q) => q.is("deleted_at", null), order: ["full_name", true],
      columns: [c("vendor_code", "Code"), c("full_name", "Name"), c("firm_name", "Firm"), c("vendor_type", "Type", "badge"), c("phone", "Mobile"), c("standard_fee", "Fee", "money"), c("empanelment_valid_till", "Valid till", "date"), c("is_active", "Active", "bool")],
      addLabel: "Add to panel",
      fields: [sel("vendor_type", "Type", ["advocate", "valuer", "agency"], { required: true }), f("vendor_code", "Code", "text", { required: true }), f("full_name", "Name", "text", { required: true }), f("firm_name", "Firm"), f("phone", "Mobile", "phone", { required: true }), f("email", "Email", "email"), f("registration_number", "Registration number"), f("standard_fee", "Standard fee (₹)", "money"), f("empanelled_on", "Empanelled on", "date"), f("empanelment_valid_till", "Valid till", "date"), f("is_active", "Active", "bool", { default: true })],
      prepare: (v, x, e) => ({ ...v, ...(e ? {} : { company_id: x.companyId, created_by: x.userId }) }), remove: "soft" } },
  { id: "payout-structure", path: "/masters/payout-structure", label: "Payout Structure", section: "Banks & Lenders", order: 55, icon: "Banknote", perms: ["financials.view"], writePerms: ["financials.edit"],
    subtitle: "What each bank pays Borofirst, and how often.",
    view: { kind: "tabs", tabs: [
      { id: "rates", label: "Rates banks pay", view: commissionRules("lender_receivable") },
      { id: "cycle", label: "Payment cycle by bank", view: { kind: "register", table: "lenders", where: (q) => q.is("deleted_at", null), order: ["name", true],
        columns: [c("code", "Code"), c("name", "Bank"), c("default_payout_cycle_days", "Pays within (days)", "number"), c("agreement_valid_till", "Agreement till", "date")],
        fields: [f("default_payout_cycle_days", "Pays within (days)", "number", { required: true })], note: "Click a bank to change its cycle. Banks are added in Bank Master." } },
    ] } },

  // ── Channel partners ───────────────────────────────────────────────────────
  { id: "channel-overview", path: "/channel/overview", label: "Channel Partner Overview", section: "Channel Partners Management", order: 5, icon: "LayoutDashboard", perms: PART,
    subtitle: "Partners, new applications, referrals and commission payable.",
    view: { kind: "overview",
      stats: [
        { label: "Active partners", table: "partners", where: (q) => q.eq("status", "active").is("deleted_at", null), tone: "success", to: "/partners", channelOnly: true },
        { label: "Applications in progress", table: "onboarding_applications", where: (q) => q.not("stage", "in", "(active,rejected,withdrawn,draft)"), tone: "warning", to: "/team/partner-onboarding" },
        { label: "Referrals to review", table: "leads", where: (q) => q.not("partner_id", "is", null).is("referral_decision", null).is("deleted_at", null), tone: "warning", to: "/referrals/review" },
        { label: "Commission to pay", table: "commission_earnings", where: (q) => q.eq("rule_kind", "partner_payable").in("status", ["calculated", "approved", "payable"]), to: "/commissions" },
      ],
      panels: [
        { title: "Newest partners", table: "partners", channelOnly: true, select: "id,partner_code,full_name,status,created_at", where: (q) => q.is("deleted_at", null), order: ["created_at", false], columns: [c("partner_code", "ID"), c("full_name", "Name"), c("status", "Status", "badge")], to: "/partners" },
        { title: "Latest referrals", table: "leads", select: "id,lead_number,first_name,last_name,status,created_at,partners(full_name,business_name)", where: (q) => q.not("partner_id", "is", null).is("deleted_at", null), order: ["created_at", false], columns: [c("lead_number", "Lead"), c("partner", "Partner", "text", (r) => partnerName(r.partners)), c("status", "Status", "badge")], to: "/referrals/review" },
      ] } },
  { id: "commission-structure", path: "/channel/commission-structure", label: "Commission Structure", section: "Channel Partners Management", order: 45, icon: "Calculator", perms: ["financials.view"], writePerms: ["financials.edit"],
    subtitle: "Approved partner rates by product, bank or partner, with their start dates.", view: commissionRules("partner_payable") },
  { id: "partner-changes", path: "/channel/changes", label: "Branch & Territory Changes", section: "Channel Partners Management", order: 80, icon: "Shuffle", perms: PART, writePerms: ["partners.edit", "partners.approve"],
    subtitle: "Changes to a partner's branch, territory or role, recorded and approved.",
    view: { kind: "register", table: "partner_change_requests", select: "*,partners(full_name,business_name,partner_code),org_units!partner_change_requests_new_org_unit_id_fkey(name)",
      columns: [c("partner", "Partner", "text", (r) => partnerName(r.partners)), c("change_type", "Change", "badge"), c("to", "New value", "text", (r) => one(r.org_units)?.name ?? r.new_value), c("reason", "Reason"), c("status", "Status", "badge"), c("decision_note", "Decision note"), c("created_at", "Asked", "date")],
      addLabel: "Request a change", editable: false,
      fields: [lk("partner_id", "Partner", L.partner, { required: true }), sel("change_type", "What changes", [["branch", "Branch"], ["territory", "Territory"], ["role", "Role"], ["reporting", "Reporting manager"]], { required: true }), lk("new_org_unit_id", "New branch (for a branch change)", L.branch), f("new_value", "New territory, role or manager"), f("reason", "Reason", "textarea", { required: true })],
      validate: (v) => ({ new_org_unit_id: v.change_type === "branch" && !v.new_org_unit_id ? "Pick the new branch" : undefined, new_value: v.change_type && v.change_type !== "branch" && !v.new_value ? "Enter the new value" : undefined }),
      prepare: (v, x) => ({ ...v, created_by: x.userId }),
      actions: [
        { label: "Approve", show: (r) => r.status === "pending", confirm: "Approve this change?", done: "Approved", run: async (r, _v, x) => { await x.call("decide_partner_change", { p_id: r.id, p_approve: true }); } },
        { label: "Reject", danger: true, show: (r) => r.status === "pending", fields: [f("note", "Why", "textarea", { required: true })], done: "Rejected", run: async (r, v, x) => { await x.call("decide_partner_change", { p_id: r.id, p_approve: false, p_note: v.note }); } },
      ] } },

  // ── Team ───────────────────────────────────────────────────────────────────
  { id: "team-overview", path: "/team/overview", label: "Team Overview", section: "Our Team Management", order: 5, icon: "LayoutDashboard", perms: TEAM,
    subtitle: "Branch team partners, employees, branches and what is waiting.",
    view: { kind: "overview",
      stats: [
        { label: "Employees", table: "employees", where: (q) => q.is("deleted_at", null), to: "/employees" },
        { label: "Branches", table: "org_units", where: (q) => q.eq("unit_type", "branch").is("deleted_at", null), to: "/branches" },
        { label: "Channel partners", table: "partners", where: (q) => q.eq("status", "active").is("deleted_at", null), to: "/partners" },
        { label: "Joining applications", table: "onboarding_applications", where: (q) => q.not("stage", "in", "(active,rejected,withdrawn,draft)"), tone: "warning", to: "/team/partner-onboarding" },
      ],
      panels: [
        { title: "Branches", table: "org_units", select: "id,name,unit_type,code", where: (q) => q.is("deleted_at", null), order: ["unit_type", true], columns: [c("name", "Unit"), c("unit_type", "Level", "badge")], to: "/branches" },
        { title: "Recently joined", table: "employees", select: `joined_on,${EMBED_EMP}`, where: (q) => q.is("deleted_at", null), order: ["joined_on", false], columns: [c("name", "Employee", "text", (r) => empName(r)), c("joined_on", "Joined", "date")], to: "/employees" },
      ] } },
  { id: "branch-partners", path: "/team/branch-partners", label: "Branch Team Partners", section: "Our Team Management", order: 15, icon: "UsersRound", perms: PART,
    subtitle: "The NSM, ZSM, RSM and BSM partner network.",
    view: { kind: "register", table: "partners", select: "id,partner_code,full_name,phone,email,status,activated_on,partner_categories!inner(code,name),org_units!partners_org_unit_id_fkey(name)", where: (q) => q.is("deleted_at", null).like("partner_categories.code", "BRANCH_%"), order: ["partner_code", true],
      columns: [c("partner_code", "ID"), c("full_name", "Name"), c("level", "Level", "text", (r) => one(r.partner_categories)?.name), c("unit", "Appointed to", "text", (r) => one(r.org_units)?.name), c("phone", "Mobile"), c("activated_on", "Active since", "date"), c("status", "Status", "badge")],
      tabs: ["NSM", "ZSM", "RSM", "BSM"].reduce((a, l) => [...a, { id: l, label: `${l} partners`, filter: (r: Row) => one(r.partner_categories)?.code === `BRANCH_${l}` }], [{ id: "all", label: "All" } as { id: string; label: string; filter?: (r: Row) => boolean }]),
      emptyText: "Branch team partners appear here once their joining is completed and they are activated." } },
  { id: "performance-dashboard", path: "/team/performance", label: "Branch & Region Performance", section: "Our Team Management", order: 45, icon: "BarChart3", perms: ["reports.view"],
    subtitle: "Lead acceptance, contact, qualification and disbursement conversion by branch, employee and partner.", view: { kind: "custom", component: PerformanceDashboard } },
  { id: "staff-reports", path: "/team/reports", label: "Daily & Weekly Reports", section: "Our Team Management", order: 50, icon: "ClipboardList", perms: ["dashboard.view"],
    subtitle: "Each person files their activity; managers review it.",
    view: { kind: "register", table: "staff_reports", select: `*,${AEMP("person", "staff_reports_employee_id_fkey")}`, order: ["period_date", false],
      columns: [c("period_date", "Date", "date"), c("period_type", "Report", "badge"), c("person", "Employee", "text", who("person")), c("calls", "Calls", "number"), c("contacts", "Contacted", "number"), c("qualified_leads", "Qualified", "number"), c("appointments", "Meetings", "number"), c("visits", "Visits", "number"), c("new_leads", "New leads", "number"), c("logins", "Logins", "number"), c("issues", "Issues"), c("reviewed", "Reviewed", "bool", (r) => !!r.reviewed_at)],
      tabs: [{ id: "all", label: "All" }, { id: "mine", label: "Mine", filter: (r, x) => r.employee_id === x.employeeId }, { id: "today", label: "Today", filter: (r, x) => r.period_date === x.today }, { id: "review", label: "To review", filter: (r, x) => !r.reviewed_at && r.employee_id !== x.employeeId }],
      addLabel: "File my report", editable: false,
      fields: [sel("period_type", "Report", ["daily", "weekly", "monthly"], { required: true, default: "daily" }), f("period_date", "For date", "date", { required: true, default: () => today() }), f("calls", "Calls made", "number"), f("contacts", "Customers contacted", "number"), f("qualified_leads", "Qualified leads", "number"), f("appointments", "Meetings / appointments", "number"), f("visits", "Field visits", "number"), f("new_leads", "New leads", "number"), f("logins", "Files logged in", "number"), f("work_done", "What was done", "textarea", { required: true }), f("issues", "Problems / help needed", "textarea")],
      validate: () => ({}),
      prepare: (v, x) => { if (!x.employeeId) throw toAppError(new Error("Only an employee can file a report.")); return { ...v, employee_id: x.employeeId }; },
      actions: [{ label: "Review", show: (r) => !r.reviewed_at, fields: [f("note", "Remarks", "textarea")], done: "Reviewed", run: (r, v, x) => patch("staff_reports", r.id, { reviewed_by: x.userId, reviewed_at: new Date().toISOString(), review_note: v.note }, x) }] } },

  // ── HR ─────────────────────────────────────────────────────────────────────
  { id: "hr-overview", path: "/hr/overview", label: "HR Overview", section: "Human Resources Management", order: 5, icon: "LayoutDashboard", perms: HR,
    subtitle: "Head count, attendance today, open hiring and approvals waiting.",
    view: { kind: "overview",
      stats: [
        { label: "Head count", table: "employees", where: (q) => q.is("deleted_at", null), to: "/employees" },
        { label: "Marked present today", table: "attendance", where: (q) => q.eq("attendance_date", today()), tone: "success", to: "/hr/attendance" },
        { label: "Leave awaiting approval", table: "leave_requests", where: (q) => q.eq("status", "pending"), tone: "warning", to: "/hr/approvals" },
        { label: "Candidates in process", table: "hr_candidates", where: (q) => q.not("status", "in", "(active,rejected,withdrawn)"), to: "/hr/recruitment" },
      ],
      panels: [
        { title: "Candidates", table: "hr_candidates", select: "id,full_name,status,updated_at", order: ["updated_at", false], columns: [c("full_name", "Name"), c("status", "Stage", "badge"), c("updated_at", "Updated", "date")], to: "/hr/recruitment" },
        { title: "Leave requests", table: "leave_requests", select: `id,from_date,to_date,status,employees!leave_requests_employee_id_fkey(${EMBED_EMP})`, order: ["from_date", false], columns: [c("who", "Employee", "text", (r) => empName(r.employees)), c("from_date", "From", "date"), c("status", "Status", "badge")], to: "/hr/leave" },
      ] } },
  { id: "hr-onboarding", path: "/hr/onboarding", label: "Employee Onboarding", section: "Human Resources Management", order: 35, icon: "UserCheck", perms: HR,
    subtitle: "Selected candidates: verification, offer, joining checklist and activation.",
    view: { kind: "register", table: "hr_candidates", where: (q) => q.not("status", "in", "(applied,screening,interview_scheduled,interview_completed,shortlisted,rejected)"), order: ["updated_at", false],
      columns: [c("candidate_code", "Ref"), c("full_name", "Name"), c("phone", "Mobile"), c("status", "Stage", "badge"), c("items", "Joining items done", "number", (r) => Object.values(r.joining_checklist ?? {}).filter((x: any) => x?.done ?? x === true).length), c("actual_joining_date", "Joined on", "date"), c("employee_code", "Employee ID"), c("probation_review_date", "Probation review", "date")],
      stats: [{ label: "In onboarding", value: (r) => r.filter((x) => x.status !== "active").length }, { label: "Joined", tone: "success", value: (r) => r.filter((x) => x.employee_code).length }],
      note: "Verification, offer, joining and activation are done on the candidate in Recruitment & Hiring." } },

  // ── Finance ────────────────────────────────────────────────────────────────
  { id: "revenue", path: "/finance/revenue", label: "Revenue Management", section: "Financial Management", order: 12, icon: "TrendingUp", perms: FIN,
    subtitle: "Income billed to banks by bank, month and status.",
    view: { kind: "report", table: "invoices", select: "id,invoice_date,taxable_amount,total_amount,received_amount,status,lenders(name)", where: (q) => q.is("deleted_at", null).not("status", "in", "(draft,cancelled)"),
      groups: [{ id: "bank", label: "Bank", key: (r) => one(r.lenders)?.name }, { id: "month", label: "Month", key: (r) => r.invoice_date?.slice(0, 7) }, { id: "status", label: "Status", key: (r) => r.status }],
      metrics: [{ label: "Invoices", calc: (r) => r.length }, { label: "Income (before GST)", money: true, calc: (r) => sum(r, "taxable_amount") }, { label: "Billed (with GST)", money: true, calc: (r) => sum(r, "total_amount") }, { label: "Received", money: true, calc: (r) => sum(r, "received_amount") }],
      note: "Figures come from approved invoices." } },
  { id: "financial-reports", path: "/finance/reports", label: "Financial Reports", section: "Financial Management", order: 110, icon: "FileText", perms: FIN,
    subtitle: "Profit and loss, cash movement, money due and branch comparison.", view: { kind: "custom", component: FinancialReports } },
  { id: "purchase-bills", path: "/finance/purchase-bills", label: "Vendor Bills", section: "Financial Management", order: 32, icon: "Receipt", perms: FIN, writePerms: ["financials.edit"],
    subtitle: "Bills Borofirst receives, with GST input credit and TDS.",
    view: { kind: "register", table: "purchase_bills", order: ["bill_date", false],
      columns: [c("bill_date", "Date", "date"), c("vendor_name", "Vendor"), c("bill_number", "Bill no."), c("category", "Category", "badge"), c("taxable_amount", "Taxable", "money"), c("gst", "GST", "money", (r) => Number(r.cgst_amount) + Number(r.sgst_amount) + Number(r.igst_amount)), c("total_amount", "Total", "money"), c("itc_eligible", "Input credit", "bool"), c("status", "Status", "badge"), c("payment_reference", "Paid ref")],
      stats: [{ label: "Unpaid", tone: "warning", value: (r) => "₹" + sum(r.filter((x) => x.status !== "paid"), "total_amount").toLocaleString("en-IN") }, { label: "This month", value: (r) => r.filter((x) => thisMonth(x.bill_date)).length }],
      addLabel: "Add bill",
      fields: [f("vendor_name", "Vendor", "text", { required: true }), f("vendor_gstin", "Vendor GSTIN"), f("bill_number", "Bill number", "text", { required: true }), f("bill_date", "Bill date", "date", { required: true }), sel("category", "Category", ["services", "rent", "marketing", "software", "travel", "utilities", "professional_fees", "goods", "other"], { required: true, default: "services" }), f("taxable_amount", "Taxable value (₹)", "money", { required: true }), f("cgst_amount", "CGST (₹)", "money", { default: 0 }), f("sgst_amount", "SGST (₹)", "money", { default: 0 }), f("igst_amount", "IGST (₹)", "money", { default: 0 }), f("tds_amount", "TDS to deduct (₹)", "money", { default: 0 }), f("itc_eligible", "Eligible for input tax credit", "bool", { default: true }), f("description", "Description", "textarea")],
      validate: (v) => ({ vendor_gstin: v.vendor_gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$/.test(String(v.vendor_gstin).toUpperCase()) ? "GSTIN is 15 characters" : undefined, igst_amount: Number(v.igst_amount) > 0 && (Number(v.cgst_amount) > 0 || Number(v.sgst_amount) > 0) ? "Use IGST or CGST + SGST, not both" : undefined }),
      prepare: (v, x, e) => ({ ...v, vendor_gstin: v.vendor_gstin ? String(v.vendor_gstin).toUpperCase() : null, cgst_amount: v.cgst_amount ?? 0, sgst_amount: v.sgst_amount ?? 0, igst_amount: v.igst_amount ?? 0, tds_amount: v.tds_amount ?? 0, total_amount: Math.round((Number(v.taxable_amount) + Number(v.cgst_amount ?? 0) + Number(v.sgst_amount ?? 0) + Number(v.igst_amount ?? 0)) * 100) / 100, ...(e ? {} : { company_id: x.companyId, created_by: x.userId }) }),
      actions: [
        mark("purchase_bills", "Approve", () => ({ status: "approved" }), (r) => r.status === "unpaid", { done: "Approved for payment" }),
        { label: "Mark paid", show: (r) => r.status === "approved", fields: [f("paid_on", "Paid on", "date", { required: true, default: () => today() }), f("payment_reference", "Transaction reference", "text", { required: true })], done: "Marked paid", run: (r, v, x) => patch("purchase_bills", r.id, { status: "paid", paid_on: v.paid_on, payment_reference: v.payment_reference }, x) },
      ] } },
  { id: "gst", path: "/finance/gst", label: "GST & Tax", section: "Financial Management", order: 95, icon: "Calculator", perms: FIN, writePerms: ["financials.edit"],
    subtitle: "Month's GST on sales and purchases, the amount payable, challans and filings.", view: { kind: "custom", component: GstCentre } },
  { id: "tally", path: "/finance/tally", label: "Tally Export", section: "Financial Management", order: 105, icon: "Upload", perms: FIN,
    subtitle: "Download the books for import into Tally.", view: { kind: "custom", component: TallyExport } },

  // ── Operations management ──────────────────────────────────────────────────
  { id: "ops-overview", path: "/ops/overview", label: "Operations Overview", section: "Operations Management", order: 10, icon: "LayoutDashboard", perms: OPS,
    subtitle: "Today's pending work and where it is stuck.",
    view: { kind: "overview",
      stats: [
        { label: "Leads without an owner", table: "leads", where: (q) => q.is("assigned_to_id", null).is("deleted_at", null).not("status", "in", CLOSED_LEAD), tone: "danger", to: "/leads/inbox" },
        { label: "Files before the bank", table: "applications", where: (q) => q.in("stage", BEFORE_BANK).is("deleted_at", null), tone: "warning", to: "/ops/loans" },
        { label: "Files with banks", table: "applications", where: (q) => q.in("stage", WITH_BANK).is("deleted_at", null), to: "/ops/lenders" },
        { label: "Documents to verify", table: "documents", where: (q) => q.in("status", ["uploaded", "under_review"]).is("deleted_at", null), tone: "warning", to: "/ops/documents" },
        { label: "Open bank queries", table: "application_queries", where: (q) => q.in("status", ["open", "assigned", "escalated"]), tone: "danger", to: "/ops/exceptions" },
        { label: "Open tasks", table: "tasks", where: (q) => q.is("deleted_at", null).not("status", "in", "(completed,cancelled)"), to: "/ops/tasks" },
        { label: "Open complaints", table: "tickets", where: (q) => q.eq("ticket_type", "complaint").not("status", "in", "(resolved,closed)"), tone: "danger", to: "/ops/exceptions" },
        { label: "Follow-ups due", table: "followups", where: (q) => q.eq("status", "scheduled").lte("scheduled_at", new Date().toISOString()), tone: "warning", to: "/ops/tasks" },
      ],
      panels: [
        { title: "Files that moved most recently", table: "applications", select: "id,application_number,stage,updated_at,customers(first_name,last_name)", where: (q) => q.is("deleted_at", null), order: ["updated_at", false], columns: [c("application_number", "File"), c("who", "Customer", "text", (r) => person(r.customers)), c("stage", "Stage", "badge")], to: "/applications" },
        { title: "Latest bank queries", table: "application_queries", select: "id,query_number,subject,status,raised_at", order: ["raised_at", false], columns: [c("query_number", "Query"), c("subject", "Subject"), c("status", "Status", "badge")], to: "/login/queries" },
      ] } },
  { id: "ops-leads", path: "/ops/leads", label: "Lead Operations", section: "Operations Management", order: 20, icon: "Target", perms: LEADS, writePerms: ["leads.assign", "leads.edit"],
    subtitle: "Allocation, follow-up and status of every open lead.",
    view: { kind: "register", table: "leads", select: LEAD_SELECT, where: (q) => q.is("deleted_at", null).not("status", "in", CLOSED_LEAD),
      columns: [...leadColumns, c("next_followup_at", "Next follow-up", "datetime")], actions: [assignLead],
      stats: [{ label: "Open", value: (r) => r.length }, { label: "No owner", tone: "danger", value: (r) => r.filter((x) => !x.assigned_to_id).length }, { label: "Follow-up overdue", tone: "warning", value: (r) => r.filter((x) => x.next_followup_at && Date.parse(x.next_followup_at) < Date.now()).length }],
      tabs: [{ id: "all", label: "All" }, { id: "free", label: "Unassigned", filter: (r) => !r.assigned_to_id }, { id: "late", label: "Follow-up overdue", filter: (r) => !!r.next_followup_at && Date.parse(r.next_followup_at) < Date.now() }] } },
  { id: "ops-loans", path: "/ops/loans", label: "Loan Processing", section: "Operations Management", order: 30, icon: "Layers", perms: APPS,
    subtitle: "Every open file from first review to disbursement.",
    view: { kind: "register", table: "applications", select: APP_SELECT, where: (q) => q.is("deleted_at", null).not("stage", "in", DONE_FILE), order: ["updated_at", true], columns: appColumns, tabs: fileTabs,
      stats: [{ label: "Open files", value: (r) => r.length }, { label: "Stuck 7+ days", tone: "danger", value: (r) => r.filter((x) => ageDays(x.updated_at) >= 7).length }, { label: "Value", value: (r) => "₹" + (sum(r, "requested_amount") / 1e5).toFixed(1) + " L" }],
      note: "Open a file in Loan Applications to move it to the next step." } },
  { id: "ops-customers", path: "/ops/customers", label: "Customer Operations", section: "Operations Management", order: 40, icon: "UserCircle", perms: ["customers.view"],
    subtitle: "Customers with their files and open requests.",
    view: { kind: "register", table: "customers", select: "id,customer_code,first_name,last_name,phone,email,created_at,applications(stage),tickets(status)", where: (q) => q.is("deleted_at", null),
      columns: [c("customer_code", "Code"), c("name", "Customer", "text", (r) => person(r)), c("phone", "Mobile"), c("email", "Email"), c("files", "Files", "number", (r) => (r.applications ?? []).length), c("open", "Open requests", "number", (r) => (r.tickets ?? []).filter((t: Row) => !["resolved", "closed"].includes(t.status)).length), c("created_at", "Since", "date")],
      tabs: [{ id: "all", label: "All" }, { id: "req", label: "With open requests", filter: (r) => (r.tickets ?? []).some((t: Row) => !["resolved", "closed"].includes(t.status)) }],
      note: "Handle requests in Customer Service & Complaints." } },
  { id: "ops-documents", path: "/ops/documents", label: "Document Management", section: "Operations Management", order: 50, icon: "FileCheck", perms: ["documents.view"],
    subtitle: "Collected, awaiting verification, rejected and expiring documents.",
    view: { kind: "register", table: "documents", select: "id,title,file_name,status,expires_on,created_at,document_types(name),customers(first_name,last_name),applications:document_links(applications(application_number))", where: (q) => q.is("deleted_at", null),
      columns: [c("title", "Document"), c("type", "Type", "text", (r) => one(r.document_types)?.name), c("who", "Customer", "text", (r) => person(r.customers)), c("status", "Status", "badge"), c("expires_on", "Expires", "date"), c("created_at", "Received", "date")],
      tabs: [{ id: "verify", label: "To verify", filter: (r) => ["uploaded", "under_review"].includes(r.status) }, { id: "bad", label: "Rejected / correction", filter: (r) => ["rejected", "correction_required"].includes(r.status) }, { id: "exp", label: "Expiring in 30 days", filter: (r) => !!r.expires_on && Date.parse(r.expires_on) < Date.now() + 30 * 864e5 }, { id: "all", label: "All" }],
      note: "Verify or reject documents in Eligibility & Documents." } },
  { id: "ops-lenders", path: "/ops/lenders", label: "Lender Coordination", section: "Operations Management", order: 60, icon: "Landmark", perms: ["banking.view", "applications.view"],
    subtitle: "Every login with a bank: reference, status, how it was logged in and who to call.",
    view: { kind: "register", table: "bank_logins", select: "*,lenders(name),applications(application_number),lender_contacts(full_name,phone)", where: (q) => q.is("deleted_at", null), order: ["logged_in_at", false],
      columns: [c("file", "File", "text", (r) => one(r.applications)?.application_number), c("bank", "Bank", "text", (r) => one(r.lenders)?.name), c("login_reference", "Reference"), c("login_mode", "Logged in by", "badge"), c("submitted_amount", "Amount", "money"), c("logged_in_at", "Date", "date"), c("contact", "Banker", "text", (r) => one(r.lender_contacts)?.full_name), c("mobile", "Banker mobile", "text", (r) => one(r.lender_contacts)?.phone), c("status", "Status", "badge")],
      actions: [
        { label: "Login method", fields: [sel("login_mode", "How was it logged in?", [["self_portal", "Self login on the bank's portal"], ["banker_email", "Sent to the banker by email"]], { required: true })], done: "Saved", run: (r, v, x) => patch("bank_logins", r.id, { login_mode: v.login_mode }, x) },
      ] } },
  { id: "ops-partners", path: "/ops/partners", label: "Channel Partner Operations", section: "Operations Management", order: 70, icon: "Handshake", perms: LEADS,
    subtitle: "Partner-sourced leads and what is pending on them.",
    view: { kind: "register", table: "leads", select: LEAD_SELECT, where: (q) => q.is("deleted_at", null).not("partner_id", "is", null),
      columns: [c("partner", "Partner", "text", (r) => partnerName(r.partners)), ...leadColumns.filter((x) => x.key !== "source"), c("referral_decision", "Review", "badge")],
      tabs: [{ id: "review", label: "To review", filter: (r) => !r.referral_decision }, { id: "open", label: "In progress", filter: (r) => !["closed", "lost", "rejected", "disbursed"].includes(r.status) }, { id: "won", label: "Disbursed", filter: (r) => ["disbursed", "closed"].includes(r.status) }, { id: "all", label: "All" }] } },
  { id: "ops-branches", path: "/ops/branches", label: "Branch Operations", section: "Operations Management", order: 80, icon: "Building2", perms: APPS,
    subtitle: "Each branch's files, money and stuck cases.",
    view: { kind: "report", table: "applications", select: APP_SELECT, where: (q) => q.is("deleted_at", null),
      groups: [{ id: "branch", label: "Branch", key: (r) => one(r.org_units)?.name }, { id: "owner", label: "Employee", key: (r) => empName(r.owner) }],
      metrics: [{ label: "Files", calc: (r) => r.length }, { label: "Open", calc: (r) => r.filter((x) => !["closed", "rejected", "cancelled"].includes(x.stage)).length }, { label: "With bank", calc: (r) => r.filter((x) => WITH_BANK.includes(x.stage)).length }, { label: "Stuck 7+ days", calc: (r) => r.filter((x) => !["closed", "rejected", "cancelled"].includes(x.stage) && ageDays(x.updated_at) >= 7).length }, { label: "Disbursed", money: true, calc: (r) => sum(r, "disbursed_amount") }] } },
  { id: "ops-tasks", path: "/ops/tasks", label: "Tasks & Follow-ups", section: "Operations Management", order: 90, icon: "ListChecks", perms: ["dashboard.view"],
    subtitle: "Assigned work, due dates and what is overdue across the team.",
    view: { kind: "tabs", tabs: [
      { id: "tasks", label: "Tasks", view: taskRegister },
      { id: "followups", label: "Follow-ups", view: { kind: "register", table: "followups", select: `*,leads(lead_number,first_name,last_name),customers(first_name,last_name),applications(application_number)`, order: ["scheduled_at", true],
        columns: [c("scheduled_at", "Due", "datetime"), c("followup_type", "Type", "badge"), c("who", "For", "text", (r) => person(r.leads) ?? person(r.customers) ?? one(r.applications)?.application_number), c("status", "Status", "badge"), c("outcome_notes", "Outcome")],
        tabs: [{ id: "due", label: "Due", filter: (r) => r.status === "scheduled" && Date.parse(r.scheduled_at) <= Date.now() }, { id: "next", label: "Coming", filter: (r) => r.status === "scheduled" && Date.parse(r.scheduled_at) > Date.now() }, { id: "all", label: "All" }],
        actions: [{ label: "Done", show: (r) => r.status === "scheduled", fields: [f("outcome_notes", "What happened", "textarea", { required: true })], done: "Follow-up closed", run: (r, v, x) => patch("followups", r.id, { status: "completed", completed_at: new Date().toISOString(), outcome_notes: v.outcome_notes }, x) }] } },
    ] } },
  { id: "ops-exceptions", path: "/ops/exceptions", label: "Exceptions & Escalations", section: "Operations Management", order: 100, icon: "FileClock", perms: OPS,
    subtitle: "Delayed files, overdue queries, complaints and breached timelines.",
    view: { kind: "tabs", tabs: [
      { id: "files", label: "Delayed files", view: { kind: "register", table: "applications", select: APP_SELECT, where: (q) => q.is("deleted_at", null).not("stage", "in", DONE_FILE).lt("updated_at", new Date(Date.now() - 7 * 864e5).toISOString()), order: ["updated_at", true], columns: appColumns, emptyText: "No file has been idle for a week." } },
      { id: "queries", label: "Bank queries", view: queryRegister(true) },
      { id: "complaints", label: "Complaints", view: { kind: "register", table: "tickets", select: "*,customers(first_name,last_name),partners(full_name,business_name)", where: (q) => q.eq("ticket_type", "complaint").not("status", "in", "(resolved,closed)"),
        columns: [c("ticket_number", "Ticket"), c("who", "From", "text", (r) => person(r.customers) ?? partnerName(r.partners)), c("subject", "Subject"), c("priority", "Priority", "badge"), c("status", "Status", "badge"), c("created_at", "Raised", "date")], emptyText: "No open complaints." } },
      { id: "sla", label: "Breached timelines", view: { kind: "register", table: "sla_trackers", select: "*,departments(name),workflow_stages(name)", where: (q) => q.eq("status", "breached"), order: ["target_at", true],
        columns: [c("stage", "Step", "text", (r) => one(r.workflow_stages)?.name), c("team", "Team", "text", (r) => one(r.departments)?.name), c("started_at", "Started", "datetime"), c("target_at", "Was due", "datetime"), c("status", "Status", "badge")], emptyText: "No timeline has been breached." } },
    ] } },
  { id: "ops-reports", path: "/ops/reports", label: "Operations Reports", section: "Operations Management", order: 110, icon: "BarChart3", perms: ["reports.view"],
    subtitle: "Productivity, turnaround, pending cases and team performance.",
    view: { kind: "tabs", tabs: [
      { id: "pending", label: "Pending cases", view: { kind: "report", table: "applications", select: APP_SELECT, where: (q) => q.is("deleted_at", null).not("stage", "in", DONE_FILE),
        groups: [{ id: "stage", label: "Stage", key: (r) => String(r.stage).replace(/_/g, " ") }, { id: "branch", label: "Branch", key: (r) => one(r.org_units)?.name }, { id: "owner", label: "Employee", key: (r) => empName(r.owner) }],
        metrics: [{ label: "Files", calc: (r) => r.length }, { label: "Average days idle", calc: (r) => (r.length ? Math.round(r.reduce((a, x) => a + ageDays(x.updated_at), 0) / r.length) : 0) }, { label: "Value", money: true, calc: (r) => sum(r, "requested_amount") }] } },
      { id: "turnaround", label: "Turnaround", view: { kind: "report", table: "applications", select: APP_SELECT, where: (q) => q.is("deleted_at", null).gt("disbursed_amount", 0),
        groups: [{ id: "bank", label: "Bank", key: (r) => one(r.lenders)?.name }, { id: "product", label: "Product", key: (r) => one(r.products)?.name }],
        metrics: [{ label: "Disbursed files", calc: (r) => r.length }, { label: "Average days to disburse", calc: (r) => (r.length ? Math.round(r.reduce((a, x) => a + (Date.parse(x.updated_at) - Date.parse(x.created_at)) / 864e5, 0) / r.length) : 0) }, { label: "Disbursed", money: true, calc: (r) => sum(r, "disbursed_amount") }] } },
      { id: "productivity", label: "Daily productivity", view: { kind: "report", table: "staff_reports", select: `*,${AEMP("person", "staff_reports_employee_id_fkey")}`,
        groups: [{ id: "person", label: "Employee", key: (r) => empName(r.person) }, { id: "date", label: "Date", key: (r) => r.period_date }],
        metrics: [{ label: "Reports", calc: (r) => r.length }, { label: "Calls", calc: (r) => sum(r, "calls") }, { label: "Contacted", calc: (r) => sum(r, "contacts") }, { label: "Qualified", calc: (r) => sum(r, "qualified_leads") }, { label: "Visits", calc: (r) => sum(r, "visits") }, { label: "Logins", calc: (r) => sum(r, "logins") }] } },
    ] } },

  // ── Administration ─────────────────────────────────────────────────────────
  { id: "admin-overview", path: "/admin/overview", label: "Administration Overview", section: "Administrations", order: 5, icon: "LayoutDashboard", perms: ADMIN,
    subtitle: "Users, roles, approvals waiting and security alerts.",
    view: { kind: "overview",
      stats: [
        { label: "Active users", table: "users", where: (q) => q.eq("status", "active").is("deleted_at", null), tone: "success", to: "/users" },
        { label: "Invited, not yet active", table: "users", where: (q) => q.eq("status", "pending_activation").is("deleted_at", null), tone: "warning", to: "/users" },
        { label: "Roles", table: "roles", where: (q) => q.is("deleted_at", null), to: "/roles" },
        { label: "Open security incidents", table: "security_incidents", where: (q) => q.not("status", "in", "(resolved,closed)"), tone: "danger", to: "/admin/security" },
        { label: "Products awaiting approval", table: "products", where: (q) => q.eq("is_approved", false).is("deleted_at", null), tone: "warning", to: "/products" },
        { label: "Commission terms awaiting approval", table: "commission_rules", where: (q) => q.eq("approval_status", "pending").eq("is_active", true), tone: "warning", to: "/channel/commission-structure" },
        { label: "Partner applications", table: "onboarding_applications", where: (q) => q.not("stage", "in", "(active,rejected,withdrawn,draft)"), to: "/team/partner-onboarding" },
        { label: "Banks", table: "lenders", where: (q) => q.is("deleted_at", null), to: "/lenders" },
      ],
      panels: [
        { title: "Newest users", table: "users", select: "id,full_name,email,status,created_at", where: (q) => q.is("deleted_at", null), order: ["created_at", false], columns: [c("full_name", "Name"), c("email", "Email"), c("status", "Status", "badge")], to: "/users" },
        { title: "Security incidents", table: "security_incidents", select: "id,incident_number,title,status,detected_at", order: ["detected_at", false], columns: [c("incident_number", "No."), c("title", "Title"), c("status", "Status", "badge")], to: "/admin/security" },
      ] } },
  { id: "system-config", path: "/admin/system", label: "System Configuration", section: "Administrations", order: 20, icon: "Settings", perms: ADMIN,
    subtitle: "Company details, financial year, time zone and numbering formats.", view: { kind: "custom", component: SystemConfig } },
  { id: "master-data", path: "/admin/masters", label: "Master Data Management", section: "Administrations", order: 30, icon: "Layers", perms: ["settings.configure", "masters.configure"],
    subtitle: "The lists the rest of the software chooses from.",
    view: { kind: "tabs", tabs: [
      { id: "sources", label: "Lead sources", view: master("lead_sources", "lead source", { columns: [c("channel_group", "Group", "badge")], fields: [sel("channel_group", "Group", ["digital", "offline", "partner", "internal"], { required: true, default: "digital" })] }) },
      { id: "documents", label: "Document types", view: master("document_types", "document type", { select: "*,document_categories(name)", columns: [c("category", "Category", "text", (r) => one(r.document_categories)?.name)], fields: [lk("category_id", "Category", { table: "document_categories", select: "id,name", label: (r) => r.name }, { required: true })] }) },
      { id: "designations", label: "Designations", view: master("designations", "designation", { select: "*,departments(name)", columns: [c("department", "Department", "text", (r) => one(r.departments)?.name)], fields: [lk("department_id", "Department", L.department, { required: true })], prepare: (v, x, e) => ({ ...v, ...(e ? {} : { company_id: x.companyId }) }) }) },
      { id: "reasons", label: "Reasons", view: master("reason_codes", "reason", { columns: [c("reason_type", "Used for", "badge")], fields: [sel("reason_type", "Used for", ["rejection", "query", "deviation", "sanction_condition", "disbursement_condition", "lost_lead", "complaint", "clawback", "hold"], { required: true })] }) },
      { id: "occupations", label: "Occupations", view: master("occupations", "occupation") },
      { id: "industries", label: "Industries", view: master("industries", "industry") },
      { id: "constitutions", label: "Business types", view: master("constitutions", "business type") },
      { id: "income", label: "Income programmes", view: master("income_programs", "programme") },
    ] } },
  { id: "security", path: "/admin/security", label: "Security & Access Control", section: "Administrations", order: 70, icon: "Shield", perms: ADMIN,
    subtitle: "Password rules, signed-in sessions and security incidents.",
    view: { kind: "tabs", tabs: [
      { id: "password", label: "Password policy", view: { kind: "register", table: "password_policies", order: ["created_at", true],
        columns: [c("min_length", "Minimum length", "number"), c("require_uppercase", "Capital", "bool"), c("require_number", "Number", "bool"), c("require_special", "Symbol", "bool"), c("expiry_days", "Expires (days)", "number"), c("max_failed_attempts", "Wrong tries allowed", "number"), c("lockout_minutes", "Lock for (minutes)", "number")],
        fields: [f("min_length", "Minimum length", "number", { required: true }), f("require_uppercase", "Needs a capital letter", "bool"), f("require_lowercase", "Needs a small letter", "bool"), f("require_number", "Needs a number", "bool"), f("require_special", "Needs a symbol", "bool"), f("expiry_days", "Expires after (days)", "number"), f("max_failed_attempts", "Wrong tries allowed", "number", { required: true }), f("lockout_minutes", "Lock for (minutes)", "number", { required: true })],
        validate: (v) => ({ min_length: Number(v.min_length) < 8 ? "Use at least 8" : undefined }),
        note: "This records the company's policy. Supabase's own sign-in settings enforce the minimum length and email confirmation." } },
      { id: "sessions", label: "Sessions", view: { kind: "register", table: "user_sessions", select: "*,users(full_name,email)", order: ["last_activity_at", false],
        columns: [c("who", "User", "text", (r) => one(r.users)?.full_name), c("user_agent", "Device"), c("ip_address", "IP"), c("started_at", "Signed in", "datetime"), c("last_activity_at", "Last seen", "datetime"), c("ended_at", "Ended", "datetime")],
        emptyText: "No sessions have been recorded." } },
      { id: "incidents", label: "Incidents", view: { kind: "register", table: "security_incidents", order: ["detected_at", false],
        columns: [c("incident_number", "No."), c("title", "Title"), c("category", "Category", "badge"), c("severity", "Severity", "badge"), c("status", "Status", "badge"), c("detected_at", "Found", "datetime")],
        addLabel: "Report incident",
        fields: [f("title", "What happened", "text", { required: true }), f("category", "Category", "text", { required: true, default: "access" }), sel("severity", "Severity", ["low", "medium", "high", "critical"], { required: true, default: "medium" }), sel("status", "Status", ["detected", "classified", "contained", "investigating", "resolved", "closed"], { required: true, default: "detected" }), f("detected_at", "Found at", "datetime", { required: true }), f("description", "Details", "textarea", { required: true }), f("corrective_action", "Action taken", "textarea")],
        prepare: (v, x, e) => ({ ...v, ...(e ? {} : { company_id: x.companyId, incident_number: `INC-${Date.now().toString(36).toUpperCase()}` }) }) } },
    ] } },
];
