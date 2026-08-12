# 78 — Bug Report

**Audit date:** 2026-08-07
**Environment:** local `main` + live Supabase `pdvsmxnznbubsbgdcdjy`
**Method:** build/typecheck/lint, static source analysis, live SQL against production, live REST probes

**23 defects.** 3 Critical · 6 High · 8 Medium · 6 Low.

---

## 🔴 CRITICAL

### BUG-01 · Nobody can log in. `auth.users` is empty.

**Severity:** Critical — the application is entirely inaccessible.

**Evidence**
```sql
select count(*) from auth.users;                          -- 0
select count(*) from public.users;                        -- 35
select count(*) from public.users where auth_user_id is not null;  -- 0
```

**Steps to reproduce:** open the app → click Sign in → enter any seeded address
(`superadmin@borofirst.test`, `cfo@borofirst.test`, …) → authentication fails.

**Expected:** a seeded user authenticates and `get_my_auth_context()` returns
their roles.
**Actual:** no Supabase Auth identity exists for any of the 35 application
users, so every login fails and `get_my_auth_context()` returns
`{"authenticated": false}` for everyone.

> Earlier I read that `{"authenticated": false}` response as "RLS fails closed
> correctly". It does — but the reason is that **there is nobody to
> authenticate**, which I did not establish until this audit.

**Cause:** `0024_seed_test_users.sql` writes `public.users` rows. Creating an
`auth.users` identity requires the Auth Admin API and the service-role key, which
is what the `admin-create-user` Edge Function exists for — and it is not
deployed (BUG-02).

**Suggested fix:** deploy the Edge Functions, then provision identities and
backfill `users.auth_user_id`. A one-off script using the service-role key
against `/auth/v1/admin/users` is the alternative.

---

### BUG-02 · Zero Edge Functions deployed

**Severity:** Critical — blocks BUG-01 and silently disables all notifications.

**Evidence**
```
GET /functions/v1/health                 → 404 NOT DEPLOYED
GET /functions/v1/admin-create-user      → 404 NOT DEPLOYED
GET /functions/v1/event-worker           → 404 NOT DEPLOYED
GET /functions/v1/revoke-other-sessions  → 404 NOT DEPLOYED
```

**Impact chain**
- `admin-create-user` — the only sanctioned path to provision a user → BUG-01
- `event-worker` — drains the `domain_events` outbox. Without it, events are
  recorded and **never delivered**. Phase 06 replaced Make.com with this outbox,
  so notifications do not merely degrade, they stop.
- `revoke-other-sessions` — Phase 05 session management is unreachable

**Corroborating:** `domain_events = 0` and `notifications = 0` on production.

**Fix:** `supabase functions deploy --project-ref pdvsmxnznbubsbgdcdjy`, then
schedule `event-worker` (pg_cron or external).

---

### BUG-03 · No master data — an application cannot be created

**Severity:** Critical for go-live.

**Evidence (production)**
```
products = 0     lenders = 0     states = 0     cities = 0
leads = 0        applications = 0                customers = 1
workflow_instances = 0           domain_events = 0
```

`applications.product_id` is NOT NULL. With zero products, no application can
exist, so the entire pipeline — Credit, Legal, Technical, Banking, Finance,
Commission — is unreachable **even after login is fixed**.

Geography is empty, so no address, no property and no state-scoped commission
rule can be captured.

**Fix:** load product, geography and lender master data. Lenders are blocked by
MB-12 (no lender is named in any of 29 documents).

---

## 🟠 HIGH

### BUG-04 · Four production notification rules reach nobody

**Severity:** High. **Cause: deployment drift, introduced during the Phase 10
deployment — not a code defect.**

**Evidence**

| Rule | Event | Recipients |
|---|---|---|
| `approval_requested` | `approval.requested` | **none** |
| `approval_decided` | `approval.granted` | **none** |
| `approval_rejected` | `approval.rejected` | **none** |
| `comment_mention` | `comment.posted` | **none** |

Locally the same query returns **zero** dead rules, and `approval_requested` has
`notify_pending_approvers = true`.

**Cause:** `0032` inserted these rules on production *before*
`notify_pending_approvers` / `notify_requester` existed, so they defaulted to
`false`. The later re-run used `on conflict (code) do nothing`, which never
updates an existing row.

