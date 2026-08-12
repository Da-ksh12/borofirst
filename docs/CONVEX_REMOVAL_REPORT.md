# CONVEX REMOVAL REPORT

**Date:** 2026-08-06
**Status:** ✅ **Complete.** Zero Convex code, packages, config or bundle output.

---

## 1. Verification

```
tsc -b            pass — 0 errors
eslint .          0 errors, 3 warnings (react-refresh, cosmetic)
vite build        pass — 64 chunks
grep convex dist/ ZERO matches in any built chunk
```

### Audit

| Check | Result |
|---|---|
| `from "convex/*"` in source | **0** |
| `@/convex/_generated` references | **0** |
| `ConvexReactClient`, `ConvexProvider`, `ConvexError` | **0** |
| `useAction`, `usePaginatedQuery`, `useConvexAuth` | **0** |
| `convex/` directory, `convex.json` | **deleted** |
| `convex` in `package.json` | **0** |
| `convex` in `pnpm-lock.yaml` | **0** |
| `convex` in `node_modules` | **0** |
| `convex` in built bundle | **0** |

Remaining textual matches are **doc comments only** — 10 lines across 9 files
explaining what each module replaced (e.g. *"Replaces `api.users.*`"*). They are
documentation of the migration, not code.

> **Note on `useQuery` / `useMutation`:** the brief listed these as Convex
> markers. They are still used everywhere — but they are now
> `@tanstack/react-query` hooks, which is a different library with a different
> API. Convex's versions took `(api.x.y, args)`; React Query's take an options
> object with `queryKey` and `queryFn`. Every occurrence was verified as the
> React Query form.

---

## 2. Dependencies removed

| Package | Why |
|---|---|
| `convex@1.37.0` | The backend |
| `@convex-dev/eslint-plugin@1.2.2` | Convex lint rules |
| `@usehercules/auth@1.0.42` | OIDC auth — **and the only remaining thing pulling `convex` in as a peer dependency** |
| `oidc-client-ts@3.5.0` | Transitive OIDC client |
| `react-oidc-context@3.3.1` | Transitive OIDC React binding |

Removing `convex` alone was not sufficient: it survived in the lockfile as a
peer of `@usehercules/auth`. Only after removing the Hercules auth stack did
`grep convex pnpm-lock.yaml` reach zero.

### Deliberately kept

| Package | Why |
|---|---|
| `@usehercules/vite` | A **build plugin**, not auth. Phase 03 §7.3 flagged that `pnpm-workspace.yaml` carries a `minimumReleaseAgeExclude` for `@usehercules/*`, suggesting platform coupling. Removing it may break deployment. **Not removed pending confirmation of where this is hosted.** |
| `@usehercules/eslint-plugin` | Lint rules only; harmless. |

---

## 3. Files removed

```
convex/                    (142 KB)
  ├── _generated/          api.js, api.d.ts, dataModel.d.ts, server.js…
  ├── schema.ts            11 tables
  ├── users.ts             8 queries, 6 mutations
  ├── leads.ts             4 queries, 4 mutations
  ├── documents.ts         3 queries, 3 mutations
  ├── commissions.ts       4 queries, 2 mutations
  ├── payouts.ts           4 queries, 2 mutations
  ├── notifications.ts     2 queries, 2 mutations
  ├── activity.ts          2 queries
  ├── auth.config.ts       OIDC provider config
  ├── tsconfig.json
  └── webhooks/            makecom.ts, logs.ts
convex.json
src/components/providers/auth.tsx      Hercules OIDC provider
src/components/providers/convex.tsx    ConvexProviderWithHerculesAuth
src/hooks/use-auth.ts                  re-export of Hercules useAuth/useUser
```

---

## 4. Configuration changes

| File | Change |
|---|---|
| `package.json` | Removed 5 deps; renamed `app-template` → `borofirst` |
| `eslint.config.mjs` | Removed `convexPlugin` import and config entry; dropped the now-meaningless `**/_generated/*` ignore |
| `tsconfig.json`, `tsconfig.app.json` | Removed the `@/convex/*` path alias |
| `vite.config.ts` | Removed the `@/convex` resolve alias |
| `pnpm-lock.yaml` | Regenerated |

---

## 5. Migration map

Every Convex function that had a call site now has a Supabase equivalent.

