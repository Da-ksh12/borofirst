# 24 — RLS Policies (Phase 05 addendum)

Phase 05 · Step 7
**325 policies · 165 tables · RLS enabled and forced on 165/165**

> The full policy model is documented in **`19-rls-strategy.md`** (Phase 04).
> This file records what Phase 05 **added** and the IAM-specific behaviour, so
> the two are not duplicated.

---

## 1. What changed in Phase 05

Phase 04 delivered 319 policies across 160 tables. Phase 05 adds 5 tables and 6
policies:

| Table | Policies | Access |
|---|---|---|
| `user_sessions` | `user_sessions_own` (SELECT), `user_sessions_own_end` (UPDATE) | Own sessions, or `users.view` / `users.edit` |
| `auth_rate_limits` | `auth_rate_limits_admin` (SELECT) | Super admin only |
| `password_policies` | `password_policies_read`, `password_policies_write` | Read: all authenticated. Write: `settings.configure` |
| `password_history` | **none** | Deliberate — see §3 |
| `audit.authorization_denials` | `authorization_denials_read` | `audit_logs.audit_view` or super admin |

Final state: **165 tables, 325 policies, RLS enabled *and forced* on all 165.**

---

## 2. Why `auth_rate_limits` is admin-only

The table is written exclusively by `check_rate_limit()`, a `SECURITY DEFINER`
function. Clients never read it.

Allowing reads would leak account existence: querying
`auth_rate_limits WHERE subject = 'someone@example.com'` and getting a row back
confirms that address has attempted a login. That is the same enumeration leak
the uniform login error message is designed to prevent, so the table is closed.

---

## 3. Why `password_history` has no policy at all

With RLS enabled, forced, and **no permissive policy**, the table is unreachable
by every client role — `anon`, `authenticated`, everything except `service_role`.

That is the intent. Password hashes are compared inside `SECURITY DEFINER`
functions during a change operation and are never returned to a client under any
circumstances. Writing a SELECT policy — even a restrictive one — would be
strictly worse than writing none.

---

## 4. IAM helper functions and RLS

The helpers in migration 0020 (`auth_user_id()`, `has_permission()`,
`auth_team_scope()`, `can_access_case()`, …) are `SECURITY DEFINER` because they
read `users`, `roles` and `user_roles` — which are themselves RLS-protected.
Without it, a policy calling a helper would recurse into the policy that called
it.

Each pins `search_path`. An unpinned `SECURITY DEFINER` function is a
privilege-escalation vector: an attacker who can create a schema earlier in the
path can shadow a table the function reads.

### The performance contract

Helpers **must** be called as a scalar subquery:

```sql
-- CORRECT: one initPlan evaluation per statement
using ((select has_permission('leads','view')))

-- WRONG: evaluated once per row
using (has_permission('leads','view'))
```

**Array membership needs a different form.** `= any ((select fn()))` does not
work when `fn()` returns an array — PostgreSQL parses `ANY (subquery)` and tries
to compare `uuid` to `uuid[]`. The correct form, used throughout:

```sql
employee_id in (select unnest(auth_team_scope()))
```

This was caught by *executing* the migrations, not by reading them.

---

## 5. Verified enforcement

`database/tests/iam_test.sql` exercises RLS as the `authenticated` role with a
real JWT claim, not as a superuser.

| Test | Assertion | Result |
|---|---|---|
| T8 | Customer sees exactly 1 customer row, 0 commission rules | PASS |
| T8b | Master DSA sees own + sub-partner (2 rows) | PASS |
| T5 | Team Leader's scope excludes the other branch's RM | PASS |
| T6 | Indore branch manager's org scope excludes Bhopal | PASS |
| T7 | Sub-partner cannot see its Master DSA (no upward leak) | PASS |

Plus, from Phase 04's `rls_smoke_test.sql`:

| Assertion | Result |
|---|---|
| Anonymous `authenticated` session sees 0 customers | PASS |
| Anonymous `authenticated` session sees 0 applications | PASS |
| Assigned RM with **no** explicit permission still sees their customer | PASS |
| RM without `financials` permission sees 0 commission rules | PASS |

The last two together demonstrate the two-axis model: access granted by
*assignment* on operational data, denied by *missing permission* on financial
data — same user, same session.

---

## 6. Edge Functions bypass RLS — and must authorise themselves

`service_role` carries `BYPASSRLS`. Any Edge Function using it is **outside** the
RLS boundary and must perform its own check.

`supabase/functions/_shared/authorize.ts` is that check. The rule:

> A function may call `serviceClient()` only **after** `authorize()` has returned
> an allowed result.

Two properties worth naming:

**Identity comes from the JWT, never the request body.** `authorize()` resolves
the caller with `userClient(req)` — the caller's own token. A forged `user_id` in
the body cannot escalate. `revoke-other-sessions` demonstrates this: it filters
on `caller.appUserId`, not on anything the client sent. Taking it from the body
would let any caller end anyone's sessions.

**Privilege escalation is blocked explicitly.** `admin-create-user` refuses to
grant a `is_system` role unless the caller is a super admin. Without that check,
anyone holding `users.create` could mint themselves a super-admin colleague.

Denials are recorded to `audit.authorization_denials` with `surface =
'edge_function'`, using `service_role` — because the caller, by definition, lacks
the rights to write that row, and an unauthorised attempt is precisely what must
not go unrecorded.

---

## 7. Known limitations (carried forward)

These were stated in `19-rls-strategy.md` §8 and remain true:

1. **Column-level masking is not implemented.** Phase 19 §4 requires masking
   Aadhaar / PAN / bank account for users without a business need. RLS is
   row-level only. Options: masked views with direct table access revoked, or
   masking in the API layer. **Still open.**

2. **`auth_scope_level()` returns the widest scope across all roles.** A user
   holding both a `branch` role and a `company` role gets `company` everywhere.
   `user_roles.org_unit_id` / `department_id` exist to express narrower grants,
   but the helper does not yet evaluate scope per permission.

3. **325 policies is a lot.** Each is another `OR` branch for the planner. Run
   `EXPLAIN (ANALYZE, BUFFERS)` against production-like volumes before go-live.

4. **`anon` has no table access.** Public lead capture must go through an Edge
   Function with its own validation and rate limiting. A public form backed by a
   direct table grant is an open write endpoint.
