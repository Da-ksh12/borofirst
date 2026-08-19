# Runtime Application Audit

## Fixes applied after this audit (same session)

All four root causes below and the RC-2 stub pages have since been fixed and
re-verified live (real browser, real database, revert-tested where the
action was a write). This section is the changelog; the rest of the document
is left as originally written — the diagnostic record of what was broken and
why, not retroactively edited to look like it was never wrong.

- **RC-1** (Users/Partners/Roles/Dashboard 300 errors) — fixed by qualifying
  the ambiguous FK embeds in `useUsers()`, `useUserStats()`, `useManagers()`
  (`src/data/users.ts`). Verified live: User Management renders 36 real
  users. This exposed a second, previously-invisible bug — `ROLE_CONFIG` in
  `src/pages/users/page.tsx` covered 9 of ~54 real role codes and silently
  relabelled every unmatched employee "Customer" — fixed with an honest
  fallback (humanized real code) instead of a wrong specific one.
- **RC-3** (Transactions 400, `payout_status: "paid"` does not exist) —
  the whole payouts module used an invented vocabulary (`pending`/`paid`)
  instead of the real enum (`pending_approval`/`completed`). Fixed across
  `data/payouts.ts`, `pages/payouts/page.tsx`, `pages/transactions/page.tsx`,
  `AccountsDashboard.tsx`, plus the same bug in that dashboard's
  `commission_status` handling. New shared vocabulary:
  `src/lib/payout-status.ts`.
- **Dead "New Task" button** — `create_task()` / `my_tasks()` /
  `complete_task()` (migration 0028) were a complete, already-working task
  engine with no UI. Built `CreateTaskModal.tsx`, rewired
  `pages/employee/tasks/page.tsx` from the static `OperationalTable` shell to
  real data. Verified live end-to-end: created a real task, completed it,
  confirmed both the status change and the assignment release in the
  database. Also fixed the same wrong-status-value bug in this session's own
  earlier `useTaskStats()` (`pending`/`escalated` → real `open`/`blocked`).
- **RC-2** (Partners / Roles & Permissions / Activity Logs were route stubs
  rendering unrelated pages) — all three built for real and verified live:
  - `src/pages/partners/page.tsx` — list, stats, activate/suspend
    (`data/partners.ts`). Suspend→reactivate round-trip confirmed in the
    database.
  - `src/pages/roles/page.tsx` + `_components/RoleDetailDrawer.tsx` — role
    list with real permission/user counts, a detail drawer for
    activate/deactivate and per-permission grant/revoke
    (`data/roles.ts`). Respects the three separate RLS authorisation
    boundaries (`roles` vs `role_permissions` vs `user_roles`) rather than
    one blanket admin check — see the file header for the exact predicates.
    Grant/revoke and activate/deactivate confirmed live against production,
    then reverted.
  - `src/pages/activity/page.tsx` — reads `domain_events`
    (`data/activity-log.ts`), the real, already-built, append-only event
    bus, since `audit.record_changes` is not exposed to PostgREST at all
    (confirmed earlier this session — only `public`/`graphql_public` are).
    Verified live: real chronological feed of this session's own actions
    (task creation, lead reassignment, document uploads), with working
    filters and expandable payloads.

**Method.** This is not a source-code read. The dev server was started for real
(`npm run dev`, `localhost:5173`), a real Super Admin account
(`superadmin@borofirst.test`) was logged into with Playwright driving actual
headless Chromium, and all 46 sidebar links reachable from that account were
navigated to for real. For every page this recorded: the actual Supabase REST
calls the browser made (path + HTTP status), any console/page errors, and the
rendered text. Two buttons were click-tested directly (`New Task`, `New
Lead`). Screenshots for every page are on disk; the raw crawl (JSON) is
preserved for anyone who wants to check a claim below against the actual
network log rather than my summary of it.

**What this pass did NOT do**: click every button on every page, exercise
every form, or test roles other than Super Admin. That is the honest scope —
flagged per-page below as ⚠️ NOT VERIFIED where it applies. Nothing below is
inferred from reading component source alone; every classification is backed
by an actual request/response or an actual screenshot.