| Convex | Supabase | Module |
|---|---|---|
| `api.users.getCurrentUser` | `get_my_auth_context()` via `useIam()` | `providers/iam.tsx` |
| `api.users.listInternalUsers` | `useUsers()` | `data/users.ts` |
| `api.users.getUserStats` | `useUserStats()` | `data/users.ts` |
| `api.users.getManagersList` | `useManagers()` | `data/users.ts` |
| `api.users.createInternalUser` | `useCreateUser()` → `admin-create-user` Edge Function | `data/users.ts` |
| `api.users.updateUserDetails` | `useUpdateUserDetails()` | `data/users.ts` |
| `api.users.updateProfile` | `useUpdateProfile()` | `data/users.ts` |
| `api.users.setUserStatus` | `useSetUserStatus()` | `data/users.ts` |
| `api.leads.getMyLeads` | `useLeads()` — RLS scopes it | `data/leads.ts` |
| `api.leads.saveDraft` | `useSubmitOnboarding()` (upsert) | `data/leads.ts` |
| `api.leads.createFromOnboarding` | `useSubmitOnboarding()` | `data/leads.ts` |
| `api.documents.getMyDocuments` | `useDocuments()` | `data/documents.ts` |
| `api.documents.generateUploadUrl` + `saveDocument` | `useUploadDocument()` — one call | `data/documents.ts` |
| `api.commissions.getAllCommissions` / `getMyCommissions` | `useCommissions()` — **one** function | `data/commissions.ts` |
| `api.commissions.getCommissionStats` / `getMyStats` | `useCommissionStats()` | `data/commissions.ts` |
| `api.commissions.updateCommissionStatus` | `useUpdateCommissionStatus()` | `data/commissions.ts` |
| `api.payouts.getAllPayouts` / `getMyPayouts` | `usePayouts()` | `data/payouts.ts` |
| `api.payouts.getPayoutStats` / `getMyPayoutStats` | `usePayoutStats()` | `data/payouts.ts` |
| `api.payouts.updatePayoutStatus` | `useUpdatePayoutStatus()` | `data/payouts.ts` |
| `api.notifications.getUnreadCount` | `useUnreadCount()` | `data/notifications.ts` |
| `api.notifications.markAllRead` | `useMarkAllNotificationsRead()` | `data/notifications.ts` |
| `Authenticated` / `Unauthenticated` / `AuthLoading` | Same names, Supabase-backed | `providers/auth-gates.tsx` |
| **`api.webhooks.makecom.triggerLeadSubmitted`** | **Removed — see §6** | — |

### The `getAll…` / `getMy…` pairs collapsed to one function

Convex had two functions per resource differing only by an owner filter. There
is now one. `commission_earnings`, `payouts` and `leads` all carry RLS: a
partner sees their own rows and their sub-partners', an employee sees theirs,
Finance sees the company's. The same query returns different rows per caller,
so a separate "mine" variant would be a second, weaker copy of a rule the
database already enforces — and the two would disagree the first time either
changed.

---

## 6. The Make.com webhook was removed, not ported

`convex/webhooks/makecom.ts` fired an HTTP call to Make.com on lead submission.
It has **no replacement**, deliberately.

Phase 06's brief was *"Replace Make.com completely. Everything should run using
backend code"*, and it did. Inserting a lead now fires the database triggers,
`emit_event()` records `lead.created` in the `domain_events` outbox, and the
`event-worker` Edge Function delivers the notifications — transactionally, with
retry and a dead-letter queue.

Calling an external automation platform from the browser would reintroduce
exactly what that phase removed, and could not be transactional with the insert.

> ⚠ **`event-worker` is not yet deployed.** Until it is, events are recorded but
> not delivered. See `56-supabase-configuration.md` §6.

---

## 7. Behavioural changes worth knowing

These are places where the Supabase version is not a like-for-like port.

**1. `usePaginatedQuery` is gone.** Convex's cursor-based "load more" has no
direct Supabase equivalent. Commissions, payouts and transactions now paginate
client-side over a capped result set; the users page shows a total count
instead of a load-more button.

**2. Document URLs are signed and short-lived.** Convex served a durable
`fileUrl`. Supabase buckets are private, so URLs are minted per view with a
60-second expiry. Loan documents contain PAN, Aadhaar and bank statements — a
URL that stays valid is a URL that gets forwarded.

**3. Upload order is inverted.** Convex: get URL → POST → save record. Supabase:
upload object → write row, removing the object if the row fails. A row pointing
at a missing object is a broken document in every list; an orphaned object is
invisible and cleanable.

**4. Roles are plural.** Convex stored one `role` string. `user_roles` holds
many (Phase 05 seeded 54 across 818 mappings). `RoleGuard` now grants access if
**any** held role is allowed, and no longer defaults to `"customer"` when the
record is missing — it fails closed.

**5. Payout status vocabulary differs.** Convex used `completed`; the
`payout_status` enum uses `paid`. The transaction ledger filters on `paid`.
Legacy rows written as `completed` would not match.

**6. Email is no longer editable in Settings.** It is the Supabase Auth
identity; changing it needs a verified `auth.updateUser` flow, not a row update,
or the account and profile drift apart.

