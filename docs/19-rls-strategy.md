# 19 — Row Level Security Strategy

Borofirst Corporate DSA Platform
**319 policies across 160 tables. RLS enabled AND forced on 160/160.**
Ref: Phase 19 §2 RBAC — access by Department, Designation, Branch, Region,
Product, Function and Approval Authority.

---

## 1. The governing principle: deny by default

In Supabase, PostgREST exposes every table in `public` over HTTP to anyone
holding the anon key. **A table with RLS disabled is a public API endpoint.**

Therefore migration 0021 begins by enabling *and forcing* RLS on every table in
`public` and `audit` before any policy is written:

```sql
alter table %I.%I enable row level security;
alter table %I.%I force row level security;
```

`FORCE` matters: without it, the table owner bypasses RLS, and migrations run as
the owner. Verified state: **160/160 tables have both flags set, and 0 tables
have zero policies** (a table with RLS on and no policy is unreachable, which is
safe but broken — we have neither).

`service_role` bypasses RLS entirely (Supabase grants it `BYPASSRLS`). That is
the intended escape hatch for Edge Functions doing privileged work, and it is
why `SUPABASE_SERVICE_ROLE_KEY` must never reach the browser.

---

## 2. Two orthogonal questions

Authorisation here is the conjunction of two independent decisions. Conflating
them is the usual source of RLS bugs.

| Question | Answered by | Stored in |
|---|---|---|
| **Which action** may this user perform? | `has_permission(resource, action)` | `permissions` → `role_permissions` → `user_roles` |
| **Over which rows?** | `roles.scope_level` + hierarchy closures | `roles.scope_level`, closure tables |

A Credit Manager and a Credit Executive may both hold `credit.view`; what
differs is *how many files* they see. A Branch Manager and an RM may both see
one branch; what differs is whether they may *approve*.

### Scope levels

| `scope_level` | Row visibility |
|---|---|
| `self` | Only rows the user owns or is directly assigned |
| `team` | Self + all direct and indirect reports (`employee_hierarchy_closure`) |
| `branch` | All rows in the user's org-unit subtree (`org_unit_closure`) |
| `department` | All rows belonging to the user's department |
| `company` | Everything in the company |

---

## 3. Helper functions (migration 0020)

All are `STABLE` and `SECURITY DEFINER` with a pinned `search_path`.

| Function | Returns | Purpose |
|---|---|---|
| `auth_user_id()` | `uuid` | Maps `auth.uid()` → `users.id` |
| `auth_employee_id()` | `uuid` | Caller's employee record |
| `auth_partner_id()` | `uuid` | Caller's partner record |
| `auth_customer_id()` | `uuid` | Caller's customer record |
| `has_permission(resource, action)` | `boolean` | Permission check across valid role grants |
| `auth_scope_level()` | `text` | Widest scope across the caller's roles |
| `is_super_admin()` | `boolean` | Short-circuit |
| `auth_org_unit_scope()` | `uuid[]` | Org units at or below the caller's |
| `auth_team_scope()` | `uuid[]` | Caller + entire downline |
| `auth_partner_scope()` | `uuid[]` | Caller's partner + sub-partners |
| `auth_department_id()` | `uuid` | Caller's department |
| `can_access_case(assigned, org_unit, partner, customer)` | `boolean` | **The composite predicate** |

### Why SECURITY DEFINER

The helpers read `users`, `roles` and `user_roles` — which are themselves
RLS-protected. Without `SECURITY DEFINER` a policy calling a helper would
recurse into the policy that called it. Each function pins `search_path` because
an unpinned `SECURITY DEFINER` function is a privilege-escalation vector.

### The performance contract — non-negotiable

Helpers **must** be invoked as a scalar subquery:

```sql
-- CORRECT: evaluated ONCE per statement (initPlan)
using ((select can_access_case(assigned_to_id, org_unit_id, partner_id, customer_id)))

-- WRONG: evaluated once PER ROW
using (can_access_case(assigned_to_id, org_unit_id, partner_id, customer_id))
```