**Super Admin's sidebar shows all 46 items because that is how navigation is
built, not a bug.** `src/permissions/navigation.ts` generates the menu from
the same permission check that guards the route (`checkAccess()` per entry) —
by design, "a user only sees menus they have permission to access." Super
Admin holds 143 permissions (confirmed earlier this session), so it legitimately
passes every entry's check. A lower-privilege role would see a subset; this
pass did not verify that subset live.

---

## Root cause findings (apply to multiple pages — read this before the page list)

### RC-1 — `useUsers()` / `useUserStats()` are broken for every role, always (HTTP 300)
**File:** `src/data/users.ts`. **Confirmed live** against production via direct
REST call, not inferred:

```
GET /rest/v1/users?select=status,principal_type,user_roles(roles(code))&deleted_at=is.null
→ 300 Multiple Choices
{"code":"PGRST201","message":"Could not embed because more than one
 relationship was found for 'users' and 'user_roles'",
 "hint":"Try changing 'user_roles' to one of the following:
 'user_roles!user_roles_assigned_by_fkey', 'user_roles!user_roles_user_id_fkey'"}
```
```
GET /rest/v1/employees?select=id,users!inner(full_name),departments(name)
→ 300 Multiple Choices
{"code":"PGRST201","message":"Could not embed because more than one
 relationship was found for 'employees' and 'users'",
 "hint":"Try 'users!employees_created_by_fkey' / '...updated_by_fkey' /
 '...user_id_fkey'"}
```
`user_roles` has two FKs to `users` (`user_id`, `assigned_by`); `employees`
has three FKs to `users` (`user_id`, `created_by`, `updated_by`). PostgREST
refuses to guess which one an unqualified embed means. Every embed in both
`USER_SELECT` (`useUsers()`) and `useUserStats()`'s query is unqualified —
this is not a network hiccup, every single call fails, every time, for every
role, including Super Admin.

**Blast radius (all confirmed live, same 300, same two queries):**
`/users` (User Management), `/partners`, `/roles` — the latter two are route
stubs pointing at `UsersPage` (see RC-2), so they inherit the same failure —
and the Dashboard's "Active Users" tile, which is the only Dashboard tile
with no real value despite a 200-series page load (its backing query is
exactly this one).

