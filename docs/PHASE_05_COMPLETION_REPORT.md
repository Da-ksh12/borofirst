# PHASE 05 — COMPLETION REPORT

**Enterprise Identity & Access Management**
Date: 2026-08-05
Status: **Database and application layers complete and verified. Not wired into the running app — see §6.**

---

## 1. Verified build

Everything below was executed against a live PostgreSQL 17.2 instance from an
empty database, in filename order, with `ON_ERROR_STOP=1`.

```
.\database\apply.ps1
```

| Metric | Phase 04 | **Phase 05** |
|---|---|---|
| Tables | 160 | **165** |
| RLS policies | 319 | **325** |
| Triggers | 168 | **171** |
| Permissions | — | **142** across 16 modules |
| Roles | — | **54** (53 active) |
| Role→permission mappings | — | **818** |
| Departments | — | **12** |
| Test users | — | **35** (32 employees, 2 partners, 1 customer) |
| Migration failures | 0 | **0** |

### Test results

| Suite | Assertions | Result |
|---|---|---|
| `rls_smoke_test.sql` (Phase 04) | 9 | **all passed** |
| `iam_test.sql` (Phase 05) | 15 | **all passed** |

```
PASS T1  auth context: 142 permissions, scope=company, dept=IT
PASS T2  permission gradient: admin=142 > rm=16 > telecaller=8 > customer=7
PASS T3  has_permission() correctly separates Finance and Credit authority
PASS T4  internal auditor is strictly read-only
PASS T5  hierarchy scope: TL sees rm1 only; RSM sees both branches
PASS T6  org scope: branch isolation holds; region spans both
PASS T7  partner hierarchy is one-directional (master -> sub only)
PASS T8  RLS: customer sees own record only, zero finance rows
PASS T8b RLS: Master DSA sees own + sub-partner (2 rows)
PASS T9  rate limiting blocks on the 5th attempt and clears on success
PASS T10 role grant and revocation audited at HIGH severity
PASS T11 lockout after 5 failures, suspicious-IP flag, cleared on success
PASS T12 session idle timeout enforced; 2 sessions revoked on demand
PASS T13 authorisation denial logged with user, path and permission
PASS T14 every active role has at least one permission
PASS T15 every active user holds at least one role
```

### Frontend

| Check | Result |
|---|---|
| `tsc -b` | **Pass** |
| `vite build` | **Pass** — 2904 modules |
| ESLint on new code | **0 errors, 0 warnings** |
| Shipped JS bundle | **1,569.48 kB — unchanged** (IAM code tree-shaken; not yet imported) |
| Pre-existing lint errors | 2, in `FAQSection.tsx` — unrelated, untouched |

---

## 2. Delivered

### Migrations (3 new)

| File | Contents |
|---|---|
| `0022_iam_seed_roles_permissions.sql` | Company bootstrap, 12 departments, 142 permissions, 54 roles, 818 mappings, integrity assertion |
| `0023_auth_security_and_audit.sql` | `user_sessions`, `auth_rate_limits`, `password_policies`, `password_history`, `audit.authorization_denials`, 9 functions, IAM audit triggers, `v_user_effective_permissions`, `get_my_auth_context()` |
| `0024_seed_test_users.sql` | Org fixture (HO → Zone → Region → 2 branches), 30 designations, 35 users with a real reporting chain, partner hierarchy, number series |

### Application layer (9 new files)

| File | Purpose |
|---|---|
| `src/permissions/types.ts` | IAM types. **No role or permission union types** |
| `src/permissions/engine.ts` | `can`, `canAny`, `canAll`, `hasRole`, `inDepartment`, `hasScope`, `ownsResource`, `checkAccess` |
| `src/permissions/navigation.ts` | `NAV_REGISTRY`, `buildNavigation`, `requirementForPath` |
| `src/providers/iam-context.ts` | Context definition |
| `src/providers/iam.tsx` | Loads context via one RPC; fails closed |
| `src/hooks/use-iam.ts` | `useIam`, `usePermissions`, `useRoles`, `useDepartment` |
| `src/middleware/guards.tsx` | 7 guards + `<Can>`, with denial logging |
| `src/services/auth-service.ts` | Login, logout, reset, change, session, OTP-ready |
| `src/supabase/types.ts` | Typed IAM surface (replaces the empty placeholder) |