On a million-row `applications` table this is the difference between ~10 ms and
several seconds. Every policy in 0021 follows the correct form.

**Array membership caveat.** `= any ((select fn()))` does *not* work when `fn()`
returns an array — PostgreSQL parses `ANY (subquery)` and tries to compare
`uuid` to `uuid[]`. The correct form, used throughout, is:

```sql
employee_id in (select unnest(auth_team_scope()))
```

*(This was caught by executing the migrations, not by reading them.)*

---

## 4. The composite predicate

```sql
can_access_case(p_assigned_employee_id, p_org_unit_id, p_partner_id, p_customer_id)
```

Returns true when **any** of these holds:

1. `is_super_admin()`
2. `auth_scope_level() = 'company'` — MD, CEO, COO, company-scoped heads
3. Scope is `branch`/`department` **and** the case's org unit is in
   `auth_org_unit_scope()`
4. Scope is `team`+ **and** the assignee is in `auth_team_scope()`
5. The case is directly assigned to the caller
6. The sourcing partner is in `auth_partner_scope()` (covers Master DSA)
7. The caller **is** the customer

This is deliberately centralised: changing the scope model is one edit, not 160.

---

## 5. Policy tiers

### Tier 1 — Reference / master data (46 tables)

Read: any authenticated user. Write: `settings.configure` or super admin.

`states`, `cities`, `products`, `lenders`, `document_types`, `departments`,
`roles`, `permissions`, `approval_matrix`, `workflow_*`, `reason_codes`, …

Rationale: a sales executive must be able to render a product dropdown. None of
this is confidential; all of it is destructive if writable.

### Tier 2 — Operational records

Scope-gated by `can_access_case()`.

| Table | Read | Write |
|---|---|---|
| `leads` | `can_access_case()` | + `leads.edit` |
| `applications` | `can_access_case()` | + `applications.edit` |
| `customers` | `can_access_case()` or `customers.view` | + `customers.edit` |
| `partners` | own partner scope, RM's team, org subtree, or `partners.view` | + `partners.edit` |
| 19 application child tables | inherit parent's visibility via `EXISTS` | + `applications.edit` |
| 4 customer child tables | inherit parent's visibility | + `customers.edit` |

Child-table policies are generated in a loop, so a new child table cannot ship
without a policy by oversight.

**Approval is a separate authority from editing.** `credit_assessments`,
`legal_reviews` and `technical_reviews` each carry an additional UPDATE policy
requiring `credit.approve` / `legal.approve` / `technical.approve`. An
operations executive may edit a file; only Credit may approve it.

### Tier 3 — Restricted and financial

No scope shortcut — explicit permission required.

| Table group | Read | Write |
|---|---|---|
| `commission_earnings` | own partner/employee rows, or `commissions.view` | `commissions.edit`; approve needs `commissions.approve` |
| `payouts` | own rows, or `payouts.view` | `payouts.edit`; approve needs `payouts.approve` |
| 12 finance tables | `financials.view` | `financials.edit` |
| `partner_bank_accounts` | owning partner, or `payouts.view` | same |
| `customer_kyc` | `kyc.view` or the customer themselves | `kyc.edit` |
| HR self-service (10 tables) | own record, team, or `hr.view` | `hr.edit` |
| HR-only (4 tables) | `hr.view` | `hr.edit` |
| System config (8 tables) | `settings.view` or super admin | `settings.configure` |
| `watchlists` | `credit.view` or `compliance.view` | `compliance.edit` |

**A partner sees their own commission and nobody else's** — enforced by
`partner_id in (select unnest(auth_partner_scope()))`, which also grants a
Master DSA visibility of its sub-partners.

**Bank account numbers** are readable only by the owning partner or by Finance.
A branch manager who can see the partner cannot see where they are paid.

### Tier 4 — Audit schema (6 tables)