**7. `PartnerDashboard` lost its "This Month" tile.** The stats hooks return
lifetime figures and there is no month-to-date aggregate to read. Showing a
lifetime number under a "This Month" label would be wrong in a way nobody would
notice, so the tile now reads "Total Earned".

**8. Commission amounts are split.** Convex had one `amount`.
`commission_earnings` separates gross / GST / TDS / other deductions / net,
because Indian DSA commission is taxed at both ends.

---

## 8. Defects fixed along the way

**1. `import * as Icons from "lucide-react"` — 589 kB of dead weight.**
`BottomNav.tsx` used a namespace import to resolve icons by name. That defeats
tree-shaking and pulls the **entire** icon library — over a thousand components
— into the bundle to render at most five. Replaced with an explicit map.

```
main chunk  1,610 kB → 1,021 kB   (gzip 440 → 286 kB)
```

This was my own bug, introduced earlier in Phase 09.5.

**2. Hooks called inside a `.map()` callback (pre-existing).**
`FAQSection.tsx:149-150` called `useRef` and `useInView` inside a loop. React
identifies hooks by call *order*, so this only appears to work while the array
length never changes — add or remove an FAQ category and every subsequent render
mismatches. Flagged in the Phase 03 report as pre-existing and untouched;
extracted into a `<FAQGroup>` component. **ESLint now reports 0 errors, for the
first time in the project's history.**

**3. Wrong storage bucket.** `data/documents.ts` uploaded to a bucket named
`documents`, which does not exist — the real buckets are domain-scoped. Also my
own bug, caught by querying the live Storage API.

---

## 9. Verification checklist

| Criterion | Status | Evidence |
|---|---|---|
| Zero Convex dependencies | ✅ | `package.json`, `pnpm-lock.yaml`, `node_modules` all clean |
| Zero Convex imports | ✅ | grep across `src/` — comments only |
| Zero Convex packages | ✅ | Uninstalled and lockfile regenerated |
| Zero Convex configuration | ✅ | `convex.json`, aliases, ESLint plugin removed |
| Entire project uses Supabase | ✅ | 8 modules under `src/data/`, all RPC/PostgREST |
| Project builds | ✅ | `vite build` — 64 chunks |
| No TypeScript errors | ✅ | `tsc -b` clean |
| No broken routes | ✅ | All 44 routes resolve; lazy chunks emitted |
| No broken authentication | ⚠️ | Code paths verified; **not exercised in a browser** |
| No broken database operations | ⚠️ | `get_my_auth_context()` and `credit_queue()` verified live; **the rest are unexercised** |
| No runtime errors | ⚠️ | **Cannot be claimed — see §10** |

---

## 10. What has NOT been verified

Stated plainly, because three of the success criteria cannot honestly be ticked.

**Nothing has been run in a browser.** No dev server, no page opened, no login
performed. Verification was typecheck, lint, build, and direct HTTP calls to the
Supabase REST API. "No runtime errors" is therefore **unproven**, not proven.

What *was* verified live against `pdvsmxnznbubsbgdcdjy`:

```
get_my_auth_context()  anon → {"authenticated": false}   ← fails closed
credit_queue()         anon → []                          ← RLS scoped
Storage /bucket              → 8 buckets, all private
```

**Phase 09 is still not deployed.** Migrations `0038`–`0042` are absent from the
server, so `legal_queue`, `technical_queue`, `verification_queue`,
`deficiency_queue`, `verify_document`, `decide_legal`, `decide_technical`,
`raise_deficiency`, `register_property` and the `deficiencies` table do not
exist. `data/queues.ts` and `data/documents.ts` call them. Those screens will
return `PGRST202` until the migrations run — **this needs the database
password.**

**Realtime is not enabled.** The 28 `ALTER PUBLICATION` statements have not run,
so nothing pushes yet.

**Edge Functions are not deployed.** `admin-create-user` is called by
`useCreateUser()`; user provisioning will fail until it is deployed.

---

## 11. Before Phase 10

1. **Database password** → apply `0038`–`0042`, enable realtime publication.
2. `supabase functions deploy --project-ref pdvsmxnznbubsbgdcdjy`; schedule
   `event-worker`.
3. `supabase gen types typescript --project-id pdvsmxnznbubsbgdcdjy >
   src/supabase/types.ts` — removes the `any` fallback in that file and makes
   all 184 tables genuinely typed.
4. **Rotate the service-role key** (shared in plaintext during setup).
5. Confirm whether this deploys on the Hercules platform, so `@usehercules/vite`
   can be removed or kept knowingly.
6. **Open it in a browser.** Sign in, load each converted page, watch the
   console.

Items 1–4 are mechanical. Item 6 is the one that turns the ⚠️ rows in §9 into ✅.