### Edge Functions (3 new)

| File | Purpose |
|---|---|
| `_shared/authorize.ts` | `authorize()`, `withAuthorization()` — the service_role boundary |
| `revoke-other-sessions/` | Ends other sessions after a password change |
| `admin-create-user/` | Provisions staff; blocks privilege escalation |

### Tooling and docs

`database/apply.ps1`, `database/tests/iam_test.sql`, and docs 21–25 plus this
report.

---

## 3. Success criteria — honest assessment

| Criterion | Status | Evidence |
|---|---|---|
| Supabase Authentication fully working | ⚠️ **Implemented, not verified** | No Supabase project exists |
| Login / Logout working | ⚠️ **Implemented, not verified** | Code complete and typechecked |
| Password Reset working | ⚠️ **Implemented, not verified** | Requires live email delivery |
| Session Management working | ✅ **Verified (DB)** | T12 |
| Dynamic Role System | ✅ **Verified** | 54 DB roles, no hardcoding, T2/T14 |
| Dynamic Permission Engine | ✅ **Verified** | 142 permissions, T2/T3/T4 |
| Department-based access | ✅ **Verified** | T3, `RequireDepartment` |
| Hierarchy-based access | ✅ **Verified** | T5, T6, T7 |
| Resource ownership enforced | ✅ **Verified** | T8, T8b |
| Row Level Security enabled | ✅ **Verified** | 325 policies, 165/165 forced |
| Middleware implemented | ✅ **Done** | 7 guards |
| Protected Routes | ✅ **Done, not mounted** | §6 |
| Protected APIs | ✅ **Done, not deployed** | `authorize()` + 2 functions |
| Dynamic Navigation | ✅ **Done, not mounted** | Single-registry design |
| Audit Logs working | ✅ **Verified** | T10, T11, T13 |
| Test users created | ✅ **Verified** | 35 users |
| Documentation completed | ✅ **Done** | Docs 21–25 |

**Three criteria cannot be marked complete.** "Fully working" authentication
requires a Supabase project to authenticate against; none exists (Phase 03
Blocker 2, still open). Everything verifiable without one has been verified.

---

## 4. Things worth knowing

**Rate limiting runs before the credential check.** Limiting after the password
comparison still lets an attacker test passwords at full speed.

**Login failures are indistinguishable to the user.** Wrong password,
non-existent account and locked account all return "Invalid email or password".
The audit log records the true reason. Distinguishing them turns the form into
an account-enumeration oracle.

**"Remember me" extends the absolute session lifetime only.** The 30-minute idle
timeout is unchanged, so an unattended machine still locks.

**`password_history` has no RLS policy at all.** With RLS forced and no
permissive policy, no client role can read it — which is the point. Writing even
a restrictive SELECT policy would be strictly worse than writing none.

**`admin-create-user` blocks privilege escalation explicitly.** Without the
`is_system` check, anyone holding `users.create` could mint themselves a
super-admin colleague.

**Edge Function identity comes from the JWT, never the request body.**
`revoke-other-sessions` filters on `caller.appUserId` resolved from the verified
token. Taking it from the body would let any caller end anyone's sessions.

**Navigation and route guards read one registry.** A route cannot be hidden from
the menu yet left reachable, because both derive from the same declaration. The
old `NAV_STRUCTURE`-keyed-by-role approach kept two lists in sync by hand.

**The client engine is not a security boundary.** It decides what to render. RLS
and `authorize()` decide what is permitted. `ownsResource()` deliberately
under-reports (it cannot evaluate branch/team scope client-side) so it errs
toward hiding a usable button rather than showing a broken one.

---

## 5. Deviations from the brief

| Brief item | What was done | Why |
|---|---|---|
| Role: `Collections` | Seeded **inactive** | Borofirst is a Corporate DSA; the *lender* services and collects. An active role would imply an operation the company does not perform |
| Role: `CA` | Modelled as partner category `CA_PARTNER` | Chartered Accountant is a partner type in the documentation, not a staff role |
| Role: `Admin` | Split into `system_admin` + executive roles | A single "Admin" was too coarse for the documented approval matrices |
| Roles: `Sales`, `Operations`, `Finance`, `Bank`, `Legal`, `Technical`, `HR`, `Support` | Modelled as **departments** with specific roles inside | They are departments in the documentation. `RequireDepartment()` covers the department-level check |
| `/docs/21-authentication.md` | Created as requested | ⚠️ Collides with `21-missing-business-information.md` from Phase 04. A rename was proposed and declined, so both share the `21-` prefix |