| Operation | Policy |
|---|---|
| SELECT | `audit_logs.audit_view` or super admin. Plus: any user may read **their own** `login_history` |
| INSERT | **No policy.** Written only by `SECURITY DEFINER` triggers or `service_role` |
| UPDATE | **No policy — impossible** |
| DELETE | **No policy — impossible** |

With RLS forced and no permissive policy for UPDATE/DELETE, those operations
cannot be performed by any client role. That is what Phase 19's *"Audit logs
should be immutable"* means in practice, rather than as an aspiration.

The audit trigger is `SECURITY DEFINER` specifically so that a user who may
UPDATE a business row cannot suppress the resulting audit record — they hold no
INSERT right on `audit.record_changes`.

---

## 6. Per-persona summary

| Persona | Sees | Can approve |
|---|---|---|
| **Super Admin** | Everything | Everything |
| **MD / CEO / COO** | Company scope | Per `approval_matrix` |
| **CFO / Finance Manager** | All financial tables | Payouts within their band |
| **Head — Credit** | All applications; credit tables | Credit up to their band |
| **Credit Manager** | Applications in their scope | Credit ≤ ₹25L band¹ |
| **Zonal / Regional Sales Manager** | Org subtree via `org_unit_closure` | Lead reassignment |
| **Branch Manager** | Branch subtree | Branch escalations |
| **Team Leader** | Downline via `employee_hierarchy_closure` | — |
| **Relationship Manager** | Assigned leads/applications/customers | — |
| **Telecaller** | Assigned leads only | — |
| **Legal Officer** | Applications with a legal review in scope | Legal clearance |
| **Technical Officer** | Applications with a technical review in scope | Technical clearance |
| **Banking Executive** | Applications at lender stage | — |
| **HR** | All employee records | Leave, transfers |
| **Employee (self-service)** | Own attendance, leave, payslips, targets | Own leave requests |
| **Partner** | Own + sub-partner leads, applications, commission | — |
| **Customer** | Own applications, documents, tickets | — |
| **Auditor** | Read-only across audit schema | — |

¹ Thresholds live in `approval_matrix` as data, not code — see MB-02 for the
values that still need client confirmation.

---

## 7. Verified behaviour

`database/tests/rls_smoke_test.sql` asserts, against a live database:

| Assertion | Result |
|---|---|
| Anonymous `authenticated` session sees 0 customers | PASS |
| Anonymous `authenticated` session sees 0 applications | PASS |
| Super admin sees customer rows | PASS |
| Assigned RM **with no explicit permission** sees their own customer via `can_access_case()` | PASS |
| RM without `financials` permission sees 0 commission rules | PASS |

The fourth and fifth together demonstrate the two-axis model working: access
granted by *assignment* on operational data, and denied by *missing permission*
on financial data, for the same user in the same session.

---

## 8. Known limitations

1. **Column-level masking is not implemented in the database.** Phase 19 §4
   requires masking Aadhaar/PAN/bank account for users without a business need.
   RLS is row-level only. Options for Phase 05: expose masked *views* and revoke
   direct table access, or mask in the API layer. The schema supports either —
   the sensitive columns are already isolated and classified. **This is a real
   gap, not an oversight.**

2. **`auth_scope_level()` returns the widest scope across all roles.** A user
   holding both a `branch` role and a `company` role gets `company` everywhere.
   If narrower per-role scoping is needed, `user_roles.org_unit_id` /
   `department_id` already exist to express it, but the helper would need to
   evaluate scope per permission rather than globally.

3. **Policy count is high (319).** Each additional policy on a table is another
   `OR` branch the planner evaluates. Tables with many policies should be
   monitored with `EXPLAIN (ANALYZE, BUFFERS)` under production-like volumes
   before go-live.

4. **`anon` has no access at all.** Public marketing pages and the public lead
   capture form must go through an Edge Function using `service_role`, with its
   own validation and rate limiting. This is deliberate: a public lead form
   backed by a direct table grant is an open write endpoint.