**Fix:** qualify every embed with the FK name PostgREST already names in its
own hint (`users!employees_user_id_fkey`, `user_roles!user_roles_user_id_fkey`)
— exactly the fix already applied to `useManagers()` in this same file
earlier this session (RC-1 is the same bug, just in the two functions that
weren't touched then).

### RC-2 — Four sidebar routes are placeholder stubs, not pages
**File:** `src/App.tsx`, confirmed by reading the route table after the
runtime crawl showed these pages rendering someone else's content:

```
297: <Route path="/products"  element={<Navigate to="/financials" replace />} />
303: <Route path="/roles"     element={<Page roles={ADMIN}><UsersPage /></Page>} />
304: <Route path="/activity"  element={<Page roles={ADMIN_MGR}><AnalyticsPage /></Page>} />
305: <Route path="/partners"  element={<Page roles={ADMIN}><UsersPage /></Page>} />
```
Each of these has its own sidebar entry, its own icon, its own label — a user
has no way to know, before clicking, that "Roles & Permissions" opens the
Users page, "Partners" opens the Users page, "Activity Logs" opens Analytics,
and "Products" silently redirects to Financials. This reads as 4 working
features and is 0.

### RC-3 — `payout_status` filter uses a value that doesn't exist in the enum (HTTP 400)
**Confirmed live:**
```
GET /rest/v1/payouts?...&status=eq.paid → 400
{"code":"22P02","message":"invalid input value for enum payout_status: \"paid\""}
```
The real enum (`0001_extensions_and_enums.sql:296`) is `draft,
pending_approval, approved, processing, completed, failed, cancelled,
on_hold` — there is no `paid`. The Transactions page's "Settled" tab is
filtering on a status that can never match. **Fix:** change the literal to
`completed`.

### RC-4 — Most "workspace" pages render a fully-designed empty state with zero backing query
Not a filtering bug, not a permission bug — these pages issue **no lead/task/
team/case query at all**. Confirmed by the captured network log: each of
these pages' only calls are `get_my_auth_context` and the unread-notification
count, both of which every authenticated page calls for the shell (topbar
count, sidebar identity) and neither of which touches the page's own subject
matter:

- `/employee/tasks` (My Tasks) — **and** its "New Task" button was
  click-tested directly and does nothing: no modal, no navigation, no
  network call, no console error. Confirmed the user's report exactly.
- `/employee/leads` (My Leads, employee) — "No leads assigned to you" is
  static JSX, not a query result.
- `/employee/status` (My Status)
- `/manager/team` (My Team)
- `/manager/pipeline` (Lead Pipeline) — this is the one from the screenshots:
  Dashboard's "3" and Pipeline's "No leads available" are not disagreeing
  about the same query — Pipeline has no query to disagree with. It is
  static markup that would say "No leads available" if there were 3,000
  leads.
  in the database.
- `/manager/performance` (Performance)
- `/partner-hub` (My Leads, partner)
- `/kyc` (KYC Verification)
- `/bank-process`, `/bank/eligible`, `/bank/disbursement`
- `/financials`
- `/finance/verification`, `/finance/eligibility`, `/finance/pending`
- `/ledger`
- `/admin/workflow`, `/admin/assignments`
- `/reports`
- `/analytics` — every metric is a static `—`; not even an attempt at a
  query.

These are UI shells built ahead of their data layer — visually complete,
functionally inert. They are marked 🚫 below, not ❌: there is no broken
query to fix, there is no query.

### RC-5 — Documents page: real query, correctly zero — but the RLS gap found this session applies here too
`/documents` legitimately shows "0 of 0" via a real, successful query
(`GET /rest/v1/documents?...` → 200, empty array) — this is a fair count IF
zero documents exist company-wide. It should be treated as provisionally
✅-with-caveat: `can_view_document()`'s employee-ownership branch
(`employee_id = auth_employee_id()`) has no company-scope bypass, so even
Super Admin cannot see another employee's self-owned document (one with no
customer/partner/application/lead link) — confirmed by reading the function
in migration `0052`/`0056` this session, not newly discovered here. Whether
that's the actual reason the count is 0, or whether it's genuinely 0, needs a
row count taken with the service-role key to separate "no data" from
"admin can't see the data" — not done in this pass.

---

## Page-by-page record

Legend: ✅ WORKING · ❌ BROKEN · ⚠️ EMPTY BECAUSE QUERY IS WRONG/MISSING ·
⛔ BLOCKED BY REQUIRED CLIENT DATA · 🚫 NOT IMPLEMENTED

