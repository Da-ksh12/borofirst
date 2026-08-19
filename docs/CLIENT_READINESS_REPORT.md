# Borofirst — Client Readiness Report

**Date:** 2026-08-19
**Scope:** What's real and working right now, what each role can do, what to seed before onboarding real employees/partners/customers, and what's still outstanding.

This report reflects the live production database (`pdvsmxnznbubsbgdcdjy`), not a staging environment. Every claim below was verified by actually clicking the button / submitting the form and checking the database changed — not by reading code and assuming it works.

---

## 1. Login credentials

| Role | Email | Password | Notes |
|---|---|---|---|
| Super Admin | `superadmin@borofirst.test` | `RuntimeAudit_2026!Temp` | Full platform access. **Rotate this password (or ask me to) before handing it to anyone outside the team** — it's been used as an internal test account all session. |

Other role-specific test accounts (employee, manager, partner, customer) exist from earlier seeding but their passwords weren't re-confirmed in this pass. If you want a clean credential per role for the client demo, tell me which roles and I'll create fresh accounts via the real invite flow (Users → Create User), which sends a genuine signup email — not a manually-set password.

**Recommendation:** don't hand the client the internal `superadmin@borofirst.test` account long-term. Create a named account for them (Users → Create User → Super Admin or Admin role) so their activity is attributable and you can revoke it independently later.

---

## 2. What roles can do today

Every capability below is real: the button calls a real mutation, the mutation is gated by the same RLS policy the database enforces (not just hidden in the UI), and I clicked through it live.