---

## 6. Cutover — the one remaining step

The IAM system is **not mounted**. `DefaultProviders` still wires Hercules Auth
and Convex.

### Why not

Two independent reasons, both blocking:

1. **Convex needs Hercules JWTs.** 28 files still use
   `ConvexProviderWithHerculesAuth`. Swapping the auth provider breaks the data
   layer for the entire running app.
2. **There is no Supabase project.** Even with the swap done, nobody could sign
   in — so the app would be unusable rather than merely different.

Mounting it now would trade a working application for a broken one. This is the
same reasoning recorded in `PHASE_03_MIGRATION_REPORT.md` §4, and it has not
changed.

### The cutover, once a project exists

```
1. Create the Supabase project; populate .env
   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY

2. Flip SUPABASE_REQUIRED = true in src/lib/env.ts

3. Apply migrations (skip 0000):
   for f in database/migrations/00[0-2]*.sql; do psql "$DB_URL" -f "$f"; done

4. Create auth identities for the seeded test users
   (Auth Admin API — passwords cannot be set by SQL)

5. Regenerate types:
   supabase gen types typescript --project-id <ref> > src/supabase/types.ts

6. Deploy Edge Functions:
   supabase functions deploy revoke-other-sessions
   supabase functions deploy admin-create-user

7. In src/components/providers/default.tsx:
   - <AuthProvider>  ->  <SupabaseAuthProvider>
   - add <IamProvider> inside it
   - remove <ConvexProvider>

8. Port the 28 Convex call sites (Phase 03b), then delete
   src/lib/permissions.ts and src/lib/nav.ts — both superseded
```

Steps 1–6 are safe and reversible. Step 7 is the point of no return and should
follow, not precede, step 8's data-layer port.

---

## 7. Open items

### Blocking

1. **No Supabase project.** Unchanged since Phase 03. You indicated credentials
   will be supplied manually — everything is ready to receive them.
2. **Hosting question unresolved.** `@usehercules/vite` is a *build plugin*.
   Whether it can be removed determines whether the cutover is safe, and it also
   gates security headers (CSP, HSTS) which are host-level, not bundle-level.

### Carried forward from Phase 04

3. **Column-level masking not implemented.** Phase 19 §4 requires masking
   Aadhaar/PAN/bank account for users without a business need. RLS is row-level
   only. Options: masked views with direct grants revoked, or masking in the API.
4. **`auth_scope_level()` returns the widest scope across all roles.** A user
   holding both `branch` and `company` roles gets `company` everywhere.
5. **325 policies** — profile with `EXPLAIN (ANALYZE, BUFFERS)` at realistic
   volumes before go-live.

### New in Phase 05

6. **MFA is modelled but not enforced.** `password_policies.mfa_required_role_codes`
   lists 10 privileged roles; `users.mfa_enabled` exists. The enrolment flow and
   the enforcement check are not built — Supabase MFA must be enabled first.
7. **Password history is stored but not checked.** The table and policy exist;
   the comparison must run inside an Edge Function on password change, because
   Supabase Auth owns the hash and the client never sees it.
8. **Test user passwords are not set.** `0024` creates `public.users` rows and
   links them; passwords must be created through the Auth Admin API. A companion
   script is referenced but cannot be written meaningfully without a project.

---

## 8. Files changed

| Category | Count |
|---|---|
| Migrations added | 3 |
| Application files added | 8 |
| Application files modified | 1 (`src/supabase/types.ts` — placeholder replaced) |
| Edge Functions added | 3 |
| Test files added | 1 |
| Test files modified | 1 (`rls_smoke_test.sql` — upsert for the now-seeded permission) |
| Tooling added | 1 (`database/apply.ps1`) |
| Docs added | 6 |
| **Existing UI files modified** | **0** |

No page, layout, route or component was touched. The shipped bundle is
byte-identical to Phase 03's.
