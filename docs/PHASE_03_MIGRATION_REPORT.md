# PHASE 03 — MIGRATION REPORT

**Status: Phase 03a COMPLETE (additive foundation). Phase 03b BLOCKED (cutover).**
**Date:** 2026-08-04
**Scope:** Hercules Auth + Convex → Supabase (Auth, PostgreSQL, Storage, Realtime, Edge Functions)

---

## 0. Executive summary

The phase was split in two because, as originally written, it could not succeed — TASK 3
("remove Convex, do not create business tables") directly contradicts TASK 10 ("project builds,
no broken imports") and the success criterion "UI remains identical". See §4.

**Phase 03a — delivered.** The complete Supabase foundation now exists alongside Convex.
Convex and Hercules remain live and untouched, so nothing broke.

**Verified outcome:**

| Check | Result |
|---|---|
| `tsc -b` typecheck | **Pass** |
| `vite build` | **Pass** — 2904 modules |
| ESLint (new code) | **Clean** — 0 errors, 0 warnings |
| Shipped JS bundle | **1,569,479 bytes — byte-identical to baseline** |
| Supabase code in bundle | **None** — fully tree-shaken (verified by string search) |
| Existing runtime files modified | **Zero** |

The last three rows are the evidence that "UI remains identical" actually holds, rather than
being asserted. No Supabase module is imported by any entry path yet, so the production bundle
is unchanged.

**Phase 03b — not started.** The cutover (removing Convex/Hercules) requires four decisions
that are the client's to make. See §6.

---

## 1. Current-state inventory (TASK 1 — complete)

### 1.1 Stack as found

| Concern | Implementation |
|---|---|
| Auth | `@usehercules/auth` (OIDC via `oidc-client-ts` / `react-oidc-context`) |
| Auth→backend bridge | `ConvexProviderWithHerculesAuth` |
| Database | Convex — 11 tables, 30 indexes |
| Backend functions | ~45 exports across 8 modules |
| File storage | Convex file storage (`ctx.storage`) |
| Scheduler | Convex durable scheduler (`ctx.scheduler.runAfter`) |
| Realtime | Convex implicit reactivity (every `useQuery` is a live subscription) |
| Build plugin | `@usehercules/vite` — **a build plugin, not auth** |

### 1.2 Convex tables

`users`, `leads`, `documents`, `kyc`, `commissions`, `payouts`, `bank_process`,
`notifications`, `partner_profiles`, `webhook_logs`, `activity_logs`.

Identity is keyed on `users.tokenIdentifier` (the OIDC subject) via the `by_token` index.
Every authorisation decision resolves the caller through that index.

Note `users.tokenIdentifier` also carries a provisioning convention: pre-created internal users
are stored as `pending:{email}` and promoted to the real token on first login
(`convex/users.ts:50-69`). **This promotion logic must be reproduced in Phase 03b**, or
pre-provisioned staff accounts will silently duplicate instead of linking.

### 1.3 Backend function surface

| Module | Queries | Mutations | Actions |
|---|---|---|---|
| `users.ts` | 8 | 6 | – |
| `leads.ts` | 4 | 4 | – |
| `documents.ts` | 3 | 3 | – |
| `commissions.ts` | 4 | 2 | – |
| `payouts.ts` | 4 | 2 | – |
| `notifications.ts` | 2 | 2 | – |
| `activity.ts` | 2 | – | – |
| `webhooks/makecom.ts` | – | – | 2 (`"use node"`, scheduler + retry) |
| `webhooks/logs.ts` | 2 internal | 2 internal | – |

### 1.4 Frontend coupling

**28 source files** import `convex/react`, `@/convex/_generated/*`, or `@usehercules/*`.
Four patterns, each needing different treatment:

1. `useQuery(api.x.y, {})` — live-updating. ~25 call sites.
2. `usePaginatedQuery(...)` — cursor pagination, returns `{ results, status, loadMore }`. 8 sites.
3. `<Authenticated>` / `<Unauthenticated>` / `<AuthLoading>` — declarative gates. ~10 sites.
4. `useMutation` / `useAction` — imperative writes. ~15 sites.

---

## 2. Migration mapping (TASK 1 deliverable)

| Convex capability | Supabase target | Difficulty | Status |
|---|---|---|---|
| `defineTable` + validators | SQL DDL + generated types | Low | Phase 03b |
| `.index(...)` | `CREATE INDEX` | Low | Phase 03b |
| `ctx.db.query().withIndex()` | `.from().select().eq()` | Low | Phase 03b |
| `query` / `mutation` | Repository functions | Medium | Phase 03b |
| Role checks in function bodies | **RLS policies** | **High** | Phase 03b |
| `internalQuery` / `internalMutation` | Edge Function + `service_role` | Medium | **Seam built** (`_shared/supabase.ts`) |
| `action` + `"use node"` | Edge Function (Deno) | Medium | **Scaffold built** |
| `ctx.storage.generateUploadUrl()` | `createSignedUploadUrl()` | Medium | **Built** (`src/supabase/storage.ts`) |
| `ctx.storage.getUrl()` | `createSignedUrl()` | Low | **Built** |
| `ctx.scheduler.runAfter()` | **No equivalent** | **High** | §2.1 — unresolved |
| Implicit `useQuery` reactivity | `postgres_changes` channels | **High** | **Seam built** (`src/supabase/realtime.ts`) |
| `usePaginatedQuery` | `.range()` / keyset | **High** | Phase 03b |
| `<Authenticated>` etc. | Custom gates | Low | **Built** (`src/providers/auth-gates.tsx`) |
| `ConvexError({code})` | `AppError` | Low | **Built** (`src/lib/errors.ts`) |
| Hercules `useAuth`/`useUser` | `useSupabaseAuth`/`useSupabaseUser` | Medium | **Built** (`src/hooks/use-supabase-auth.ts`) |

### 2.1 The scheduler gap — unresolved, needs a decision

`convex/webhooks/makecom.ts` implements a durable retry chain: 3 attempts, 30s → 5min
exponential back-off, each attempt re-scheduled via `ctx.scheduler.runAfter` and persisted to
`webhook_logs`.

Supabase has no managed durable scheduler. Options:

- **`pg_cron` + jobs table** — a worker polls due jobs. Self-contained, no new vendor. *Recommended.*
- **`pg_net`** — fire-and-forget HTTP from Postgres; retry/back-off still hand-built.
- **External queue** (QStash, Inngest) — most capable, adds vendor + cost.

This is new engineering, not a port. It should be scoped as its own task.

### 2.2 The reactivity gap — the largest hidden cost

In Convex, `useQuery` is a live subscription; no subscription code exists in this repo because
Convex provides it implicitly. Supabase `.select()` is a one-shot fetch.

**Consequence:** the UI can look pixel-identical yet *behave* differently — stale figures where
they previously updated live. This is the most likely way the migration silently regresses.

`src/supabase/realtime.ts` provides the single seam for opting back in, but the decision must be
made **per page**, deliberately. It is not automatic.

---

## 3. Work completed in this phase (Phase 03a)

### 3.1 Files added — 26

**Supabase client layer**
| File | Purpose |
|---|---|
| `src/supabase/client.ts` | Typed browser singleton. Returns `null` when unconfigured rather than throwing at import — a throw would kill the app while Convex still serves it |
| `src/supabase/types.ts` | `Database` type placeholder. **No business tables declared**, per phase constraint |
| `src/supabase/storage.ts` | 8 bucket definitions + signed upload/download helpers (TASK 4) |
| `src/supabase/realtime.ts` | Channel subscribe/cleanup helpers, no business subscriptions (TASK 5) |

**Auth (built, deliberately not wired)**
| File | Purpose |
|---|---|
| `src/providers/auth-context.ts` | Context + types |
| `src/providers/supabase-auth.tsx` | Provider: session restore, `onAuthStateChange`, password/OTP sign-in, sign-out, refresh |
| `src/providers/auth-gates.tsx` | `<Authenticated>` / `<Unauthenticated>` / `<AuthLoading>` |
| `src/hooks/use-supabase-auth.ts` | `useSupabaseAuth()`, `useSupabaseUser()` |
| `src/middleware/protected-route.tsx` | Auth-only route guard, preserves attempted destination |

**Developer infrastructure (TASK 9)**
| File | Purpose |
|---|---|
| `src/lib/env.ts` | Zod validation. Supabase vars optional while no project exists; `SUPABASE_REQUIRED` flag flips it to a hard gate |
| `src/lib/logger.ts` | Scoped, level-filtered logger |
| `src/lib/errors.ts` | `AppError` + Postgres/PostgREST code mapping + safe user messages |
| `src/lib/toast.ts` | Sonner wrapper that never leaks raw backend errors to the UI |
| `src/components/ErrorBoundary.tsx` | Render-error boundary, reuses existing design tokens |
| `.env.example` | Documents every variable, marks legacy vs. new |

**Edge Functions (TASK 6)**
| File | Purpose |
|---|---|
| `supabase/config.toml` | Local dev configuration |
| `supabase/functions/_shared/cors.ts` | Origin allow-list + preflight |
| `supabase/functions/_shared/response.ts` | `ok()` / `fail()`, error codes mirroring `src/lib/errors.ts` |
| `supabase/functions/_shared/supabase.ts` | `userClient()` (RLS applies) vs `serviceClient()` (bypasses RLS) — the trust boundary replacing `internalMutation` |
| `supabase/functions/health/index.ts` | Reference function proving the toolchain; no business logic |
| `supabase/migrations/0001_storage_buckets.sql` | Creates 8 buckets. Private buckets get **no** client policy, so all access is denied until the role model exists |

**Project structure (TASK 8)** — 11 directories, each with a `README.md` stating its contract
and which phase fills it: `app`, `modules`, `services`, `repositories`, `types`, `utils`,
`server`, `events`, `permissions`, `workflows`, `notifications`.

Empty directories are not tracked by git and unlabelled scaffolding invites misuse, so each
carries its contract in writing instead.

### 3.2 Files modified — 2 (neither affects runtime)

| File | Change | Why |
|---|---|---|
| `eslint.config.mjs` | Added `supabase/functions/**` to `globalIgnores` | Deno code (`jsr:` imports, `Deno` globals) produces false positives under the browser config |
| `.gitignore` | Added `!.env.example` | `.env*` was excluding the template, which carries no secrets and must be committed |

**No file under `src/`, `convex/`, `index.html`, `vite.config.ts` or `package.json` scripts was
modified.** The running application is untouched.

### 3.3 Files removed — none
### 3.4 Dependencies removed — none
### 3.5 Dependencies added — 1

`@supabase/supabase-js@2.111.0` — present in `package.json`, contributes **0 bytes** to the
bundle (verified: no `supabase` string in the built JS).

### 3.6 Tooling note

`pnpm` was not installed. Per instruction, it was installed to **`F:\tooling`** (not
`C:\Program Files`), with store and cache also on F:. Invoke as:

```
node F:\tooling\node_modules\pnpm\bin\pnpm.cjs <command>
```

---

## 4. Why the phase was split

- TASK 3: *"Remove Convex Database… **Do NOT create business tables yet.**"*
- TASK 10: *"Verify: Project builds ✔ No broken imports ✔ Types compile ✔"*
- Success criteria: *"UI remains identical."*

These cannot all hold. 28 files import `api` from `@/convex/_generated/api.js`. Remove Convex
without a replacement data layer and:

1. Imports resolve to nothing → **build fails** (fails TASK 10).
2. `RoleGuard` (`src/components/RoleGuard.tsx:20`) reads `user === undefined` as "loading" →
   **every protected route renders a permanent skeleton**.
3. `Sidebar`, `TopNav`, all 9 dashboard shells and the landing gates render empty.
4. Result is a **blank shell**, not an identical UI.

A backend cannot be removed while keeping the UI identical *and* declining to build its
replacement. Phase 03a therefore delivers everything that does not require that trade-off.

---

## 5. Remaining work (Phase 03b)

Ordered so the app is never without a working backend (strangler pattern):

1. Provision the Supabase project; populate `.env`; flip `SUPABASE_REQUIRED` in `src/lib/env.ts`
2. Apply `0001_storage_buckets.sql`; deploy the `health` function to prove the toolchain
3. **`users` table + RLS first** — everything depends on identity
4. Port auth: `tokenIdentifier` → `auth.uid()`, including the `pending:{email}` promotion rule (§1.2)
5. Swap `AuthProvider` → `SupabaseAuthProvider` in `DefaultProviders`; mount `ErrorBoundary`
6. Port domains in order: leads → documents → commissions → payouts → notifications → activity.
   Per domain: table + RLS → repository → flip call sites → verify UI unchanged
7. Replace `usePaginatedQuery` (8 sites) with keyset pagination
8. Decide reactivity per page (§2.2) and subscribe via `src/supabase/realtime.ts`
9. Rebuild the scheduler (§2.1) and port the Make.com webhook
10. Only when nothing imports Convex: delete `convex/`, drop `convex` and `@usehercules/auth`

---

## 6. Known issues

1. **Pre-existing lint errors** — `src/pages/_components/landing/FAQSection.tsx:149-150`,
   hooks called inside a callback (`react-hooks/rules-of-hooks`). Present before this phase,
   in a file not touched here. `pnpm lint` therefore exits non-zero. Unrelated to the migration;
   worth fixing separately. *Caveat: no pre-change lint baseline was captured, though the only
   ESLint change made was adding an ignore path for `supabase/functions`.*

2. **CSS grew by ~90 bytes** (139.42 → 139.51 kB). Tailwind scans `src/**/*.tsx` for class names
   and picked up utility classes in the two new components. Adds unused rules only; nothing
   renders them, so there is no visual change.

3. **`VITE_HERCULES_WEBSITE_ID` is undefined**, producing a build warning from `index.html`.
   Pre-existing. Added to `.env.example`.

4. **No `/docs` directory existed** despite the instruction to read it. Business documentation
   is 29 `.docx` files in `borofirst files/`, analysed in the prior phase. No Phase 01/02
   output documents exist on disk.

5. **All 8 Supabase projects in the account are `INACTIVE`** (paused), and none is Borofirst's.

---

## 7. Decisions required to start Phase 03b

1. **Supabase project** — create new (billable) or use an existing ref?
   If new: which organisation, region (`ap-south-1` suggested for India), and project name?
   *Not created here: provisioning is billable and outward-facing.*

2. **Credentials** — provide `.env` with `VITE_CONVEX_URL` and Hercules OIDC values, **or**
   confirm the Convex deployment is disposable. This determines whether existing data must be
   migrated; without the URL there is no way to export it.

3. **Hosting** — is this app deployed on the Hercules platform? `@usehercules/vite` is a build
   plugin, and `pnpm-workspace.yaml` carries a `minimumReleaseAgeExclude` for `@usehercules/*`,
   which suggests platform coupling. Removing it may break deployment even though the app
   builds locally. **Not removed pending confirmation.**

4. **Reactivity policy (§2.2)** — for each screen, is live-updating required, or is
   fetch-on-navigate acceptable? Materially changes Phase 03b effort.

5. **Scheduler approach (§2.1)** — `pg_cron`, `pg_net`, or an external queue?