**Impact:** every approval request, approval decision, rejection and @-mention
produces no notification. This is exactly the Phase 06 E20 class of defect — a
rule that reaches nobody is valid SQL and useless behaviour.

**Fix** (not applied — this audit does not change behaviour):
```sql
update notification_rules set notify_pending_approvers = true, notify_requester = true
 where code in ('approval_requested','approval_decided','approval_rejected');
update notification_rules set notify_payload_path = 'mentioned_user_ids'
 where code = 'comment_mention';
```

---

### BUG-05 · The sidebar is role-keyed, not permission-driven

**Severity:** High — architectural. Phase 05's central guarantee is not in force.

**Evidence**
```
lib/nav.ts (hardcoded Record<Role, …>)  used by: Sidebar, TopNav,
                                                 current-user, dashboard/page
permissions/navigation.ts (NAV_REGISTRY) used by: BottomNav only
```
`Sidebar.tsx:24` → `const groups = getNavGroups(role)`.

`permissions/navigation.ts` states its own purpose:

> "The nav registry is the SINGLE source of both the menu and the route guard…
> That is what makes 'no hidden-but-accessible routes' true by construction."

It is used by one mobile component. The desktop sidebar renders from a
hardcoded `Record<Role, OpsNavGroup[]>` map, so a permission change does not
alter the menu.

**Also:** 52 routes in `App.tsx` vs 29 entries in `NAV_REGISTRY` — 23 routes are
outside the registry entirely.

**Fix:** repoint `Sidebar`/`TopNav` at `buildNavigation(context)`; retain
`lib/nav.ts` only for `ROLE_LABELS`/`ROLE_COLORS`/`PAGE_TITLES`.

---

### BUG-06 · 21 pages render hardcoded zeros

**Severity:** High — violates the stated "no placeholder content" criterion.

Files with literal `count={0}` or `value="—"`:

```
admin/assignments  admin/workflow  analytics  bank-process  bank/disbursement
bank/eligible  employee/leads  employee/status  employee/tasks
finance/eligibility  finance/pending  finance/verification  financials
kyc  ledger  manager/performance  manager/pipeline  manager/team
partner-hub  dashboard/shells/AccountsDashboard  bank/approvals*
```

\* `bank/approvals` was wired in Phase 09.5; a residual `value="—"` string in an
info card matched the scan. Verified as wired.

**Only 16 files import `@/data/`.** Every Phase 09 and Phase 10 engine
(`verification_queue`, `deficiency_queue`, `finance_queue`, `accounts_queue`,
`ledger_*`, `report_*`) has **no UI consumer at all**.

---

### BUG-07 · Commission and credit engines inert — no configuration

**Severity:** High (business), by design (engineering).

```
commission_rules            = 0    → MB-01
approval_matrix(credit)     = 0    → MB-02
settings.commission_tax_rates  zeros → MB-05
```

`calculate_commissions()` raises `NO_COMMISSION_RULE`; `request_approval('credit_decision')`
raises `NO_APPROVAL_AUTHORITY`. Both fail loudly by design — but no commission
can be paid and no credit decision approved until the client answers.

---

### BUG-08 · Public signup is enabled on an internal system

**Severity:** High (posture), currently not exploitable.

`GET /auth/v1/settings` → `disable_signup: false`, `mailer_autoconfirm: false`.

**Probed:** signup with two addresses → both rejected
(`email_address_invalid`), so the project's email validation currently blocks
it. No account was created.

Borofirst is an internal LOS; identities are provisioned by an administrator.
Public signup should be off explicitly rather than incidentally blocked.

---

### BUG-09 · `profile-images` storage bucket is public

**Severity:** High (privacy).

```
customer-documents  public=false     property  public=false
partner-documents   public=false     loan      public=false
employee-documents  public=false     reports   public=false
kyc                 public=false
profile-images      public=TRUE   ←
```

Every avatar is world-readable by URL, with no authentication. For staff and
customers of a lending business this is a privacy exposure. All seven other
buckets are correctly private.

---

## 🟡 MEDIUM

### BUG-10 · 240 RLS policies re-evaluate auth functions per row
`auth_user_id()` / `has_permission()` are called without a `(select …)` wrapper,
so PostgreSQL cannot cache them as an initPlan and re-evaluates **per row**. On
a 10,000-row table that is 10,000 calls instead of one. Phase 04 applied the
wrapper to 18 call sites; 240 remain.