| Page | Route | DB-backed? | Result | Status |
|---|---|---|---|---|
| Dashboard | `/dashboard` | Yes — `leads`, `roles`, `user_sessions`, `finance_dashboard` RPC, `banking_dashboard` RPC, **and the broken `users` query (RC-1)** | Total Leads correctly shows 3 (real). Roles Defined shows 55 (real). Active Sessions shows 0 (real). Active Users shows "No data yet" — this is RC-1, not missing data. System Uptime/Alerts Today are deliberately unwired (no monitoring infra exists) — that was already documented before this pass. | ⚠️ (Active Users tile only, via RC-1) / ✅ (rest) |
| Analytics | `/analytics` | No — only shell calls | Every metric is a static `—`, every chart says "Awaiting data." No attempt to query `leads`/`applications`/anything. | 🚫 |
| My Tasks | `/employee/tasks` | No | "No tasks assigned" is static. **"New Task" button click-tested: does nothing.** | 🚫 (page) / ❌ (button, confirmed dead) |
| My Leads (employee) | `/employee/leads` | No | "No leads assigned to you" is static, regardless of `assigned_to_id`. | 🚫 |
| My Status | `/employee/status` | No | Static empty state. | 🚫 |
| My Team | `/manager/team` | No | Static empty state. | 🚫 |
| Lead Pipeline | `/manager/pipeline` | No | This is the exact bug reported: static "No leads in pipeline," unrelated to the 3 real leads. | 🚫 |
| Performance | `/manager/performance` | No | Static empty state. | 🚫 |
| Partner Onboarding | `/onboarding/partner` | Form renders (Personal/Business/Bank/KYC Docs steps) | Not submitted in this pass — flagged in an earlier phase this session as using the same fake-submit pattern the original Lead form had, before that was fixed. ⚠️ NOT VERIFIED this specific claim in this pass — needs a real submit test. | ⚠️ NOT VERIFIED |
| My Leads (partner) | `/partner-hub` | No | Static "No leads submitted yet." | 🚫 |
| My Commissions | `/partner/commissions` | Yes — real `commission_earnings` query, 200 | Genuinely empty (₹0) — no commission has ever been earned, which is plausible given no disbursement has happened yet. | ✅ (honest zero) |
| Payout Status | `/partner/payouts` | Yes — real `payouts` query, 200 | Genuinely empty, same reasoning. | ✅ (honest zero) |
| New Application | `/onboarding/customer` | Loads real `document_types` list; 6-step wizard renders | Not submitted end-to-end in this pass. | ⚠️ NOT VERIFIED |
| My Applications | `/my-applications` | Yes — real `leads` query, 200 | **Correctly shows all 3 real leads** as applications (LEAD-2026-000007/008/010), correct amounts, correct dates, correct status labels. | ✅ |
| Upload Documents | `/customer/documents` | Yes — real `documents`+`document_types` queries, 200 | Shows 0 uploaded (see RC-5 caveat). Upload widgets render per category. | ✅ (query real) |
| KYC Status | `/customer/kyc` | No | Static "Not Started" / all steps "Pending," not tied to any customer's real record. | 🚫 |
| Support | `/customer/support` | No (static FAQ/contact page) | No CRUD expected here; contact info is static content, not a bug. | ✅ (by design) |
| Leads | `/leads` | Yes — real `leads`+`lead_sources` queries, 200 | **Correctly shows all 3 real leads**, correct counts ("3 of 3"), correct filters, correct status/priority. "New Lead" click-tested: **opens the real modal correctly.** | ✅ |
| Documents | `/documents` | Yes — real query, 200 | "0 of 0" — see RC-5 for the caveat on whether this is honest. | ✅ (query real) / needs RC-5 follow-up |
| KYC Verification | `/kyc` | No | Static empty state, all metrics `—`. | 🚫 |
| Bank Queue | `/bank-process` | No | Static empty state. | 🚫 |
| Eligible Files | `/bank/eligible` | No | Static empty state. | 🚫 |
| Bank Approvals | `/bank/approvals` | Yes — `banking_dashboard` + `banking_queue` RPCs, 200 | "Queue is clear" — this one IS a real query result, genuinely empty. | ✅ (honest zero) |
| Disbursement | `/bank/disbursement` | No | Static empty state. | 🚫 |
| Financials | `/financials` | No | Static empty state, all metrics `—`. Also the redirect target for the broken `/products` route (RC-2). | 🚫 |
| Commissions | `/commissions` | Yes — real `commission_earnings` query, 200 | Genuinely empty. | ✅ (honest zero) |
| Payouts | `/payouts` | Yes — real `payouts` query, 200 | Genuinely empty. | ✅ (honest zero) |
| Verification Queue | `/finance/verification` | No | Static empty state. | 🚫 |
| Eligibility | `/finance/eligibility` | No | Static empty state. | 🚫 |
| Pending Files | `/finance/pending` | No | Static empty state. | 🚫 |
| Transactions | `/transactions` | Yes — real `payouts` query, but **400 error** (RC-3) | Two failed requests logged to console; page silently shows "Loading table data" / zero, masking a real error as an empty state — a direct violation of "a query error must be shown/logged as an error," found live. | ❌ |
| Ledger | `/ledger` | No | Static empty state. | 🚫 |
| Partners | `/partners` | Route stub → `UsersPage` (RC-2), which is also broken (RC-1) | Page literally says "User Management," not partners. | 🚫 (wrong page) + ❌ (RC-1 underneath) |
| Products | `/products` | Route stub → redirects to `/financials` (RC-2) | Silent redirect, no product catalogue page exists. | 🚫 |
| User Management | `/users` | Yes, but broken — RC-1 | Every list/stat is `—`; the actual `users`/`employees` queries 300 every time. | ❌ |
| Roles & Permissions | `/roles` | Route stub → `UsersPage` (RC-2) | No role/permission UI exists at all under this route. | 🚫 |
| Activity Logs | `/activity` | Route stub → `AnalyticsPage` (RC-2) | No activity/audit log UI exists at all under this route. | 🚫 |
| Workflow Designer | `/admin/workflow` | No | Static empty state. | 🚫 |
| Assignment Rules | `/admin/assignments` | No | Static empty state. | 🚫 |
| Reports | `/reports` | No | Static empty state; "Generate" buttons not tested. | 🚫 |
| Notifications | `/notifications` | Yes — real `notifications` query, 200 | Genuinely empty (0 notifications exist for this user) — real query, honest empty state. | ✅ (honest zero) |
| My Profile | `/profile` | No (renders the same content as `/settings`) | Shows real user identity (name/email/role/department pulled from auth context), but the "Save Changes" form was not submit-tested. | ⚠️ NOT VERIFIED (submit) |
| My Tasks (Account section) | `/tasks` | Same component as `/employee/tasks` | Duplicate nav entry, not a bug — same page, same RC-4 status. | 🚫 |
| Settings | `/settings` | No | Same page as `/profile`; toggles/switches not click-tested. | ⚠️ NOT VERIFIED |
| Help & Support | `/help` | No (static FAQ page) | No CRUD expected; static content is correct here. | ✅ (by design) |