### Super Admin / System Admin
- Full visibility into every module: leads, users, partners, roles, products, all department queues (Credit, Banking, Finance, Legal/Technical placeholders), reports, analytics, workflow monitor.
- **User management**: create employees (real invite email sent), edit name/phone/role/department/reporting manager, activate/deactivate/suspend.
- **Roles & Permissions**: create a new role, delete a role (only once it has zero holders), toggle a role active/inactive, grant/revoke individual permissions per role (checkbox grid, 147 real permissions across ~30 resources), see who holds each role.
- **Departments**: create a department, activate/deactivate one (no hard delete — a department with history must not vanish; matches how "delete" works for product categories too, for the same reason).
- **Products**: create product categories, create products (amount/tenure ranges, legal/technical/property/insurance requirements), approve a product (required before it's sellable), edit, activate/deactivate, soft-delete.
- **Partners**: approve/suspend/reactivate partner accounts.
- **Assignments**: see every unassigned lead across the company and assign it to an employee, from one screen.
- Dashboard "Needs Your Attention" widget: real counts for pending partner approvals, unassigned leads, overdue tasks — only shows what's actually non-zero.
- Quick actions: Create User, Manage Roles, Review Partners, Activity Logs, plus the existing lead/KYC/payout/report shortcuts.

### Manager (Team Leader and above)
- **My Team**: real roster of direct/indirect reports (RLS-scoped automatically — a manager only ever sees their own team, this isn't a client-side filter).
- **Lead Pipeline**: every lead visible to their team, with an "Assigned/Unassigned" column.
- **Performance**: real leaderboard from `report_employee_productivity()` — files assessed/approved, bank logins, queries resolved, average turnaround, ranked.

### Employee (RM, Telecaller, Credit/Banking/Ops staff, etc.)
- **My Tasks**: real task list, create a task, mark complete, realtime — a task someone else assigns you shows up without a refresh.
- **My Leads**: leads assigned to them (RLS-scoped to self).
- **My Status**: a real audit log of status changes they've personally made.
- Department-specific queues (Credit Verification/Eligibility/Pending, Banking Queue/Eligible/Disbursement) show real applications once applications exist (currently empty — see §4).

### Partner
- **My Leads** (Partner Hub): leads they've sourced, real data, "Submit Lead" shortcut to the onboarding form.
- **Partner Onboarding**: completes their own profile (name, business, PAN/GSTIN, bank account, Aadhaar/PAN document upload) — writes to the real `partners` row, not a fake success message.
- Partner self-service **cannot** change their own status/tier/hierarchy — a database trigger blocks that even if someone tries to bypass the UI (found and fixed this session, migration 0057).

### Customer
- **New Application**: real 6-step onboarding wizard, creates a real lead.
- **My Applications**, **Upload Documents**, **KYC Status**: all real queries against their own data (RLS-scoped via `auth_customer_id()`).
- Customers **cannot** see or edit anything outside their own record.

---

## 3. Can the client start onboarding right now?

**Employees — yes.** Users → Create User sends a real Supabase invite email with a signup link. The form uses real departments/designations/org units/roles (searchable pickers), not invented lists. Verified live this session.

**Partners — self-service only, not "invite a new partner."** A partner completes their *own* profile once they already have login access (created the same way as an employee, with the `partner` role). There is currently no "create a brand-new partner from scratch" admin flow — flagging this as a real gap, not silently working around it. If the client needs to onboard partners who've never touched the system before, this needs a small additional Edge Function (mirrors `admin-create-user`, doesn't exist yet for partners).

**Customers — yes, via a lead.** A customer gets an account when a lead converts, or an employee/partner submits an application on their behalf through the New Application flow.

**Assign work to users — yes.** Two paths: Admin → Assignments (dedicated unassigned-leads queue with an Assign button), or open any lead and use the same real assignment action.

---

## 4. What has to be created before this is a working portal — the honest empty-table list

These tables are genuinely empty. Nothing will look broken if they stay empty, but the platform can't do its actual job (originate a loan) until they're filled in:

| Table | Current rows | Why it matters |
|---|---|---|
| `products` | 1 ("Home Loan — Purchase", created live this session as a working example) | This is the catalogue customers actually borrow against. The client's own documented taxonomy names ~14 categories (Home Loan, LAP, Business Loan, Personal Loan, Vehicle, Education, Gold, Professional, Agriculture, Working Capital, Project Finance, Credit Card, Insurance, Government Schemes) — only "Home Loan" category exists so far. |
| `lenders` | 0 | No banks/HFCs/NBFCs are registered. Banking-department screens and lender-specific product terms need this. |
| `eligibility_parameters` / `eligibility_rules` | 0 | No FOIR/LTV/CIBIL policy thresholds exist yet — credit assessment has nothing to check applications against. |
| `income_programs` | 0 | Salaried/self-employed/professional income-assessment programs aren't defined. |
| `constitutions` | 0 | Business entity types (Proprietorship, Partnership, Pvt Ltd, etc.) for partner/business onboarding — the onboarding form already has an honest "pending configuration" placeholder for this. |
| `cities` | 4 | Very thin if the client operates beyond a handful of cities — `states` (36) is complete, but city-level coverage isn't. |

Everything else — 56 roles, 147 permissions, 13 departments, 30 designations, 5 org units, 31 lead sources, 73 document types, 36 states — is already real and seeded. Admin doesn't need to touch any of that to start.

None of these tables have a UI to populate them yet except Products/Categories (built this session) and Departments (built this session). Lenders, eligibility rules, income programs and constitutions still need either a UI or a direct data load — tell me which you'd prefer and I'll build or run it.

---

## 5. What got fixed and built this session (summary)

- **Sidebar**: collapsible sections, searchable employee/role pickers everywhere they appear.
- **Realtime**: creating a lead/task/user pushes to every open dashboard instantly, proven with a genuine two-browser-session test.
- **User Management**: Department/Reporting Manager edits used to be silently discarded on save — fixed, plus found and fixed a real backend bug (a security setting missing on a database trigger) that blocked every manager reassignment.
- **Super Admin dashboard**: real "Needs Your Attention" widget, 4 new admin quick actions.
- **21 pages that were pure static mockups** — My Tasks, My Leads (employee/partner), Lead Pipeline, My Team, Performance, My Status, KYC Verification, Bank Queue/Eligible/Disbursement, Financials, Credit Verification/Eligibility/Pending, Ledger, Reports (8 report types), Analytics, Workflow Monitor, Assignments — are now wired to real, already-tested backend functions that had simply never been called from the UI before. Every one was verified live with zero console errors.
- **Products**: found substantial unfinished work from 2 days ago (category manager, product form, detail/approve/edit/delete drawer) sitting uncommitted and not wired into the app at all — reconciled and completed it rather than duplicating it, fixed a stale-approval-badge bug found during testing.
- **Roles & Departments**: Create Role, Delete Role (blocked while it has holders, blocked for system roles), Create Department, Deactivate Department — all new this session.

---

## 6. Known issues, not yet fixed

- **A React console warning** ("two children with the same key") fires when opening certain detail drawers. It doesn't affect data correctness or crash anything — found during testing, not yet root-caused. Low priority.
- **UI/UX visual polish pass and a first-time-user guided tour** — requested but not started this session given the volume of functional work above. Recommend doing this as its own focused pass.
- **`revoke-other-sessions` Edge Function** likely has the same CORS bug `admin-create-user` had (fixed this session for user creation) — not yet fixed, fails silently rather than blocking anything.
- **No admin-create-partner flow** — see §3.
- A handful of very deep department-queue pages (Legal/Technical review) exist in the database and engine but have no dedicated nav entry yet — lower priority since they weren't in the sidebar to begin with.

---

## 7. Suggested next steps, in order

1. Rotate/replace the shared superadmin credential before the client uses it.
2. Decide how much of the product catalogue (lenders, eligibility rules, income programs) you want built via a real admin UI vs. loaded directly — tell me and I'll do it.
3. UI/UX polish pass + onboarding tour, if still wanted, as its own pass.
4. Admin-create-partner flow, if the client needs to onboard partners who don't already have an account.
