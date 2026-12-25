/** Banks, channel partners, team, HR, finance and administration screens. */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { toAppError } from "@/lib/errors.ts";
import { designationSlab } from "@/lib/org-rules.ts";
import { EMBED_EMP, L, c, count, empName, f, lk, one, partnerName, sel, sum, thisMonth } from "./common.ts";
import { activityLog, ticketRegister } from "./sales.ts";
import type { Ctx, Register, Row, RowAction, Screen } from "./types.ts";
import BackupExport from "./custom/BackupExport.tsx";

const BANK = ["banking.view", "masters.view"], PART = ["partners.view"], HR = ["hr.view"], FIN = ["financials.view"], ADMIN = ["settings.configure"];
const HRW = ["hr.edit"], FINW = ["financials.edit"];
const HRC = ["hr.edit", "hr.create"]; // who may add HR records
const MASTERW = ["settings.configure", "masters.configure"]; // who may edit the master lists
const emp = (key = "employees") => c("employee", "Employee", "text", (r) => empName(r[key]));
const active = (r: Row[]) => r.filter((x) => x.is_active !== false).length;

const setStatus = (table: string, label: string, patch: (r: Row, x: Ctx) => Row, show: (r: Row) => boolean, extra: Partial<RowAction> = {}): RowAction => ({
  label, show,
  run: async (r, _v, x) => { const { data, error } = await x.sb.from(table).update(patch(r, x)).eq("id", r.id).select("id"); if (error) throw toAppError(error); if (!data?.length) throw toAppError(new Error("Nothing was changed — you may not have permission.")); },
  ...extra,
});

// ── locations ────────────────────────────────────────────────────────────────
const simple = (table: string, name: string, columns: Register["columns"], fields: Register["fields"], extra: Partial<Register> = {}): Register => ({
  kind: "register", table, order: ["name", true], columns, fields, addLabel: `Add ${name}`,
  stats: [{ label: "Total", value: (r) => r.length }, { label: "Active", tone: "success", value: active }], ...extra,
});

// ── leave ────────────────────────────────────────────────────────────────────
const LEAVE_DECIDE = ["hr.edit", "leave.approve", "hr.approve"];
const leaveActions: RowAction[] = [
  setStatus("leave_requests", "Approve", (_r, x) => ({ status: "approved", approved_by: x.employeeId, approved_at: new Date().toISOString() }), (r) => r.status === "pending", { confirm: "Approve this leave?", done: "Leave approved", perms: LEAVE_DECIDE }),
  { label: "Reject", danger: true, perms: LEAVE_DECIDE, show: (r) => r.status === "pending", fields: [f("reason", "Why it is rejected", "textarea", { required: true })], done: "Leave rejected",
    run: async (r, v, x) => { const { error } = await x.sb.from("leave_requests").update({ status: "rejected", rejection_reason: v.reason, approved_by: x.employeeId, approved_at: new Date().toISOString() }).eq("id", r.id); if (error) throw toAppError(error); } },
];
const leaveRegister = (pendingOnly: boolean): Register => ({
  kind: "register", table: "leave_requests",
  select: `*,employees!leave_requests_employee_id_fkey(${EMBED_EMP}),leave_types(name)`,
  where: pendingOnly ? (q) => q.eq("status", "pending") : undefined,
  columns: [emp(), c("type", "Leave", "text", (r) => one(r.leave_types)?.name), c("from_date", "From", "date"), c("to_date", "To", "date"), c("days_count", "Days", "number"), c("reason", "Reason"), c("status", "Status", "badge")],
  stats: [{ label: "Pending", tone: "warning", value: (r) => count(r, "status", "pending") }, { label: "Approved", tone: "success", value: (r) => count(r, "status", "approved") }, { label: "Rejected", tone: "danger", value: (r) => count(r, "status", "rejected") }, { label: "Days approved", value: (r) => sum(r.filter((x) => x.status === "approved"), "days_count") }],
  addLabel: pendingOnly ? undefined : "Add leave",
  fields: [lk("employee_id", "Employee", L.employee, { required: true, default: (x: Ctx) => x.employeeId ?? "" }), lk("leave_type_id", "Leave type", L.leaveType, { required: true }), f("from_date", "From", "date", { required: true }), f("to_date", "To", "date", { required: true }), f("is_half_day", "Half day", "bool"), f("reason", "Reason", "textarea")],
  editable: false,
  validate: (v) => (v.from_date && v.to_date && v.to_date < v.from_date ? { to_date: "The end date is before the start date" } : {}),
  prepare: (v) => ({ ...v, days_count: v.is_half_day ? 0.5 : Math.round((Date.parse(v.to_date) - Date.parse(v.from_date)) / 864e5) + 1, status: "pending" }),
  actions: leaveActions,
  emptyText: "Add leave types first, then record leave requests.",
});

// ── payroll ──────────────────────────────────────────────────────────────────
const money = (name: string, label: string) => f(name, label, "money", { default: 0 });
/** What a bank still owes on one invoice row: invoiced - received - credit notes, rounded to paise, never negative. */
const stillDue = (x: Row) => Math.max(0, Math.round((Number(x.total_amount) - Number(x.received_amount) - ((x.credit_notes ?? []) as { total_amount: number }[]).reduce((a, c) => a + Number(c.total_amount), 0)) * 100) / 100);
const generatePayslips: RowAction = {
  label: "Generate payslips", perms: ["payroll.edit"], show: (r) => ["draft", "processing"].includes(r.status),
  confirm: "Creates a payslip for every employee with a current salary structure who does not already have one in this run.", done: "Payslips generated",
  run: async (run, _v, x) => {
    const [s, have] = await Promise.all([
      x.sb.from("salary_structures").select("*").lte("effective_from", run.period_end).order("effective_from", { ascending: false }),
      x.sb.from("payslips").select("employee_id,gross_earnings,total_deductions,net_pay").eq("payroll_run_id", run.id),
    ]);
    if (s.error) throw toAppError(s.error);
    if (have.error) throw toAppError(have.error);
    const done = new Set((have.data ?? []).map((p: any) => p.employee_id));
    const rows: Row[] = [];
    for (const st of (s.data ?? []) as Row[]) {
      if (done.has(st.employee_id) || (st.effective_to && st.effective_to < run.period_start)) continue;
      done.add(st.employee_id);
      const basic = Number(st.basic ?? 0), hra = Number(st.hra ?? 0);
      const other = Number(st.conveyance ?? 0) + Number(st.special_allowance ?? 0) + Number(st.other_allowances ?? 0);
      const pf = Number(st.pf_employee ?? 0), esic = Number(st.esic_employee ?? 0), pt = Number(st.professional_tax ?? 0);
      const gross = basic + hra + other, ded = pf + esic + pt;
      const days = new Date(run.period_end).getDate() - new Date(run.period_start).getDate() + 1;
      rows.push({ payroll_run_id: run.id, employee_id: st.employee_id, days_payable: days, days_lop: 0, earnings_basic: basic, earnings_hra: hra, earnings_other: other, earnings_incentive: 0, gross_earnings: gross, deduction_pf: pf, deduction_esic: esic, deduction_pt: pt, deduction_tds: 0, deduction_other: 0, total_deductions: ded, net_pay: gross - ded });
    }
    if (!rows.length && !(have.data ?? []).length) throw toAppError(new Error("No salary structures are set up yet. Add them on the Salary structures tab."));
    if (rows.length) { const ins = await x.sb.from("payslips").insert(rows); if (ins.error) throw toAppError(ins.error); }
    const all = [...((have.data ?? []) as Row[]), ...rows];
    const up = await x.sb.from("payroll_runs").update({ status: "processing", employee_count: all.length, gross_total: sum(all, "gross_earnings"), deduction_total: sum(all, "total_deductions"), net_total: sum(all, "net_pay") }).eq("id", run.id);
    if (up.error) throw toAppError(up.error);
  },
};

