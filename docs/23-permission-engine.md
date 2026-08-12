# 23 — Permission Engine

Phase 05 · Steps 4, 6, 8, 10
**142 permissions across 16 modules**

---

## 1. Security boundary — read this first

Everything in `src/permissions/` decides what to **render**. It is not a security
boundary. Anyone can edit the JavaScript bundle.

The boundaries are:

1. **Row Level Security** in PostgreSQL (migration 0021, 325 policies)
2. **`authorize()`** inside Edge Functions that hold `service_role`

The client engine exists so an unauthorised user sees a clean "access denied"
instead of a screen of failed queries — and so the attempt is recorded. Never
move an authorisation decision here to save a round trip.

---

## 2. Permission format

`<resource>.<action>` — e.g. `leads.approve`, `payouts.view`.

### Actions

`view` · `create` · `edit` · `delete` · `approve` · `reject` · `export` ·
`print` · `download` · `configure` · `audit_view` · `assign`

*Ref: Phase 20 §2 Permission Types.*

### Distribution

| Module | Permissions | Module | Permissions |
|---|---|---|---|
| `iam` | 24 | `dms` | 12 |
| `finance` | 17 | `hr` | 11 |
| `crm` | 16 | `system` | 8 |
| `los` | 16 | `support` | 6 |
| `compliance` | 5 | `partner` | 5 |
| `reports` | 5 | `credit` | 4 |
| `legal` | 4 | `technical` | 4 |
| `banking` | 3 | `operations` | 2 |

**Total: 142.**

Generated in 0022 from a `(module, resource, actions[])` matrix rather than
written out row by row, so the catalogue stays gap-free — every resource gets
exactly the actions declared for it.

---

## 3. Integrity check

Migration 0022 ends with an assertion that **every permission code referenced by
an RLS policy actually exists**:

```sql
if v_missing is not null then
  raise exception 'RLS policies reference permission codes that do not exist: %', v_missing;
end if;
```

This matters because a policy checking `has_permission('payouts','approve')`
against a permission that was never seeded does not error — it silently returns
false and denies everyone, forever. The migration fails loudly instead. 46 codes
are asserted.

---

## 4. Client API

```ts
const p = usePermissions();

p.can("leads", "create")            // resource + action
p.has("payouts.approve")            // full code
p.canAny(["a.view", "b.view"])      // any one
p.canAll(["a.view", "a.edit"])      // all
p.actionsFor("leads")               // ["view","create","edit",...]

p.hasRole("credit_manager")
p.hasAnyRole(["rm", "srm"])
p.isSuperAdmin
p.isManager                         // scope >= team

p.inDepartment("CREDIT")
p.hasScope("branch")
p.owns({ assignedToEmployeeId, partnerId, customerId })
p.check({ permissions, roles, departments, minScope, resource })
```

`usePermissions()` is memoised on the resolved context, so the object identity is
stable across renders.

---

## 5. Resource ownership (Step 6)

`ownsResource()` is the client mirror of the database's `can_access_case()`.

### It is deliberately incomplete

The browser does not hold the org-unit or team closure sets, so the `branch` and
`team` branches **cannot** be evaluated client-side. `ownsResource()` therefore
answers only what it can answer with certainty and returns `false` where the
database might still say yes.

That asymmetry is intentional:

- **False negative** → hides a button the user could have pressed. Recoverable.
- **False positive** → shows a button that then fails against RLS. Confusing, and
  it leaks the existence of a record.

Use it for "is this obviously mine?", never as the last word. For staff routes,
pair it with a permission guard.

### Ownership matrix (enforced by RLS, mirrored here)

| Principal | Sees |
|---|---|
| Customer | Own data only |
| Partner | Own leads + sub-partner leads (Master DSA) |
| Employee | Assigned records |
| Manager | Team records (`employee_hierarchy_closure`) |
| Branch/Region head | Org subtree (`org_unit_closure`) |
| Department head | Department records |
| Executive / Admin | Organisation |
| Super Admin | Everything |

---

## 6. Guards (Step 8)

`src/middleware/guards.tsx`

| Guard | Requires |
|---|---|
| `<RequireAuth>` | A session |
| `<RequirePermission resource action>` | `resource.action` |
| `<RequireAnyPermission codes>` | Any one code |
| `<RequireRole roles>` | Any one role |
| `<RequireDepartment departments>` | Membership of one |
| `<RequireManager>` | Scope ≥ `team` |
| `<RequireOwnership resource>` | Ownership |
| `<Can …>` | Inline render, **no** redirect or audit |

`<Can>` is for hiding buttons. The `Require*` guards are for routes: they
redirect or show a denial page, **and record the attempt**.

### Denial logging

Every route-guard denial writes to `audit.authorization_denials` with the user,
path, required permission and reason. It is fire-and-forget and never throws — an
audit failure must not turn a 403 into a crash.

A spike for one user is the clearest available signal of credential compromise or
privilege probing. Verified by IAM test T13.

---

## 7. Dynamic navigation (Step 10)

> "No hidden-but-accessible routes."

`src/permissions/navigation.ts` holds **one** registry, `NAV_REGISTRY`, where
each route declares its requirement once. Two functions read it:

- `buildNavigation(ctx)` → the menu
- `requirementForPath(path)` → the route guard

Because both derive from the same declaration, a route **cannot** be hidden from
the menu yet left reachable. That property is structural, not a convention
someone must remember.

The previous approach — a hardcoded `NAV_STRUCTURE` keyed by role in
`src/lib/nav.ts`, with route guards declared separately — could drift, because
the menu and the guard were two lists that had to be kept in sync by hand.

`reachablePaths(ctx)` returns everything a context can reach, so a test can
assert that e.g. a telecaller's reachable set contains no `/payouts`.

---

## 8. Composite evaluation

`checkAccess(ctx, requirement)` evaluates, in order:

1. Context exists and user is `active` → else `inactive_user`
2. `super_admin` → allow (matches `is_super_admin()` in the RLS helpers)
3. `permissions` — all required → else `missing_permission`
4. `anyPermission` — one required → else `missing_permission`
5. `roles` — one required → else `missing_role`
6. `departments` — one required → else `wrong_department`
7. `minScope` → else `out_of_scope`
8. `resource` ownership → else `not_owner`

The returned `reason` values map exactly onto
`audit.authorization_denials.denial_reason`, so a denial is logged with a
machine-readable cause rather than free text.

---

## 9. Fail-closed behaviour

| Situation | Result |
|---|---|
| Context still loading | Deny (guard renders a spinner) |
| `get_my_auth_context()` errors | Deny — context set to `null` |
| Supabase unconfigured | Deny — no context |
| User status ≠ `active` | Deny with `inactive_user` |
| Signed in, no `users` row | Deny; warning logged |

An unreadable permission set grants nothing. The alternative — treating an error
as "allow and let RLS sort it out" — would render UI the user cannot use and leak
the shape of the application.
