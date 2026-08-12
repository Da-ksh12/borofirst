# 22 — Role System

Phase 05 · Steps 2, 3, 5
**54 roles · 12 departments · database-driven, zero hardcoding**

---

## 1. The rule

> "Do NOT hardcode roles. Roles must come from the database."

Honoured literally. There is **no** `type Role = 'admin' | 'manager' | …` union
anywhere in the Phase 05 code. `src/permissions/types.ts` declares:

```ts
export type RoleCode = string;
export type PermissionCode = string;
```

A union type would put the catalogue back in the JavaScript bundle and require a
release every time the business adds a role. Codes are plain strings, validated
at runtime against what the database actually returned.

> **Legacy:** `src/lib/permissions.ts` still contains a hardcoded 9-role union
> from the pre-migration app. It is untouched because the current UI imports it.
> It is superseded by this system and is deleted at cutover — see
> `PHASE_05_COMPLETION_REPORT.md` §Cutover.

---

## 2. Two orthogonal axes

Authorisation is the conjunction of two independent decisions. Conflating them
is the usual source of RBAC bugs.

| Axis | Question | Stored in |
|---|---|---|
| **Permission** | *Which action?* | `permissions` → `role_permissions` → `user_roles` |
| **Scope** | *Over which rows?* | `roles.scope_level` + closure tables |

A Credit Manager and a Credit Executive may both hold `credit.view`; what differs
is how many files they see. A Branch Manager and an RM may both see one branch;
what differs is whether they may approve.

### Scope levels

| `scope_level` | Row visibility | Resolved by |
|---|---|---|
| `self` | Own / directly assigned rows | direct id match |
| `team` | Self + entire downline | `employee_hierarchy_closure` |
| `branch` | Own org-unit subtree | `org_unit_closure` |
| `department` | Own department | `employees.department_id` |
| `company` | Everything | — |

Partners get a third closure: `partner_hierarchy_closure`, so a Master DSA sees
its sub-partners (verified, test T7 — and confirmed one-directional: a
sub-partner cannot see upward).

---

## 3. Role catalogue

54 roles seeded by `0022_iam_seed_roles_permissions.sql`, all derived from the
business documentation.

### Platform (2)
`super_admin`, `system_admin` — both `is_system = true`, so administrators
cannot delete or rename them.

### Executive (5)
`md`, `ceo`, `coo`, `cfo`, `cto` — scope `company`.
*Ref: Executive Management Organization Structure.*

### Department heads (10)
`head_sales`, `head_credit`, `head_operations`, `head_banking`, `head_legal`,
`head_technical`, `head_hr`, `head_compliance`, `head_cs`, `head_partner`.

### Sales hierarchy (11)
`nsm` → `zsm` → `rsm` → `bsm` → `asm` → `branch_manager` → `team_leader` →
`srm` → `rm` → `sales_executive` → `telecaller`.
Scope narrows down the chain: `company` → `branch` → `team` → `self`.
*Ref: National Sales & Partner Organization Structure.*

### Credit (4)
`senior_credit_manager`, `credit_manager`, `credit_analyst`, `credit_executive`.

### Operations (3) · Banking (2) · Legal (2) · Technical (2)
`operations_manager`, `operations_executive`, `login_executive`;
`banking_manager`, `banking_executive`;
`legal_manager`, `legal_officer`;
`technical_manager`, `technical_officer`.

### Finance (4)
`finance_manager`, `accounts_manager`, `payout_manager`, `accounts_executive`.

### HR (2) · Customer Success (2) · Compliance (2)
`hr_manager`, `hr_executive`; `cs_manager`, `support_executive`;
`compliance_officer`, `internal_auditor`.

### External (2)
`partner`, `customer` — `principal_type` distinguishes them, and scope `self`
plus RLS confines them to their own rows.

### Inactive (1)
`collections` — seeded with `is_active = false`. See §6.

---

## 4. Departments

12 departments per the Department Structure Manual:

Sales · Partner · Credit · Operations · Banking · Legal · Technical · Finance ·
HR · Customer Success · IT · Compliance & Audit

> **IT** and **Compliance & Audit** are marked *"(Recommended Addition)"* in the
> source document — proposed, not existing. They are seeded, and flagged as such
> in the row description. Tracked as **MB-16**.

### The chain

```
Organization (companies)
    └── Org Unit  (company → zone → region → area → branch)
            └── Department
                    └── Designation
                            └── Employee ── reports to ──> Employee
                                    └── User ── granted ──> Role(s)
```

`user_roles` carries optional `org_unit_id` / `department_id` to narrow a grant,
and `valid_from` / `valid_until` for temporary elevation (covering a manager on
leave) — which is auditable rather than a permanent grant nobody revokes.

---

## 5. Role → permission mapping

`role_permissions` is many-to-many: one role has many permissions; one permission
belongs to many roles.

Mappings are declared in 0022 as `(role_code, pattern)` pairs where a pattern is:

| Pattern | Expands to |
|---|---|
| `leads.view` | that one permission |
| `leads.*` | every action on `leads` |
| `*` | everything (`super_admin` only) |

**Wildcards are expanded at seed time into concrete rows.** The client therefore
always receives an explicit list, and never re-expands a wildcard itself — a UI
bug cannot invent a permission the database did not grant.

Result: **818 role→permission rows.**

### Measured gradient (IAM test T2)

| Role | Permissions |
|---|---|
| `super_admin` | 142 |
| `rm` | 16 |
| `telecaller` | 8 |
| `customer` | 7 |

Test T2 asserts this ordering is strict, which catches the classic regression
where a mapping bug quietly grants everyone everything.

---

## 6. Deviations from the Phase 05 brief

The brief listed example roles. Three needed a judgement call:

**`Collections`** — seeded but **inactive**. Borofirst is a Corporate DSA: the
*lender* services and collects on the loan. Creating an active Collections role
would imply an operation the company does not perform. The row exists so the
code is present if the business ever changes; it grants nothing today.

**`CA`** — in the documentation, Chartered Accountant is a **partner category**
(`CA_PARTNER`), not an internal role. Modelled there rather than as a staff role.

**`Admin`** — split into `system_admin` (configuration and user administration)
and the executive roles. A single undifferentiated "Admin" was too coarse for the
documented approval matrices.

**`Sales` / `Operations` / `Finance` / `Bank` / `Legal` / `Technical` / `HR` /
`Support`** — these are *departments* in the documentation, not roles. They are
modelled as departments, with specific roles inside each. `RequireDepartment()`
covers the department-level check.

---

## 7. Verification

| Test | Assertion | Result |
|---|---|---|
| T2 | Permission counts strictly ordered by seniority | PASS |
| T3 | Finance cannot approve credit; Credit cannot approve payouts | PASS |
| T4 | `internal_auditor` holds **zero** mutating permissions | PASS |
| T5 | Team Leader sees own report, not the other branch's RM | PASS |
| T6 | Indore manager cannot see Bhopal; RSM sees both | PASS |
| T7 | Master DSA sees sub-partner; sub-partner cannot see upward | PASS |
| T14 | Every active role has ≥ 1 permission (no dead roles) | PASS |
| T15 | Every active user holds ≥ 1 role (no orphans) | PASS |

T3 and T4 are the ones worth keeping: T3 proves departmental authority is
genuinely separated, and T4 proves a read-only role is actually read-only —
both are failure modes that a permission *count* would not catch.