// ── expenses ─────────────────────────────────────────────────────────────────
const EXPENSE_CATEGORIES = ["office_rent", "salaries", "marketing", "travel", "conveyance", "utilities", "equipment", "professional_fees", "other"];
const expenseRegister = (claims: boolean, pendingOnly = false): Register => ({
  kind: "register", table: "expenses", select: `*,org_units(name),employees(${EMBED_EMP})`, order: ["expense_date", false],
  where: (q) => { const x = q.eq("is_claim", claims); return pendingOnly ? x.eq("status", "submitted") : x; },
  columns: [c("expense_date", "Date", "date"), ...(claims ? [emp()] : [c("vendor_name", "Paid to")]), c("category", "Category", "badge"), c("description", "Description"), c("branch", "Branch", "text", (r) => one(r.org_units)?.name), c("amount", "Amount", "money"), c("status", "Status", "badge")],
  stats: [{ label: "Total", value: (r) => "₹" + sum(r, "amount").toLocaleString("en-IN") }, { label: "Awaiting approval", tone: "warning", value: (r) => count(r, "status", "submitted") }, { label: "To be paid", tone: "info", value: (r) => "₹" + sum(r.filter((x) => x.status === "approved"), "amount").toLocaleString("en-IN") }, { label: "Paid", tone: "success", value: (r) => "₹" + sum(r.filter((x) => x.status === "paid"), "amount").toLocaleString("en-IN") }],
  addLabel: pendingOnly ? undefined : claims ? "New claim" : "Record expense",
  fields: [
    ...(claims ? [lk("claimant_employee_id", "Employee", L.employee, { required: true, default: (x: Ctx) => x.employeeId ?? "" })] : [f("vendor_name", "Paid to", "text", { required: true })]),
    sel("category", "Category", EXPENSE_CATEGORIES, { required: true }), f("amount", "Amount (₹)", "money", { required: true }), f("expense_date", "Date", "date", { required: true, default: (x: Ctx) => x.today }),
    lk("org_unit_id", "Branch", L.branch), f("reference", "Bill / reference number"), f("description", "Description", "textarea", { required: true }),
  ],
  validate: (v) => (v.amount !== "" && Number(v.amount) <= 0 ? { amount: "Enter an amount greater than zero" } : {}),
  prepare: (v, x, existing) => ({ ...v, ...(existing ? {} : { company_id: x.companyId, is_claim: claims, status: "submitted" }) }),
  actions: [
    setStatus("expenses", "Approve", (_r, x) => ({ status: "approved", approved_by: x.userId, approved_at: new Date().toISOString() }), (r) => r.status === "submitted", { confirm: "Approve this amount?", done: "Approved" }),
    setStatus("expenses", "Reject", () => ({ status: "rejected" }), (r) => r.status === "submitted", { confirm: "Reject this entry?", danger: true, done: "Rejected" }),
    setStatus("expenses", "Mark paid", (_r, x) => ({ status: "paid", paid_on: x.today }), (r) => r.status === "approved", { confirm: "Mark as paid today?", done: "Marked paid" }),
  ],
});

