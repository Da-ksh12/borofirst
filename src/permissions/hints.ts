/**
 * What every permission means, in words an administrator can use when building a role.
 *
 *   short — three or four words, shown next to the tick box in Roles & Permissions
 *   long  — the exact meaning, shown when you hover or tap the short line
 *
 * One entry per permission in the database. Keep these two lines honest: they describe what the
 * software really checks (see database/migrations/0092_every_permission_works.sql).
 */
export const PERMISSION_HINTS: Record<string, [short: string, long: string]> = {
  // ── activities ──────────────────────────────────────────────────────────────
  "activities.view": ["See everyone's call logs", "Read the communication log of the whole company, not only your own and your team's entries."],
  "activities.create": ["Log calls and meetings", "Add a call, meeting or e-mail entry in the customer, partner, bank and mail-confirmation logs."],

  // ── analytics ───────────────────────────────────────────────────────────────
  "analytics.view": ["Open Analytics page", "Opens the Analytics page: lead, user, finance, credit and banking trends on one page."],
  "analytics.export": ["Download analytics figures", "Shows the Export button on Analytics and on the dashboards."],

  // ── applications ────────────────────────────────────────────────────────────
  "applications.view": ["See loan files", "Opens every loan-file screen (Loan Applications, Login desk, Loan Processing, Branch Operations). Which files appear depends on the role's data scope."],
  "applications.create": ["Start loan from lead", "Turn a lead into a loan application (New Application, Convert to application)."],
  "applications.edit": ["Work on loan files", "Change a loan file: checklist, queries, bank logins, reviews, sanctions, disbursements, and the steps Register customer, Request documents, Send to Credit, Customer accepted, Process commission, Hand over, Close case."],
  "applications.delete": ["Cancel loan files", "Cancel a loan application (note compulsory)."],
  "applications.assign": ["Allocate files to staff", "Opens Lead Assignment and allows assigning a loan file to an RM."],
  "applications.export": ["Download file lists", "Shows the Export button on loan-file, login, bank and credit lists."],

  // ── attendance ──────────────────────────────────────────────────────────────
  "attendance.view": ["See staff attendance", "Opens Attendance & Shifts and reads everyone's attendance."],
  "attendance.edit": ["Mark and fix attendance", "Mark attendance and correct check-in / check-out times."],

  // ── audit_logs ──────────────────────────────────────────────────────────────
  "audit_logs.view": ["Open activity log", "Opens Activity & Audit Logs. Alone it shows only events the person is already allowed to see."],
  "audit_logs.audit_view": ["Read full audit trail", "Opens Activity & Audit Logs and reads the complete trail of who did what, anywhere. Read-only."],
  "audit_logs.export": ["Download audit trail", "Shows the Export button on Activity & Audit Logs."],

  // ── banking ─────────────────────────────────────────────────────────────────
  "banking.view": ["See the bank desk", "Opens the banking screens (Lender Tracking, Eligible Files, Approval Workflow, Disbursement, Banker Coordination, Login Link & Access, Bank Master and related lists)."],
  "banking.edit": ["Work files at banks", "Log files in at lenders, handle lender queries, select a lender, record disbursement tranches, edit lenders, contacts and bank checks."],
  "banking.approve": ["Record bank sanction", "Record the lender's sanction (the step Sanction received)."],

  // ── commissions ─────────────────────────────────────────────────────────────
  "commissions.view": ["See partner commissions", "Opens Commission Management and reads earnings and revenue-share distributions."],
  "commissions.create": ["Calculate commissions", "Run the commission calculation for disbursed files."],
  "commissions.edit": ["Change commission rows", "Change commission earning rows directly."],
  "commissions.approve": ["Approve commissions", "Approve, adjust or reverse a commission and distribute hierarchy revenue shares."],
  "commissions.export": ["Download commissions", "Shows the Export button in Commission Management."],

  // ── compliance ──────────────────────────────────────────────────────────────
  "compliance.view": ["Read compliance records", "Read compliance records, consents, security incidents, setting-change requests and watch-lists."],
  "compliance.edit": ["Change compliance records", "Create and change compliance records, security incidents and watch-lists."],

  // ── credit ──────────────────────────────────────────────────────────────────
  "credit.view": ["See credit queue", "Opens the Credit assessment queue and the Lender Policy Matrix."],
  "credit.edit": ["Do credit assessment", "Submit a credit assessment, select the lender, return a file for documents, hold and resume."],
  "credit.approve": ["Approve credit", "Approve credit (the step Approve credit) and approve a product in the Product Master."],
  "credit.reject": ["Decline at credit", "Decline a file at the credit stage (note compulsory)."],

  // ── customers ───────────────────────────────────────────────────────────────
  "customers.view": ["See customers", "Opens the customer screens and the whole Customer Portfolio. Which customers appear depends on data scope."],
  "customers.create": ["Register customers", "Register a new customer."],
  "customers.edit": ["Edit customer details", "Change a customer's details, addresses, employment, relationship manager and branch."],
  "customers.delete": ["Delete customers", "Remove a customer from the list. Not allowed while the customer has open loan files."],
  "customers.export": ["Download customer lists", "Shows the Export button on customer, KYC and portfolio lists."],

  // ── dashboard ───────────────────────────────────────────────────────────────
  "dashboard.view": ["Open dashboard and tasks", "Opens the Dashboard, My Status, Tasks & Follow-ups, Daily & Weekly Reports, My Tasks and (with Team scope) My Team. Every working role needs it."],

  // ── departments ─────────────────────────────────────────────────────────────
  "departments.view": ["See departments", "Opens Department & Reporting Structure."],
  "departments.create": ["Add departments", "Add a department or a designation."],
  "departments.edit": ["Change departments", "Rename or change a department or a designation."],
  "departments.delete": ["Remove departments", "Remove a department or a designation."],

  // ── documents ───────────────────────────────────────────────────────────────
  "documents.view": ["See documents", "Opens Eligibility & Documents, Document Management and Employee & Partner Documents; decides who may open a stored document."],
  "documents.create": ["Upload documents", "Upload a document."],
  "documents.edit": ["Edit and verify documents", "Change a document record, ask for a correction, verify, and move a file to Documents received."],
  "documents.approve": ["Verify documents", "Verify (approve) a document and waive a missing-document deficiency."],
  "documents.reject": ["Reject documents", "Reject a document (reason compulsory)."],
  "documents.delete": ["Delete documents", "Remove a document from the list."],
  "documents.download": ["Download documents", "Shows the Download button on documents."],
  "documents.print": ["Print documents", "Shows the Print button on documents."],

  // ── employees ───────────────────────────────────────────────────────────────
  "employees.view": ["See employee records", "Opens Employee Master, Team Overview and Team Allocation."],
  "employees.edit": ["Edit employee records", "Change an employee's branch, department, reporting manager and salary bank account."],
  "employees.delete": ["Remove employees", "Remove an employee from the list; their login is switched off at the same time."],

  // ── financials ──────────────────────────────────────────────────────────────
  "financials.view": ["See all finance screens", "Opens every finance screen: overview, invoices, transactions, ledger, revenue, expenses, vendor bills, GST, Tally, reports."],
  "financials.edit": ["Change all finance data", "Create, approve and pay invoices, record receipts, expenses, vendor bills, GST, journal entries, commission and payout structure."],
  "financials.export": ["Download finance data", "Shows the Export button on finance screens and the Tally and GST downloads."],

  // ── followups ───────────────────────────────────────────────────────────────
  "followups.view": ["See all follow-ups", "Read every follow-up in the company, not only yours and your team's."],
  "followups.create": ["Schedule follow-ups", "Schedule a call, meeting or reminder."],
  "followups.edit": ["Change follow-ups", "Mark done, reschedule or remove a follow-up."],

  // ── hr ──────────────────────────────────────────────────────────────────────
  "hr.view": ["See HR records", "Opens the HR screens and reads attendance, leave, candidates, appraisals, exits, trainings and transfers. Salary needs payroll.view."],
  "hr.create": ["Add HR records", "Add records on the HR screens (reviews, exits, trainings, candidates, transfers)."],
  "hr.edit": ["Change HR records", "Change everything on the HR screens (not salary)."],
  "hr.approve": ["Approve HR requests", "Decide on the HR Approvals screen: leave, transfers and expense claims."],

  // ── hr_recruit ──────────────────────────────────────────────────────────────
  "hr_recruit.view": ["See all hiring requests", "View every recruitment request and candidate."],
  "hr_recruit.create": ["Raise hiring requests", "Raise manpower requests and register, shortlist and interview candidates (branch level)."],
  "hr_recruit.edit": ["Run hiring as HR", "HR work: screening, interviews, verification, offers and joining."],
  "hr_recruit.approve": ["Head Office hiring approval", "Head Office approval of positions, selections and compensation."],
  "hr_recruit.assign": ["Activate new employees", "Activate a selected person as an employee (Employee ID, role, login)."],
  "hr_recruit_review.view": ["Open RSM/NSM review queue", "Opens the hiring review queue for RSM and NSM."],

  // ── integrations ────────────────────────────────────────────────────────────
  "integrations.view": ["See integrations", "Opens Integrations & API and reads the connected services."],
  "integrations.configure": ["Set up integrations", "Add and change connected services (e-mail, SMS, e-sign, KYC, bureau)."],

  // ── invoices ────────────────────────────────────────────────────────────────
  "invoices.view": ["See bank invoices", "Opens Invoices to Banks and reads invoices, receipts and credit notes."],
  "invoices.create": ["Draft bank invoices", "Create draft invoices and credit notes."],
  "invoices.edit": ["Record invoice payments", "Record payments received from banks against an invoice."],
  "invoices.approve": ["Approve or cancel invoices", "Approve a draft invoice (gives it its number) or cancel an invoice."],

  // ── kyc ─────────────────────────────────────────────────────────────────────
  "kyc.view": ["See KYC records", "Opens KYC & Documents and reads KYC and consents."],
  "kyc.edit": ["Update KYC details", "Record and change KYC checks (not the final approve or reject)."],
  "kyc.approve": ["Approve KYC", "Mark a customer's KYC as approved."],
  "kyc.reject": ["Reject KYC", "Mark a customer's KYC as rejected."],

  // ── leads ───────────────────────────────────────────────────────────────────
  "leads.view": ["See leads", "Opens Leads, Lead Inbox, referrals, follow-ups, hand-overs and related screens. Which leads appear depends on data scope."],
  "leads.create": ["Add leads", "Add a lead (staff), submit a lead (partner) or refer a prospect (customer)."],
  "leads.edit": ["Edit leads", "Change a lead; accept, return or mark duplicates on partner referrals; hand-overs."],
  "leads.assign": ["Give leads to staff", "Assign or re-assign a lead to an employee."],
  "leads.delete": ["Delete leads", "Remove a lead from the list."],
  "leads.export": ["Download lead lists", "Shows the Export button on lead lists."],

  // ── leave ───────────────────────────────────────────────────────────────────
  "leave.view": ["See leave requests", "Opens Leave Management and reads everyone's leave requests and balances."],
  "leave.approve": ["Approve or reject leave", "Decide leave requests."],

  // ── ledger ──────────────────────────────────────────────────────────────────
  "ledger.view": ["Read accounts ledger", "Opens Accounting & Reconciliation and reads journal entries."],
  "ledger.create": ["Post journal entries", "Post a manual journal adjustment."],
  "ledger.approve": ["Reverse journal entries", "Reverse a posted journal entry."],
  "ledger.export": ["Download ledger", "Shows the Export button on the ledger."],

  // ── legal ───────────────────────────────────────────────────────────────────
  "legal.view": ["See the legal desk", "Opens the Legal Desk."],
  "legal.edit": ["Do legal scrutiny", "Open a legal review, assign a panel advocate, record scrutiny and opinion, raise a Legal query."],
  "legal.approve": ["Clear legally", "Record the legal decision Legal cleared."],
  "legal.reject": ["Reject legally", "Record Legal rejected (note compulsory)."],

  // ── masters ─────────────────────────────────────────────────────────────────
  "masters.view": ["See master lists", "Opens Setup & Readiness, Product Master, Bank Master, Location Master and the reference lists. Read-only."],
  "masters.configure": ["Edit master lists", "Add and change the lists the portal chooses from (cities, sources, document types, products, lenders, panels)."],

  // ── notifications ───────────────────────────────────────────────────────────
  "notifications.view": ["See own alerts", "Opens the Notifications page and the bell with your own alerts."],
  "notifications.create": ["Send announcements", "Send a message to colleagues from the Notifications page."],

  // ── onboarding ──────────────────────────────────────────────────────────────
  "onboarding.view": ["See partner applications", "Opens Partner Verification & Approval and shows all partner applications."],
  "onboarding.edit": ["Verify partner documents", "Verification team: check documents, CIBIL and background; ask for clarification."],
  "onboarding.assign": ["Review, agree and join", "Admin review, assign a reviewer, record the fee, issue agreements, complete joining."],
  "onboarding.approve": ["Final partner approval", "Final Head Office approval of a partner."],
  "onboarding.create": ["Activate partners", "Activate an onboarded partner and create the live Partner ID."],
  "onboarding.configure": ["Set partner fee policy", "Set the application fee and onboarding policy."],
  "onboarding_review.view": ["Open partner review queue", "Opens the partner-onboarding review queue for RSM and NSM."],

  // ── operations ──────────────────────────────────────────────────────────────
  "operations.view": ["See operations desk", "Opens Operations Overview and Exceptions & Escalations."],
  "operations.edit": ["Move files in operations", "Send a file to Operations, Legal or Technical, mark it login ready, start and finish documentation."],

  // ── org_units ───────────────────────────────────────────────────────────────
  "org_units.view": ["See branches", "Opens Branches & Hierarchy."],
  "org_units.create": ["Add branches", "Add a branch, region or zone."],
  "org_units.edit": ["Change branches", "Change a branch's details."],
  "org_units.delete": ["Remove branches", "Remove a branch, region or zone."],

  // ── partners ────────────────────────────────────────────────────────────────
  "partners.view": ["See partners", "Opens the partner screens and reads partners, agreements, KYC and performance."],
  "partners.create": ["Add partners", "Create a partner account and resend invites."],
  "partners.edit": ["Edit partners", "Change a partner, agreements, KYC and product mapping; suspend or reactivate."],
  "partners.approve": ["Approve partners", "Approve a pending partner and decide branch or territory changes."],
  "partners.delete": ["Delete partners", "Remove a partner from the list."],

  // ── payouts ─────────────────────────────────────────────────────────────────
  "payouts.view": ["See payouts", "Opens Payout Management and reads payouts and partner bank accounts."],
  "payouts.create": ["Create payouts", "Create a payout from approved commissions."],
  "payouts.edit": ["Confirm or retry payments", "Confirm a payment with its bank reference, mark it failed, retry it."],
  "payouts.approve": ["Approve payouts", "Approve or reject a payout before money moves."],
  "payouts.export": ["Download payouts", "Shows the Export button on payouts and transactions."],

  // ── payroll ─────────────────────────────────────────────────────────────────
  "payroll.view": ["See salary and payslips", "Opens Payroll & Salary and reads salary structures, payroll runs, payslips and salary bank accounts."],
  "payroll.edit": ["Run payroll", "Create salary structures and payroll runs, generate payslips, mark paid."],
  "payroll.approve": ["Approve payroll", "Approve a payroll run for payment."],

  // ── properties ──────────────────────────────────────────────────────────────
  "properties.view": ["See property register", "Read the property register and owners."],
  "properties.create": ["Register properties", "Register a property against a loan file."],
  "properties.edit": ["Edit property records", "Change property records and link them to files."],
  "properties.approve": ["Blacklist properties", "Blacklist a property or clear a blacklist."],
  "properties.delete": ["Delete properties", "Remove a property from the register."],

  // ── queries ─────────────────────────────────────────────────────────────────
  "queries.view": ["See all file queries", "Read every query on loan files, even outside your data scope."],
  "queries.create": ["Raise file queries", "Raise a query on a loan file."],
  "queries.edit": ["Answer and close queries", "Respond to a query and close it."],
  "queries.assign": ["Assign file queries", "Give a query to an employee or department."],

  // ── reports ─────────────────────────────────────────────────────────────────
  "reports.view": ["Open reports", "Opens Reports, Branch & Region Performance, Operations Reports and Team Performance."],
  "reports.export": ["Download reports", "Shows the Export button on reports and every other list that has no more specific export tick."],

  // ── revenue_shares ──────────────────────────────────────────────────────────
  "revenue_shares.view": ["See revenue sharing", "See the revenue-sharing matrix and its distributions."],
  "revenue_shares.configure": ["Set revenue sharing", "Set or change the revenue-sharing matrix."],
  "revenue_shares.approve": ["Hold or pay shares", "Hold a revenue share or mark it paid."],

  // ── roles ───────────────────────────────────────────────────────────────────
  "roles.view": ["See roles and holders", "Opens Roles & Permissions and Branches & Hierarchy; shows who holds which role."],
  "roles.edit": ["Give or remove roles", "Give a role to a person or take it away. Only Super Admin can give system roles."],
  "roles.create": ["Create new roles", "Create a role (its ticks are then set by Super Admin)."],
  "roles.delete": ["Delete roles", "Delete a role nobody holds."],

  // ── settings ────────────────────────────────────────────────────────────────
  "settings.view": ["Read system settings", "Read settings, numbering, integrations and scheduled jobs; preview the next invoice number."],
  "settings.configure": ["Change system settings", "The administrator key: company settings, numbering, workflows, templates, security, branches, and every master list."],

  // ── targets ─────────────────────────────────────────────────────────────────
  "targets.view": ["See goals and targets", "Opens Goals & Targets with live achievement."],
  "targets.create": ["Set new targets", "Create a branch, RSM or NSM target."],
  "targets.edit": ["Change or cancel targets", "Change or cancel a target."],
  "targets.approve": ["Activate targets", "Activate a target so it starts counting."],
  "targets.delete": ["Delete targets", "Remove a draft or cancelled target."],

  // ── technical ───────────────────────────────────────────────────────────────
  "technical.view": ["See the valuation desk", "Opens the Valuation Desk."],
  "technical.edit": ["Do property valuation", "Open a review, assign a valuer, schedule the visit, record inspection, photographs and valuation."],
  "technical.approve": ["Clear technically", "Record the technical decision Technical cleared."],
  "technical.reject": ["Reject technically", "Record Technical rejected (note compulsory)."],

  // ── tickets ─────────────────────────────────────────────────────────────────
  "tickets.view": ["See all tickets", "Opens the complaint and request screens and shows every ticket."],
  "tickets.create": ["Raise tickets", "Raise a ticket or request."],
  "tickets.edit": ["Update any ticket", "Change or resolve any ticket."],
  "tickets.assign": ["Assign tickets", "Choose who a ticket is assigned to."],

  // ── users ───────────────────────────────────────────────────────────────────
  "users.view": ["See staff logins", "Opens Employees & Users, Employee Master, Team Overview and Team Allocation."],
  "users.create": ["Create staff logins", "Create a staff login and resend invites."],
  "users.edit": ["Edit staff logins", "Change users, suspend or reactivate them, end sessions, set branch, department and manager."],
  "users.delete": ["Deactivate staff logins", "Deactivate a staff account (Deactivate Account)."],

  // ── workflow ────────────────────────────────────────────────────────────────
  "workflow.view": ["See workflow monitor", "Opens Approval Workflows (read-only)."],
  "workflow.configure": ["Control workflows", "Roll a workflow back a step and edit event, notification and status rules."],
};

/** Short phrase for a permission code, or the plain action name when none is written. */
export function shortHint(code: string, fallback = ""): string {
  return PERMISSION_HINTS[code]?.[0] ?? fallback;
}

/** Full meaning for a permission code. */
export function longHint(code: string): string {
  return PERMISSION_HINTS[code]?.[1] ?? "";
}