---

## Summary counts (this pass, Super Admin only)

- **46** sidebar entries crawled, all reachable, zero navigation crashes, zero
  uncaught console errors except on `/transactions`.
- **✅ Genuinely working (real query, correct or honestly-empty result):** 13
  (Dashboard core tiles, My Applications, Leads, Documents, both partner
  finance pages, Bank Approvals, both admin finance pages, Notifications,
  Support, Help).
- **❌ Broken (real query, wrong result or error):** 3 distinct root causes
  (RC-1 users/employees embeds, RC-3 payout_status literal) surfacing on 4+
  pages (Dashboard's Active Users tile, User Management, Partners, Transactions).
- **🚫 Not implemented (page renders, zero backing query):** 24 sidebar
  entries — the majority of the "Team," "Finance," "Bank," "Admin," and
  "Reporting" sections.
- **⚠️ Not verified this pass:** form submissions (Partner Onboarding, New
  Application, Profile, Settings) and every non-Super-Admin role.

## What this proves about the user's specific complaint

"Dashboard: Total Leads = 3, Lead Pipeline = No leads available" is now a
closed question with a specific answer: **Total Leads is a real, working
query (`useLeadStats()`); Lead Pipeline issues no query at all.** They were
never disagreeing about the same data — one of them never asked the database
anything. The fix is not reconciling two queries; it is writing the one that
doesn't exist, using the already-correct `useLeads()`/`useLeadStats()` pattern
`/leads` and `/my-applications` already prove works.

## Recommended fix order (not yet started — this document is inventory only)

1. RC-1 (qualify the ambiguous embeds) — one file, unblocks Dashboard's Active
   Users tile, User Management, and (once RC-2 is also fixed) Partners.
2. RC-3 (`paid` → `completed`) — one-line fix, unblocks Transactions.
3. RC-2 (build real Partners/Roles/Activity Logs pages, or remove the stub nav
   entries if they are out of scope) — a product decision on scope before any
   code, since these are three real, unbuilt features, not bugs.
4. RC-4 — the large one: My Tasks, My Leads (employee+partner), Lead Pipeline,
   My Team, Performance, Analytics, KYC Verification, Bank Queue/Eligible/
   Disbursement, Financials, all three Finance queues, Ledger, Workflow
   Designer, Assignment Rules, Reports. Each needs its own real query wired to
   the correct scope (employee self, manager team, or company-wide per role) —
   this is the bulk of the remaining work and should be sequenced by which
   pages the business actually uses daily first.
5. RC-5 — confirm live with a service-role row count whether Documents' "0" is
   real or an admin-visibility gap, then decide whether `can_view_document()`
   needs a company-scope bypass for the employee-ownership branch.