export const OPS_SCREENS: Screen[] = [
  // ── Banks & lenders ────────────────────────────────────────────────────────
  { id: "location-master", path: "/masters/locations", label: "Location Master", section: "Banks & Lenders", order: 40, icon: "Building2", perms: BANK, writePerms: MASTERW,
    subtitle: "States, districts, cities and PIN codes used across branches, lenders and customers.",
    view: { kind: "tabs", tabs: [
      { id: "states", label: "States", view: simple("states", "state", [c("code", "Code"), c("name", "State"), c("gst_state_code", "GST code"), c("region", "Region"), c("is_active", "Active", "bool")], [f("code", "Code", "text", { required: true }), f("name", "Name", "text", { required: true }), f("gst_state_code", "GST state code", "text"), f("region", "Region"), f("is_active", "Active", "bool", { default: true })]) },
      { id: "districts", label: "Districts", view: simple("districts", "district", [c("name", "District"), c("state", "State", "text", (r) => one(r.states)?.name), c("is_active", "Active", "bool")], [lk("state_id", "State", L.state, { required: true }), f("name", "Name", "text", { required: true }), f("is_active", "Active", "bool", { default: true })], { select: "*,states(name)" }) },
      { id: "cities", label: "Cities", view: simple("cities", "city", [c("name", "City"), c("district", "District", "text", (r) => one(r.districts)?.name), c("tier", "Tier", "number"), c("is_active", "Active", "bool")], [lk("district_id", "District", L.district, { required: true }), f("name", "Name", "text", { required: true }), f("tier", "Tier (1–3)", "number"), f("is_active", "Active", "bool", { default: true })], { select: "*,districts(name)" }) },
      { id: "pincodes", label: "PIN codes", view: simple("pincodes", "PIN code", [c("pincode", "PIN"), c("area_name", "Area"), c("city", "City", "text", (r) => one(r.cities)?.name), c("is_serviceable", "Serviceable", "bool"), c("is_high_risk", "High risk", "bool")], [f("pincode", "PIN code", "text", { required: true }), f("area_name", "Area"), lk("city_id", "City", L.city, { required: true }), f("is_serviceable", "We serve this PIN", "bool", { default: true }), f("is_high_risk", "High-risk area", "bool"), f("high_risk_reason", "Why high risk", "textarea")], { select: "*,cities(name)", order: ["pincode", true], validate: (v) => (v.pincode && !/^[1-9][0-9]{5}$/.test(v.pincode) ? { pincode: "PIN is 6 digits" } : {}) }) },
    ] } },
  { id: "cross-sell-products", path: "/masters/cross-sell", label: "Cross Selling Products", section: "Banks & Lenders", order: 50, icon: "TrendingUp", perms: BANK,
    subtitle: "Which products are being offered to existing customers, and how well they convert.",
    view: { kind: "report", table: "cross_sell_opportunities", select: "id,status,products(name,product_categories(name))",
      groups: [{ id: "product", label: "Product", key: (r) => one(r.products)?.name }, { id: "category", label: "Category", key: (r) => one(one(r.products)?.product_categories)?.name }],
      metrics: [{ label: "Offers", calc: (r) => r.length }, { label: "Interested", calc: (r) => count(r, "status", "interested") }, { label: "Converted", calc: (r) => count(r, "status", "converted") }, { label: "Conversion", percent: true, calc: (r) => (r.length ? Math.round((count(r, "status", "converted") / r.length) * 100) : 0) }],
      note: "Add offers from Cross-Selling & Services under Customer Portfolio." } },
  { id: "mail-confirmation", path: "/banking/mail-confirmation", label: "Mail Confirmation", section: "Banks & Lenders", order: 60, icon: "FileCheck", perms: ["banking.view"], writePerms: ["banking.edit"],
    subtitle: "Banker's email confirmation of each disbursement, kept as evidence.", view: activityLog({ who: "mail", add: "Record confirmation mail", empty: "After a disbursement, email the banker and record it here with the reply." }) },
  { id: "lender-documents", path: "/banking/documents", label: "Bank Legal Documents", section: "Banks & Lenders", order: 70, icon: "FileText", perms: BANK, writePerms: ["banking.edit", "settings.configure"],
    subtitle: "DSA agreements, policy circulars and other documents from each lender, with expiry.",
    view: { kind: "register", table: "lender_documents", select: "*,lenders(name)",
      columns: [c("lender", "Lender", "text", (r) => one(r.lenders)?.name), c("doc_type", "Type", "badge"), c("title", "Title"), c("reference", "Reference"), c("signed_on", "Signed", "date"), c("valid_until", "Valid until", "date"), c("link_url", "Link")],
      stats: [{ label: "Documents", value: (r) => r.length }, { label: "Expiring in 60 days", tone: "warning", value: (r) => r.filter((x) => x.valid_until && x.valid_until >= new Date().toISOString().slice(0, 10) && x.valid_until <= new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10)).length }, { label: "Expired", tone: "danger", value: (r) => r.filter((x) => x.valid_until && x.valid_until < new Date().toISOString().slice(0, 10)).length }],
      addLabel: "Add document",
      fields: [lk("lender_id", "Lender", L.lender, { required: true }), sel("doc_type", "Type", ["dsa_agreement", "policy", "rate_sheet", "payout_grid", "nda", "other"], { required: true, default: "dsa_agreement" }), f("title", "Title", "text", { required: true, full: true }), f("reference", "Reference number"), f("link_url", "Link to the file (Drive, etc.)"), f("signed_on", "Signed on", "date"), f("valid_until", "Valid until", "date"), f("notes", "Notes", "textarea")],
      remove: "hard" } },

  // ── Channel partners ───────────────────────────────────────────────────────
  { id: "partner-crm", path: "/channel/relationship", label: "Partner Relationship", section: "Channel Partners Management", order: 30, icon: "HeartHandshake", perms: PART,
    subtitle: "Calls, meetings, follow-ups and engagement with each partner.", view: activityLog({ who: "partner", add: "Log contact", empty: "Record meetings and calls with partners." }) },
  { id: "partner-performance", path: "/channel/performance", label: "Partner Performance", section: "Channel Partners Management", order: 50, icon: "BarChart3", perms: PART,
    subtitle: "Referral volume, sanctions, disbursements and commission by partner.",
    view: { kind: "report", table: "partners", select: "id,full_name,business_name,tier,status,org_units(name),leads(status),applications(disbursed_amount),commission_earnings(net_amount)", where: (q) => q.is("deleted_at", null),
      groups: [{ id: "partner", label: "Partner", key: (r) => r.business_name || r.full_name }, { id: "branch", label: "Branch", key: (r) => one(r.org_units)?.name }, { id: "tier", label: "Tier", key: (r) => r.tier }],
      metrics: [{ label: "Leads", calc: (r) => r.reduce((a, x) => a + (x.leads ?? []).length, 0) }, { label: "Disbursed leads", calc: (r) => r.reduce((a, x) => a + (x.leads ?? []).filter((l: any) => ["disbursed", "closed"].includes(l.status)).length, 0) }, { label: "Disbursed amount", money: true, calc: (r) => r.reduce((a, x) => a + (x.applications ?? []).reduce((b: number, y: any) => b + Number(y.disbursed_amount ?? 0), 0), 0) }, { label: "Commission", money: true, calc: (r) => r.reduce((a, x) => a + (x.commission_earnings ?? []).reduce((b: number, y: any) => b + Number(y.net_amount ?? 0), 0), 0) }] } },
  { id: "partner-agreements", path: "/channel/agreements", label: "Agreements & Documents", section: "Channel Partners Management", order: 60, icon: "FileText", perms: PART, writePerms: ["partners.edit"],
    subtitle: "Partner agreements, signature dates and expiry.",
    view: { kind: "register", table: "partner_agreements", select: "*,partners(full_name,business_name,partner_code)",
      columns: [c("partner", "Partner", "text", (r) => partnerName(r.partners)), c("agreement_type", "Agreement", "badge"), c("version", "Version"), c("signed_on", "Signed", "date"), c("effective_from", "From", "date"), c("valid_until", "Valid until", "date"), c("status", "Status", "badge")],
      stats: [{ label: "Agreements", value: (r) => r.length }, { label: "Expiring in 60 days", tone: "warning", value: (r) => r.filter((x) => x.valid_until && x.valid_until >= new Date().toISOString().slice(0, 10) && x.valid_until <= new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10)).length }, { label: "Unsigned", tone: "danger", value: (r) => r.filter((x) => !x.signed_on).length }],
      addLabel: "Add agreement",
      fields: [lk("partner_id", "Partner", L.partner, { required: true }), sel("agreement_type", "Agreement", [["dsa", "DSA"], ["referral", "Referral"], ["nda", "NDA"], ["code_of_conduct", "Code of conduct"], ["commission_terms", "Commission terms"], ["data_privacy", "Data privacy"], ["compliance_declaration", "Compliance declaration"]], { required: true }), f("version", "Version", "text", { required: true, default: "1.0" }), f("effective_from", "Effective from", "date", { required: true }), f("signed_on", "Signed on", "date"), f("valid_until", "Valid until", "date"), sel("status", "Status", ["pending", "approved", "rejected", "on_hold"], { required: true, default: "pending" })],
      validate: (v) => (v.valid_until && v.effective_from && v.valid_until < v.effective_from ? { valid_until: "Ends before it starts" } : {}), remove: "hard" } },
  { id: "partner-support", path: "/channel/support", label: "Partner Support & Queries", section: "Channel Partners Management", order: 70, icon: "LifeBuoy", perms: ["tickets.view"],
    subtitle: "Partner requests, commission disputes and referral issues.", view: ticketRegister("partner") },

  // ── Team ───────────────────────────────────────────────────────────────────
  { id: "team-allocation", path: "/team/allocation", label: "Team Allocation", section: "Our Team Management", order: 30, icon: "Network", perms: ["employees.view", "users.view"], writePerms: ["employees.edit", "users.edit"],
    subtitle: "Assign branches, departments and reporting managers.",
    view: { kind: "register", table: "employees", select: "id,employee_code,status,org_unit_id,department_id,reporting_manager_id,users!employees_user_id_fkey(full_name),org_units!employees_org_unit_id_fkey(name),departments!employees_department_id_fkey(name),designations(name)", where: (q) => q.is("deleted_at", null), order: ["employee_code", true],
      columns: [c("employee_code", "Code"), c("name", "Employee", "text", (r) => one(r.users)?.full_name), c("designation", "Designation", "text", (r) => one(r.designations)?.name), c("department", "Department", "text", (r) => one(r.departments)?.name), c("branch", "Branch", "text", (r) => one(r.org_units)?.name), c("manager", "Reporting manager set", "bool", (r) => !!r.reporting_manager_id)],
      stats: [{ label: "People", value: (r) => r.length }, { label: "No branch", tone: "danger", value: (r) => r.filter((x) => !x.org_unit_id).length }, { label: "No manager", tone: "warning", value: (r) => r.filter((x) => !x.reporting_manager_id).length }],
      tabs: [{ id: "all", label: "Everyone" }, { id: "unallocated", label: "Needs allocation", filter: (r) => !r.org_unit_id || !r.reporting_manager_id }],
      fields: [lk("org_unit_id", "Branch / office", L.branch), lk("department_id", "Department", L.department), lk("reporting_manager_id", "Reporting manager", L.employee)],
      validate: (v, row) => (row && v.reporting_manager_id === row.id ? { reporting_manager_id: "A person can't report to themselves" } : {}) } },

  // ── HR ─────────────────────────────────────────────────────────────────────
  { id: "attendance", path: "/hr/attendance", label: "Attendance & Shifts", section: "Human Resources Management", order: 20, icon: "Hourglass", perms: ["hr.view", "attendance.view"], writePerms: ["hr.edit", "attendance.edit"], createPerms: ["hr.edit", "attendance.edit", "hr.create"],
    subtitle: "Daily attendance, check-in and out, working hours and corrections.",
    view: { kind: "register", table: "attendance", select: `*,employees!attendance_employee_id_fkey(${EMBED_EMP})`, order: ["attendance_date", false],
      columns: [c("attendance_date", "Date", "date"), emp(), c("status", "Status", "badge"), c("check_in_at", "In", "datetime"), c("check_out_at", "Out", "datetime"), c("hours", "Hours", "number", (r) => (r.worked_minutes != null ? Math.round(r.worked_minutes / 6) / 10 : null)), c("source", "Source", "badge")],
      stats: [{ label: "Present today", tone: "success", value: (r) => r.filter((x) => x.attendance_date === new Date().toISOString().slice(0, 10) && ["present", "work_from_home", "on_duty", "half_day"].includes(x.status)).length }, { label: "Absent today", tone: "danger", value: (r) => r.filter((x) => x.attendance_date === new Date().toISOString().slice(0, 10) && x.status === "absent").length }, { label: "On leave today", tone: "warning", value: (r) => r.filter((x) => x.attendance_date === new Date().toISOString().slice(0, 10) && x.status === "leave").length }, { label: "Entries this month", value: (r) => r.filter((x) => thisMonth(x.attendance_date)).length }],
      addLabel: "Mark attendance",
      fields: [lk("employee_id", "Employee", L.employee, { required: true }), f("attendance_date", "Date", "date", { required: true, default: (x: Ctx) => x.today }), sel("status", "Status", ["present", "absent", "half_day", "leave", "weekly_off", "holiday", "work_from_home", "on_duty"], { required: true, default: "present" }), f("check_in_at", "Check in", "datetime"), f("check_out_at", "Check out", "datetime"), f("regularisation_reason", "Reason for correction", "textarea")],
      validate: (v) => (v.check_in_at && v.check_out_at && v.check_out_at < v.check_in_at ? { check_out_at: "Check-out is before check-in" } : {}),
      prepare: (v, _x, existing) => ({ ...v, worked_minutes: v.check_in_at && v.check_out_at ? Math.round((Date.parse(v.check_out_at) - Date.parse(v.check_in_at)) / 60000) : null, ...(existing ? { is_regularised: true } : { source: "manual" }) }),
      remove: "hard" } },
  { id: "leave", path: "/hr/leave", label: "Leave Management", section: "Human Resources Management", order: 30, icon: "FileClock", perms: ["hr.view", "leave.view"], writePerms: HRW, createPerms: HRC,
    subtitle: "Leave requests, balances and leave types.",
    view: { kind: "tabs", tabs: [
      { id: "requests", label: "Requests", view: leaveRegister(false) },
      { id: "balances", label: "Balances", view: { kind: "register", table: "leave_balances", select: `*,employees(${EMBED_EMP}),leave_types(name)`, order: ["financial_year", false],
        columns: [emp(), c("type", "Leave", "text", (r) => one(r.leave_types)?.name), c("financial_year", "Year"), c("entitled_days", "Entitled", "number"), c("availed_days", "Used", "number"), c("left", "Left", "number", (r) => Number(r.entitled_days ?? 0) + Number(r.carried_forward_days ?? 0) - Number(r.availed_days ?? 0) - Number(r.encashed_days ?? 0))],
        addLabel: "Set balance", fields: [lk("employee_id", "Employee", L.employee, { required: true }), lk("leave_type_id", "Leave type", L.leaveType, { required: true }), f("financial_year", "Financial year", "text", { required: true, default: "2026-27" }), f("entitled_days", "Entitled days", "number", { required: true }), f("availed_days", "Used", "number", { default: 0 }), f("carried_forward_days", "Carried forward", "number", { default: 0 })] } },
      { id: "types", label: "Leave types", view: simple("leave_types", "leave type", [c("code", "Code"), c("name", "Name"), c("annual_quota_days", "Days a year", "number"), c("is_paid", "Paid", "bool"), c("carry_forward", "Carries forward", "bool"), c("is_active", "Active", "bool")], [f("code", "Code", "text", { required: true }), f("name", "Name", "text", { required: true }), f("annual_quota_days", "Days a year", "number", { required: true }), f("is_paid", "Paid leave", "bool", { default: true }), f("carry_forward", "Carry unused days forward", "bool"), f("is_active", "Active", "bool", { default: true })], { prepare: (v, x, e) => ({ ...v, ...(e ? {} : { company_id: x.companyId }) }) }) },
    ] } },
  { id: "payroll", path: "/hr/payroll", label: "Payroll & Salary", section: "Human Resources Management", order: 40, icon: "Banknote", perms: ["payroll.view"], writePerms: ["payroll.edit"], legacyWritePerms: HRW, createPerms: ["payroll.edit"],
    subtitle: "Salary structures, monthly payroll runs and payslips.",
    view: { kind: "tabs", tabs: [
      { id: "structures", label: "Salary structures", view: { kind: "register", table: "salary_structures", select: `*,employees!salary_structures_employee_id_fkey(${EMBED_EMP})`, order: ["effective_from", false],
        columns: [emp(), c("effective_from", "From", "date"), c("annual_ctc", "Annual CTC", "money"), c("basic", "Basic / month", "money"), c("hra", "HRA", "money"), c("pf_employee", "PF", "money"), c("effective_to", "Until", "date")],
        addLabel: "Add salary structure",
        fields: [lk("employee_id", "Employee", L.employee, { required: true }), f("effective_from", "Effective from", "date", { required: true }), f("annual_ctc", "Annual CTC (₹)", "money", { required: true }), money("basic", "Basic per month"), money("hra", "HRA per month"), money("conveyance", "Conveyance per month"), money("special_allowance", "Special allowance"), money("other_allowances", "Other allowances"), money("pf_employee", "PF — employee"), money("pf_employer", "PF — employer"), money("esic_employee", "ESIC — employee"), money("esic_employer", "ESIC — employer"), money("professional_tax", "Professional tax"), f("effective_to", "Effective until", "date")] } },
      { id: "runs", label: "Payroll runs", view: { kind: "register", table: "payroll_runs", order: ["period_start", false],
        columns: [c("period", "Period"), c("period_start", "From", "date"), c("period_end", "To", "date"), c("employee_count", "People", "number"), c("gross_total", "Gross", "money"), c("deduction_total", "Deductions", "money"), c("net_total", "Net pay", "money"), c("status", "Status", "badge")],
        addLabel: "New payroll run", editable: false,
        fields: [f("period", "Period name", "text", { required: true, placeholder: "2026-12" }), f("period_start", "From", "date", { required: true }), f("period_end", "To", "date", { required: true })],
        validate: (v) => (v.period_start && v.period_end && v.period_end < v.period_start ? { period_end: "Ends before it starts" } : {}),
        prepare: (v, x) => ({ ...v, company_id: x.companyId, status: "draft" }),
        actions: [generatePayslips,
          setStatus("payroll_runs", "Approve", (_r, x) => ({ status: "approved", approved_by: x.employeeId, approved_at: new Date().toISOString() }), (r) => r.status === "processing", { confirm: "Approve this payroll for payment?", perms: ["payroll.approve"] }),
          setStatus("payroll_runs", "Mark paid", (_r, x) => ({ status: "paid", paid_on: x.today }), (r) => r.status === "approved", { confirm: "Mark salaries as paid today?", perms: ["payroll.edit"] })] } },
      { id: "payslips", label: "Payslips", view: { kind: "register", table: "payslips", select: `*,employees(${EMBED_EMP}),payroll_runs(period)`,
        columns: [c("period", "Period", "text", (r) => one(r.payroll_runs)?.period), emp(), c("days_payable", "Days", "number"), c("gross_earnings", "Gross", "money"), c("total_deductions", "Deductions", "money"), c("net_pay", "Net pay", "money")] } },
    ] } },
  { id: "performance-reviews", path: "/hr/performance", label: "Performance Management", section: "Human Resources Management", order: 50, icon: "Crosshair", perms: HR, writePerms: HRW, createPerms: HRC,
    subtitle: "KPI scores, appraisals, manager feedback and improvement plans.",
    view: { kind: "register", table: "performance_reviews", select: `*,employees!performance_reviews_employee_id_fkey(${EMBED_EMP})`,
      columns: [emp(), c("period", "Period"), c("kpi_score", "KPI score", "number"), c("behavioural_score", "Behaviour", "number"), c("overall_rating", "Rating (1–5)", "number"), c("improvements", "To improve"), c("status", "Status", "badge")],
      stats: [{ label: "Reviews", value: (r) => r.length }, { label: "Average rating", tone: "success", value: (r) => { const x = r.filter((y) => y.overall_rating); return x.length ? (sum(x, "overall_rating") / x.length).toFixed(1) : "—"; } }, { label: "Draft", tone: "warning", value: (r) => count(r, "status", "draft") }],
      addLabel: "New review",
      fields: [lk("employee_id", "Employee", L.employee, { required: true }), lk("reviewer_id", "Reviewer", L.employee, { default: (x: Ctx) => x.employeeId ?? "" }), f("period", "Period", "text", { required: true, placeholder: "FY 2026-27 Q3" }), sel("status", "Status", ["draft", "submitted", "reviewed", "acknowledged", "closed"], { required: true, default: "draft" }), f("kpi_score", "KPI score (0–100)", "number"), f("behavioural_score", "Behaviour score", "number"), sel("overall_rating", "Overall rating", ["1", "2", "3", "4", "5"]), f("strengths", "Strengths", "textarea"), f("improvements", "To improve", "textarea")],
      validate: (v) => (v.kpi_score !== "" && Number(v.kpi_score) > 100 ? { kpi_score: "0 to 100" } : {}),
      prepare: (v) => ({ ...v, overall_rating: v.overall_rating ? Number(v.overall_rating) : null }), remove: "hard" } },
  { id: "training", path: "/hr/training", label: "Training & Development", section: "Human Resources Management", order: 60, icon: "BookOpen", perms: HR, writePerms: HRW, createPerms: HRC,
    subtitle: "Training programmes, assignments, scores and certificates.",
    view: { kind: "tabs", tabs: [
      { id: "assignments", label: "Assignments", view: { kind: "register", table: "employee_trainings", select: `*,employees(${EMBED_EMP}),training_programs(name)`,
        columns: [emp(), c("program", "Programme", "text", (r) => one(r.training_programs)?.name), c("assigned_on", "Assigned", "date"), c("completed_on", "Completed", "date"), c("score", "Score", "number"), c("certification_level", "Certificate", "badge"), c("status", "Status", "badge")],
        stats: [{ label: "Assigned", value: (r) => r.length }, { label: "Completed", tone: "success", value: (r) => count(r, "status", "completed") }, { label: "Pending", tone: "warning", value: (r) => count(r, "status", "assigned", "in_progress") }],
        addLabel: "Assign training",
        fields: [lk("employee_id", "Employee", L.employee, { required: true }), lk("training_program_id", "Programme", L.training, { required: true }), sel("status", "Status", ["assigned", "in_progress", "completed", "expired", "failed"], { required: true, default: "assigned" }), f("assigned_on", "Assigned on", "date", { default: (x: Ctx) => x.today }), f("completed_on", "Completed on", "date"), f("score", "Score", "number"), sel("certification_level", "Certificate level", ["bronze", "silver", "gold", "platinum"])], remove: "hard" } },
      { id: "programs", label: "Programmes", view: simple("training_programs", "programme", [c("code", "Code"), c("name", "Programme"), c("is_mandatory", "Mandatory", "bool"), c("validity_months", "Valid (months)", "number"), c("is_active", "Active", "bool")], [f("code", "Code", "text", { required: true }), f("name", "Name", "text", { required: true }), f("validity_months", "Valid for (months)", "number"), f("is_mandatory", "Mandatory for staff", "bool"), f("is_active", "Active", "bool", { default: true }), f("description", "Description", "textarea")], { prepare: (v, x, e) => ({ ...v, ...(e ? {} : { company_id: x.companyId }) }) }) },
    ] } },
  { id: "hr-documents", path: "/hr/documents", label: "Employee & Partner Documents", section: "Human Resources Management", order: 70, icon: "FileCheck", perms: ["documents.view"],
    subtitle: "Agreements, certificates and records filed against employees and partners.",
    view: { kind: "register", table: "documents", select: `id,title,file_name,status,bucket,object_path,expires_on,created_at,document_types(name),employees!documents_employee_id_fkey(${EMBED_EMP}),partners!documents_partner_id_fkey(full_name,business_name)`, where: (q) => q.is("deleted_at", null).or("employee_id.not.is.null,partner_id.not.is.null"),
      columns: [c("who", "Belongs to", "text", (r) => empName(r.employees) ?? partnerName(r.partners)), c("type", "Document", "text", (r) => one(r.document_types)?.name), c("title", "Title"), c("file_name", "File"), c("expires_on", "Expires", "date"), c("status", "Status", "badge"), c("created_at", "Added", "date")],
      actions: [{ label: "Open", run: async (r, _v, x) => { const { data, error } = await x.sb.storage.from(r.bucket).createSignedUrl(r.object_path, 120); if (error) throw toAppError(error); window.open(data.signedUrl, "_blank", "noopener"); }, done: "Opened in a new tab" }],
      note: "Documents are uploaded from Eligibility & Documents and from the partner's own application. They are listed here by owner with their expiry.",
      emptyText: "Documents filed against an employee or partner appear here." } },
  { id: "hr-structure", path: "/hr/structure", label: "Department & Reporting Structure", section: "Human Resources Management", order: 80, icon: "Network", perms: ["departments.view", "hr.view"], writePerms: ["settings.configure", "departments.edit"], legacyWritePerms: ADMIN, createPerms: ["settings.configure", "departments.create"], removePerms: ["settings.configure", "departments.delete"],
    subtitle: "Departments, their heads and the designations in each.",
    view: { kind: "tabs", tabs: [
      { id: "departments", label: "Departments", view: simple("departments", "department", [c("code", "Code"), c("name", "Department"), c("head", "Head", "text", (r) => empName(r.employees)), c("is_active", "Active", "bool")], [f("code", "Code", "text", { required: true }), f("name", "Name", "text", { required: true }), lk("head_employee_id", "Department head", L.employee), f("is_active", "Active", "bool", { default: true }), f("description", "Description", "textarea")], { remove: "soft", removeNeedsWiring: true, select: `*,employees!fk_departments_head_employee(${EMBED_EMP})`, where: (q) => q.is("deleted_at", null), prepare: (v, x, e) => ({ ...v, ...(e ? {} : { company_id: x.companyId }) }) }) },
      { id: "designations", label: "Designations", view: simple("designations", "designation", [c("code", "Code"), c("name", "Designation"), c("department", "Department", "text", (r) => { const d = one(r.departments); return d ? `${d.name}${d.deleted_at ? " (removed)" : ""}` : null; }), c("slab", "Salary slab (per month)", "text", (r) => designationSlab(r) || null), c("is_active", "Active", "bool")], [f("code", "Code", "text", { required: true }), f("name", "Name", "text", { required: true }), lk("department_id", "Department", L.department, { required: true }), f("salary_min", "Salary slab — minimum (₹ per month)", "money"), f("salary_max", "Salary slab — maximum (₹ per month)", "money"), f("is_active", "Active", "bool", { default: true })], {
        validate: (v) => (v.salary_min !== "" && v.salary_min != null && v.salary_max !== "" && v.salary_max != null && Number(v.salary_max) < Number(v.salary_min) ? { salary_max: "The maximum cannot be less than the minimum" } : {}),
        remove: "soft", removeNeedsWiring: true, select: "*,departments(name,deleted_at)", where: (q) => q.is("deleted_at", null), prepare: (v, x, e) => ({ ...v, ...(e ? {} : { company_id: x.companyId }) }),
        // One tab per department (with how many designations it has). A department that was removed but still owns designations is marked.
        groupTabs: {
          allLabel: "All departments", label: "Filter by department",
          of: (r) => { const d = one(r.departments); return r.department_id ? { id: String(r.department_id), label: d ? `${d.name}${d.deleted_at ? " (removed)" : ""}` : "Unknown department" } : null; },
          extra: L.department, defaultField: "department_id",
        },
      }) },
    ] } },
  { id: "grievances", path: "/hr/grievances", label: "Employee Requests & Grievances", section: "Human Resources Management", order: 90, icon: "LifeBuoy", perms: ["tickets.view"],
    subtitle: "HR queries, letter requests, complaints and workplace concerns.", view: ticketRegister("staff") },
  { id: "exits", path: "/hr/exits", label: "Exit & Separation", section: "Human Resources Management", order: 100, icon: "ArrowLeftRight", perms: HR, writePerms: HRW, createPerms: HRC,
    subtitle: "Resignation, notice, clearances and full-and-final settlement.",
    view: { kind: "register", table: "employee_exits", select: `*,employees(${EMBED_EMP})`,
      columns: [emp(), c("exit_type", "Type", "badge"), c("resignation_date", "Resigned", "date"), c("last_working_date", "Last day", "date"), c("clear", "Clearances done", "text", (r) => `${[r.manager_cleared, r.hr_cleared, r.finance_cleared, r.it_access_revoked, r.assets_returned].filter(Boolean).length} of 5`), c("full_final_amount", "Final settlement", "money"), c("full_final_paid_on", "Paid on", "date")],
      stats: [{ label: "Exits", value: (r) => r.length }, { label: "Clearance pending", tone: "warning", value: (r) => r.filter((x) => !(x.manager_cleared && x.hr_cleared && x.finance_cleared && x.it_access_revoked && x.assets_returned)).length }, { label: "Settlement unpaid", tone: "danger", value: (r) => r.filter((x) => !x.full_final_paid_on).length }],
      addLabel: "Start exit",
      fields: [lk("employee_id", "Employee", L.employee, { required: true }), sel("exit_type", "Type", ["resignation", "retirement", "termination", "end_of_contract", "absconded"], { required: true, default: "resignation" }), f("resignation_date", "Resignation date", "date"), f("notice_period_days", "Notice (days)", "number", { default: 30 }), f("last_working_date", "Last working day", "date"), f("full_final_amount", "Full & final amount (₹)", "money"), f("manager_cleared", "Manager clearance", "bool"), f("hr_cleared", "HR clearance", "bool"), f("finance_cleared", "Finance clearance", "bool"), f("it_access_revoked", "IT access removed", "bool"), f("assets_returned", "Company assets returned", "bool"), f("full_final_paid_on", "Settlement paid on", "date"), f("reason", "Reason", "textarea")],
      validate: (v) => (v.resignation_date && v.last_working_date && v.last_working_date < v.resignation_date ? { last_working_date: "Before the resignation date" } : {}) } },
  { id: "hr-reports", path: "/hr/reports", label: "HR Reports", section: "Human Resources Management", order: 110, icon: "BarChart3", perms: HR,
    subtitle: "Headcount, joiners and leavers by department, branch and type.",
    view: { kind: "report", table: "employees", select: "id,status,employment_type,joined_on,exit_date,departments!employees_department_id_fkey(name),org_units!employees_org_unit_id_fkey(name),designations(name)", where: (q) => q.is("deleted_at", null),
      groups: [{ id: "department", label: "Department", key: (r) => one(r.departments)?.name }, { id: "branch", label: "Branch", key: (r) => one(r.org_units)?.name }, { id: "designation", label: "Designation", key: (r) => one(r.designations)?.name }, { id: "type", label: "Employment type", key: (r) => r.employment_type }],
      metrics: [{ label: "Headcount", calc: (r) => r.filter((x) => ["joined", "probation", "confirmed", "on_notice"].includes(x.status)).length }, { label: "On probation", calc: (r) => count(r, "status", "probation") }, { label: "Joined this year", calc: (r) => r.filter((x) => String(x.joined_on ?? "").startsWith(String(new Date().getFullYear()))).length }, { label: "Left", calc: (r) => count(r, "status", "exited", "terminated", "absconded") }] } },
  { id: "hr-approvals", path: "/hr/approvals", label: "HR Approvals", section: "Human Resources Management", order: 120, icon: "ListChecks", perms: HR, writePerms: ["hr.edit", "hr.approve"], legacyWritePerms: HRW, createPerms: HRC,
    subtitle: "Requests waiting for a decision.",
    view: { kind: "tabs", tabs: [
      { id: "leave", label: "Leave", view: leaveRegister(true) },
      { id: "transfers", label: "Transfers & promotions", view: { kind: "register", table: "employee_transfers", select: `*,employees!employee_transfers_employee_id_fkey(${EMBED_EMP}),to_unit:org_units!employee_transfers_to_org_unit_id_fkey(name)`,
        columns: [emp(), c("transfer_type", "Type", "badge"), c("to", "Moving to", "text", (r) => one(r.to_unit)?.name), c("effective_from", "From", "date"), c("reason", "Reason"), c("status", "Status", "badge")],
        addLabel: "Propose transfer", editable: false,
        fields: [lk("employee_id", "Employee", L.employee, { required: true }), sel("transfer_type", "Type", ["transfer", "promotion", "demotion", "department_change"], { required: true, default: "transfer" }), lk("to_org_unit_id", "New branch", L.branch), lk("to_department_id", "New department", L.department), lk("to_manager_id", "New manager", L.employee), f("effective_from", "Effective from", "date", { required: true }), f("reason", "Reason", "textarea", { required: true })],
        prepare: (v) => ({ ...v, status: "pending" }),
        actions: [
          { label: "Approve", perms: ["hr.edit", "hr.approve"], show: (r) => r.status === "pending", confirm: "Approve and move the employee now?", done: "Approved and applied",
            run: async (r, _v, x) => {
              const patch: Row = {}; if (r.to_org_unit_id) patch.org_unit_id = r.to_org_unit_id; if (r.to_department_id) patch.department_id = r.to_department_id; if (r.to_manager_id) patch.reporting_manager_id = r.to_manager_id;
              if (Object.keys(patch).length) { const e = await x.sb.from("employees").update(patch).eq("id", r.employee_id); if (e.error) throw toAppError(e.error); }
              const { error } = await x.sb.from("employee_transfers").update({ status: "approved", approved_by: x.employeeId, approved_at: new Date().toISOString() }).eq("id", r.id); if (error) throw toAppError(error);
            } },
          setStatus("employee_transfers", "Reject", () => ({ status: "rejected" }), (r) => r.status === "pending", { confirm: "Reject this request?", danger: true, perms: ["hr.edit", "hr.approve"] }),
        ] } },
      { id: "claims", label: "Expense claims", view: expenseRegister(true, true) },
    ] } },

  // ── Finance ────────────────────────────────────────────────────────────────
  { id: "expenses", path: "/finance/expenses", label: "Expense Management", section: "Financial Management", order: 30, icon: "Receipt", perms: FIN, writePerms: FINW,
    subtitle: "Rent, salaries, marketing, travel, utilities and other operating expenses.", view: expenseRegister(false) },
  { id: "bank-cash", path: "/finance/bank-cash", label: "Bank & Cash Management", section: "Financial Management", order: 60, icon: "Wallet", perms: FIN, writePerms: FINW,
    subtitle: "Company bank accounts and money received from lenders.",
    view: { kind: "tabs", tabs: [
      { id: "accounts", label: "Company accounts", view: { kind: "register", table: "company_bank_accounts", order: ["account_name", true], where: (q) => q.is("deleted_at", null),
        columns: [c("account_name", "Account"), c("bank_name", "Bank"), c("branch_name", "Branch"), c("account_number", "Number", "text", (r) => "•••• " + String(r.account_number).slice(-4)), c("ifsc_code", "IFSC"), c("purpose", "Used for", "badge"), c("is_primary", "Primary", "bool"), c("is_active", "Active", "bool")],
        addLabel: "Add bank account",
        fields: [f("account_name", "Account name", "text", { required: true }), f("bank_name", "Bank", "text", { required: true }), f("branch_name", "Branch"), f("account_number", "Account number", "text", { required: true }), f("ifsc_code", "IFSC", "text", { required: true, placeholder: "HDFC0001234" }), sel("purpose", "Used for", ["current", "collection", "payout", "escrow"], { required: true, default: "current" }), f("is_primary", "Primary account", "bool"), f("is_active", "Active", "bool", { default: true })],
        validate: (v) => ({ ...(v.ifsc_code && !/^[A-Za-z]{4}0[A-Za-z0-9]{6}$/.test(v.ifsc_code) ? { ifsc_code: "IFSC is 11 characters, like HDFC0001234" } : {}), ...(v.account_number && !/^[0-9]{6,20}$/.test(v.account_number) ? { account_number: "6 to 20 digits" } : {}) }),
        prepare: (v, x, e) => ({ ...v, ifsc_code: String(v.ifsc_code).toUpperCase(), ...(e ? {} : { company_id: x.companyId }) }) } },
      { id: "receipts", label: "Money received", view: { kind: "register", table: "lender_receipts", select: "*,lenders(name)", order: ["received_on", false], where: (q) => q.is("deleted_at", null),
        columns: [c("received_on", "Date", "date"), c("lender", "Lender", "text", (r) => one(r.lenders)?.name), c("receipt_reference", "Reference"), c("payment_method", "Method", "badge"), c("amount", "Amount", "money"), c("unallocated_amount", "Not yet matched", "money"), c("is_reconciled", "Matched", "bool")],
        stats: [{ label: "Received", value: (r) => "₹" + sum(r, "amount").toLocaleString("en-IN") }, { label: "Not yet matched", tone: "warning", value: (r) => "₹" + sum(r, "unallocated_amount").toLocaleString("en-IN") }],
        note: "Payments are recorded from an invoice (Invoices → open invoice → Record payment)." } },
    ] } },
  { id: "branch-financials", path: "/finance/branches", label: "Branch Financials", section: "Financial Management", order: 70, icon: "Building2", perms: FIN,
    subtitle: "Business and expenses by branch.",
    view: { kind: "report", table: "org_units", select: "id,name,unit_type,applications(requested_amount,disbursed_amount),expenses(amount,status)", where: (q) => q.is("deleted_at", null),
      groups: [{ id: "branch", label: "Branch / office", key: (r) => r.name }, { id: "type", label: "Unit type", key: (r) => r.unit_type }],
      metrics: [{ label: "Disbursed", money: true, calc: (r) => r.reduce((a, x) => a + (x.applications ?? []).reduce((b: number, y: any) => b + Number(y.disbursed_amount ?? 0), 0), 0) }, { label: "Applications", calc: (r) => r.reduce((a, x) => a + (x.applications ?? []).length, 0) }, { label: "Expenses", money: true, calc: (r) => r.reduce((a, x) => a + (x.expenses ?? []).filter((e: any) => e.status !== "rejected").reduce((b: number, y: any) => b + Number(y.amount), 0), 0) }, { label: "Requested", money: true, calc: (r) => r.reduce((a, x) => a + (x.applications ?? []).reduce((b: number, y: any) => b + Number(y.requested_amount ?? 0), 0), 0) }] } },
  { id: "claims", path: "/finance/claims", label: "Employee Claims & Reimbursements", section: "Financial Management", order: 80, icon: "PiggyBank", perms: ["financials.view", "dashboard.view"],
    subtitle: "Travel, conveyance and business expense claims.", view: expenseRegister(true) },
  { id: "receivables", path: "/finance/receivables", label: "Receivables & Payables", section: "Financial Management", order: 90, icon: "Calculator", perms: FIN,
    subtitle: "What lenders owe Borofirst and what Borofirst owes partners, staff and vendors.",
    view: { kind: "tabs", tabs: [
      { id: "receivable", label: "Receivable from lenders", view: { kind: "report", table: "invoices", select: "id,total_amount,received_amount,due_date,status,lenders(name),credit_notes(total_amount)", where: (q) => q.is("deleted_at", null).not("status", "in", "(cancelled,draft,written_off)"),
        groups: [{ id: "lender", label: "Lender", key: (r) => one(r.lenders)?.name }, { id: "status", label: "Status", key: (r) => r.status }],
        // Still due = invoiced - received (TDS the bank kept included) - credit notes, never below zero per invoice.
        metrics: [{ label: "Outstanding", money: true, calc: (r) => r.reduce((a, x) => a + stillDue(x), 0) }, { label: "Invoiced", money: true, calc: (r) => sum(r, "total_amount") }, { label: "Received", money: true, calc: (r) => sum(r, "received_amount") }, { label: "Overdue", money: true, calc: (r) => r.filter((x) => x.due_date && x.due_date < new Date().toISOString().slice(0, 10)).reduce((a, x) => a + stillDue(x), 0) }] } },
      { id: "payable", label: "Payable", view: { kind: "report", table: "payouts", select: "id,net_amount,status,beneficiary_type,partners(full_name,business_name)", where: (q) => q.is("deleted_at", null).not("status", "in", "(cancelled,completed)"),
        groups: [{ id: "type", label: "Beneficiary type", key: (r) => r.beneficiary_type }, { id: "partner", label: "Partner", key: (r) => partnerName(r.partners) }, { id: "status", label: "Status", key: (r) => r.status }],
        metrics: [{ label: "Amount payable", money: true, calc: (r) => sum(r, "net_amount") }, { label: "Payouts", calc: (r) => r.length }] } },
    ] } },

  // ── Administration ─────────────────────────────────────────────────────────
  { id: "templates", path: "/admin/templates", label: "Notifications & Templates", section: "Administrations", order: 60, icon: "Bell", perms: ADMIN,
    subtitle: "Email, SMS, WhatsApp and in-app message templates.",
    view: { kind: "register", table: "notification_templates", order: ["name", true],
      columns: [c("code", "Code"), c("name", "Name"), c("channel", "Channel", "badge"), c("event_key", "Sent when"), c("audience", "To", "badge"), c("subject_template", "Subject"), c("is_active", "Active", "bool")],
      stats: [{ label: "Templates", value: (r) => r.length }, { label: "Active", tone: "success", value: active }],
      addLabel: "New template",
      fields: [f("code", "Code", "text", { required: true }), f("name", "Name", "text", { required: true }), sel("channel", "Channel", ["in_app", "email", "sms", "whatsapp", "push"], { required: true, default: "email" }), sel("audience", "To", ["employee", "partner", "customer"]), f("event_key", "Event", "text", { required: true, placeholder: "application.sanctioned" }), f("subject_template", "Subject"), f("body_template", "Message", "textarea", { required: true, hint: "Use {{name}}, {{application_number}} and similar placeholders" }), f("is_active", "Active", "bool", { default: true })],
      prepare: (v, x, e) => ({ ...v, ...(e ? {} : { company_id: x.companyId }) }),
      note: "Messages are delivered once an email / SMS / WhatsApp provider is connected (Integrations)." } },
  { id: "backup", path: "/admin/backup", label: "Backup & Data", section: "Administrations", order: 70, icon: "History", perms: ADMIN,
    subtitle: "Download your records as spreadsheet files.", view: { kind: "custom", component: BackupExport } },
  { id: "integrations", path: "/admin/integrations", label: "Integrations & API", section: "Administrations", order: 80, icon: "GitMerge", perms: ["settings.configure", "integrations.view", "integrations.configure"], writePerms: ["settings.configure", "integrations.configure"],
    subtitle: "Email, SMS, e-sign, KYC, bureau and other connected services.",
    view: { kind: "register", table: "integrations", order: ["display_name", true],
      columns: [c("display_name", "Service"), c("category", "Category", "badge"), c("provider", "Provider"), c("environment", "Environment", "badge"), c("base_url", "Address"), c("is_enabled", "Enabled", "bool")],
      stats: [{ label: "Configured", value: (r) => r.length }, { label: "Enabled", tone: "success", value: (r) => r.filter((x) => x.is_enabled).length }],
      addLabel: "Add integration",
      fields: [f("display_name", "Name", "text", { required: true }), sel("category", "Category", ["email", "sms", "whatsapp", "esign", "kyc_pan", "kyc_aadhaar", "ckyc", "credit_bureau", "bank_verification", "ocr", "payment", "payout", "maps", "lender_api", "other"], { required: true }), f("provider", "Provider", "text", { required: true }), sel("environment", "Environment", ["sandbox", "uat", "production"], { required: true, default: "sandbox" }), f("base_url", "API address"), f("credential_ref", "Secret name", "text", { hint: "The NAME of the secret in the server — never paste a key here" }), f("is_enabled", "Enabled", "bool")],
      prepare: (v, x, e) => ({ ...v, ...(e ? {} : { company_id: x.companyId }) }),
      note: "Saving here records the settings. Connecting a provider still needs its secret set on the server." } },
];