### BUG-11 · 430 unindexed foreign-key columns
Out of 696 FK constraints. Many are `created_by`/`updated_by` audit columns
rarely joined on, but hot paths are affected — `applications.lead_id`,
`application_queries.assigned_department_id`, `application_stage_history.changed_by`.
Also slows cascading deletes.

### BUG-12 · Main bundle is 1,000 kB (286 kB gzip)
64 chunks total, 1.7 MB of JS. Route splitting works; the shared chunk is still
large. Candidates: `recharts`, `motion`, the Radix set.

### BUG-13 · `password_history` has RLS enabled with no policy
RLS on + zero policies = **denies everyone including the owner**. Either the
password-history feature silently fails, or the table is unused. The other 176
tables all carry policies.

### BUG-14 · 24 of 56 roles have no user — untestable end-to-end
`asm bsm srm sales_executive credit_executive senior_credit_manager
legal_manager technical_manager operations_manager banking_manager
accounts_manager payout_manager login_executive collections compliance_officer
head_compliance cs_manager head_cs head_partner hr_executive cto system_admin
panel_advocate_coordinator panel_valuer_coordinator`

Includes `bsm`/`asm`/`srm` — the sales hierarchy the Phase 10 brief asked about
(MB-32).

### BUG-15 · Nine empty scaffolding directories
`src/app  events  modules  notifications  repositories  server  types  utils
workflows` — README only, no code. Two were corrected in Phase 09.5 to point at
the real locations; all nine remain as dead structure.

### BUG-16 · `event-worker` has no schedule
Even once deployed (BUG-02), nothing invokes it. `domain_events` accumulates
undelivered. Needs pg_cron or an external scheduler.

### BUG-17 · Two competing user-shape abstractions
`lib/current-user.ts` (`ChromeUser`) adapts the IAM context for Sidebar/TopNav —
introduced in Phase 09.5 as a deliberate bridge. It is technical debt that
should disappear when BUG-05 is fixed.

---

## 🟢 LOW

### BUG-18 · Redundant `anon` write grants on `deficiencies`
`anon` holds INSERT/UPDATE/DELETE. **Probed live — RLS blocks it**
(`42501: new row violates row-level security policy`). Defence in depth is
intact; the grant is unnecessary and should be revoked for least privilege.
Same for the `v_lender_catalogue` view.

### BUG-19 · Three ESLint `react-refresh` warnings
`query-client.tsx`, `status-chip.tsx` (×2) — files exporting both components and
constants. Cosmetic; affects HMR granularity only.

### BUG-20 · 42 fixed-width pixel values
`w-[NNNpx]` in pages/components. Each is a potential overflow below 375 px.

### BUG-21 · Only 25 `aria-label` occurrences app-wide
Against 37 icon-only buttons detected in `src/pages`. Phase 09.5 added labels to
new components; the ~31 pre-existing pages were never revisited.

### BUG-22 · Two `onClick` handlers on non-interactive elements
`<div>`/`<span>` with `onClick` — not keyboard reachable, no role.

### BUG-23 · `application_number` uses count-based allocation
`'BF-' || lpad((count(*)+1)…)` is racy under concurrency. Same pattern in
`property_code`, `deficiency_number`, `payout_number`, `entry_number`. Two
simultaneous inserts can collide; the unique index turns that into an error
rather than a duplicate, so it is a availability rather than integrity issue.
Sequences would be correct.

---

## Not defects — verified correct

| Checked | Result |
|---|---|
| RLS enabled + **forced** | 177 / 177 tables |
| `SECURITY DEFINER` with pinned `search_path` | **all** — zero unpinned |
| Service-role key in browser bundle | **absent** |
| DB password in bundle | **absent** |
| `.env` gitignored | yes (`.env*`) |
| Service key `VITE_`-prefixed | no — correctly server-only |
| anon read on `customers` / `commission_earnings` / `journal_lines` | **denied** |
| Ledger trial balance | **0.00** — balances |
| Ledger immutability triggers | 3 present, enforced |
| Orphan users / employees | 0 |
| Typecheck | 0 errors |
| ESLint | 0 errors |
| Local test suites | 93/93 assertions pass |

`assigned_to_me → assignment.*` was flagged by my first scan as pointing at an
unregistered event. It is a **legitimate wildcard pattern** — false positive.
