# PHASE 09.5 — COMPLETION REPORT

**Platform Foundation — Supabase Cutover, Design System, Realtime**
Date: 2026-08-06
Status: **Partially complete.** Foundation delivered and verified. Three items
blocked on credentials I do not have; page conversion is roughly one-third done.

---

## 1. The finding that shaped this phase

The brief assumed the app was on Supabase and needed polishing. It was not.

**Phase 03 was split into 03a (build alongside Convex) and 03b (cut over).
03a shipped. 03b never ran** — it was blocked on a Supabase project existing.
Six phases of database work (184 tables, 412 functions, 78 passing assertions)
were built and validated against local PostgreSQL while the application still
ran on **Convex and Hercules OIDC**.

A second finding: **31 of 65 pages were static shells** — `count={0}` tiles,
empty tables, no data fetching at all.

So the real content of this phase was the cutover, not a polish pass.

---

## 2. Verified

```
tsc -b        pass
vite build    pass — 60+ chunks
```

Against the live project `pdvsmxnznbubsbgdcdjy`:

```
REST /rest/v1/            service_role → 200, full OpenAPI spec
                          anon         → 401 (correct — service-only endpoint)
RPC  get_my_auth_context  anon         → {"authenticated": false}   ← fails closed
RPC  credit_queue         anon         → []                         ← RLS scoped
Storage /bucket           service_role → 8 buckets, all private
```

The last two are the ones that matter. `get_my_auth_context()` returning
`{"authenticated": false}` rather than erroring, and `credit_queue()` returning
`[]` rather than every row, together show RLS is applied and the permission
layer fails closed for an unauthenticated caller.

---

## 3. Objectives

| # | Objective | Status |
|---|---|---|
| 1 | Connect Supabase project | ✅ `.env`, client, verified live |
| 2 | Configure Authentication | ⚠️ Client done; dashboard config outstanding |
| 3 | Configure Database | ⚠️ 0001–0037 applied; **0038–0042 blocked** |
| 4 | Configure Storage | ✅ 8 buckets verified, upload/signed-URL implemented |
| 5 | Configure Realtime | ⚠️ Client complete; **publication not enabled** |
| 6 | Configure Edge Functions | ❌ Four written, **none deployed** |
| 7 | Improve UI | ✅ Token system, dark mode, status vocabulary |
| 8 | Improve UX | ✅ Empty states, loading, error recovery |
| 9 | Improve Mobile | ✅ Bottom nav, card tables, safe areas, `dvh` |
| 10 | Improve Loading | ✅ 8 shape-matched skeletons, delayed |
| 11 | Improve Empty States | ✅ 4 variants, 12 presets |
| 12 | Improve Animations | ✅ Motion tokens, reduced-motion honoured |
| 13 | Improve Branding | ✅ Hercules → Borofirst throughout |
| 14 | Improve Accessibility | ✅ Structural; **not audited** — see doc 59 |

---

## 4. The cutover (Phase 03b, finally)

| Concern | Before | After |
|---|---|---|
| Auth | Hercules OIDC | Supabase Auth — password + magic link |
| Bridge | `ConvexProviderWithHerculesAuth` | JWT → RLS, no bridge |
| Identity | `useQuery(api.users.getCurrentUser)` | `get_my_auth_context()` — one RPC |
| Reactivity | Implicit | Explicit `useRealtime(area)` |

Deleted `providers/auth.tsx`, `providers/convex.tsx`, `hooks/use-auth.ts`.

**This was safe to do without asking** because no `.env` existed — the app
could not reach Convex either. The cutover replaced a dead backend, not a
working one.

---

## 5. Defects found in existing code

**1. Dark mode was declared but did not exist.** `@custom-variant dark` was
declared and `index.html` set the class before first paint, but there was **no
`.dark {}` block**. Every `dark:` utility in the codebase was inert.

**2. `RoleGuard` defaulted to `"customer"`.** It read a single `user.role` and
fell back to `"customer"` when the record was missing. Borofirst users hold
many roles (54 seeded across 818 mappings), so a Head of Credit with an
unresolved context silently became a customer. Now checks all held roles and
fails closed.

**3. Seven font families, none of them the app's font.** `index.html` requested
Fira Code, Geist Mono, Geist, Inter, JetBrains Mono, Montserrat and Noto Serif.
Plus Jakarta Sans — the actual `--font-sans` — arrived separately via a
render-blocking `@import` inside `index.css`.

**4. All 65 pages in one chunk.** A customer opening their own documents page
downloaded the entire admin console first.

**5. Status colours hardcoded per page.** 31 pages hand-picked
`bg-emerald-50 text-emerald-700` — invisible in dark mode, drifting between
screens, and colour as the only carrier of meaning.

**6. Hercules branding throughout.** Title "Hercules App", author "Hercules",
`og:title` "Aflix Infotech", favicon and logo on `hercules-cdn.com`.

### One I introduced and corrected

`data/documents.ts` initially uploaded to a bucket named `documents`. No such
bucket exists — the real ones are domain-scoped (`property`, `loan`,
`customer-documents`, …). Corrected to route by owning entity. Caught by
querying the live Storage API rather than by testing, so it is worth noting the
implementation was wrong for a while.

---

## 6. Blocked

### 6.1 Migrations 0038–0042 — needs the database password

The live schema has **180 relations and 101 functions**: migrations 0001–0037
(Phases 04–08). **Phase 09 is not deployed.** Missing: the `deficiencies` table
and `legal_queue`, `technical_queue`, `verification_queue`, `deficiency_queue`,
`verify_document`, `verify_documents_bulk`, `decide_legal`, `decide_technical`,
`raise_deficiency`, `register_property`, `search_properties`,
`blacklist_property`, `property_detail`.

`src/data/queues.ts` already calls these. Until applied, the Legal, Technical,
Verification and Deficiency screens return `PGRST202 (function not found)`.

Three routes were tried:
- **MCP connector** — scoped to organisation `kokvbqjrvecofbdnoflu`; returns
  *permission denied* for this project.
- **Service-role key** — authenticates to PostgREST, which cannot run DDL.
- **psql** — works, needs the password from Project Settings → Database.

Command is in [56-supabase-configuration.md](56-supabase-configuration.md) §4.2.

### 6.2 Realtime publication not enabled

28 `ALTER PUBLICATION` statements, listed in
[55-realtime-architecture.md](55-realtime-architecture.md) §7. Same access
requirement. Until then the client is correct but inert.

### 6.3 Edge Functions not deployed

```bash
supabase functions deploy --project-ref pdvsmxnznbubsbgdcdjy
```

`event-worker` matters most: Phase 06 replaced Make.com with a transactional
outbox, and without the worker on a schedule, events are recorded but never
delivered — notifications silently stop.

---

## 7. Incomplete

**19 pages still import `convex/react`.** They compile only because the package
is still installed. This is also why the shared chunk has not shrunk — both
backends are in the bundle.

Converted so far: `AppLayout`, `RoleGuard`, `TopNav`, `Sidebar`, `signin`,
`Callback`, `bank/approvals`. `bank/approvals` is the reference pattern —
`useRealtime` + queue hook + `DataTable` + `PresetEmptyState`.

**Not started:**
- Global search (Cmd-K across leads, customers, partners, applications,
  employees, documents, banks, products)
- Onboarding flow (welcome → profile → company → role → tutorial)
- Autosave, drag-and-drop upload, form section grouping
- Chart upgrades and interactive widgets

---

## 8. Honest caveats

1. **Nothing was tested in a browser.** No dev server was run, no page opened.
   Verification was typecheck, build, and direct API calls. The React code is
   type-correct and follows from the schema; it is not observed working.
2. **No accessibility audit.** The work in doc 59 is structural. No axe run, no
   screen reader, no measured contrast.
3. **No performance measurement.** No Lighthouse, no Web Vitals. Doc 58's
   claims are structural (fewer bytes, fewer requests), not measured.
4. **No device testing.** Mobile work follows from the CSS; 320–360px in
   particular is unverified.
5. **The service-role key was shared in plaintext** during setup and should be
   rotated. Nothing in `src/` reads it, so rotating breaks nothing.

---

## 9. Files

| Category | Count |
|---|---|
| Added — components | 8 |
| Added — realtime layer | 3 |
| Added — data layer | 5 |
| Added — docs | 7 |
| Rewritten | 11 |
| Deleted | 3 |
| Config | `.env`, `index.html`, `public/*` |

**No business logic was changed.** No workflow was simplified, no feature
removed. Every business rule remains in PostgreSQL where Phases 04–09 put it —
the client calls RPCs and renders results.

---

## 10. Next

**Blocking, in order:**
1. Database password → apply 0038–0042, enable realtime publication.
2. `supabase functions deploy`; schedule `event-worker`.
3. `supabase gen types typescript` → replace the hand-written fallback.
4. Rotate the service-role key.

**Then:**
5. Convert the 19 remaining Convex pages; uninstall `convex` and
   `@usehercules/auth`.
6. Wire the 31 placeholder pages using the `bank/approvals` pattern.
7. Global search and onboarding.
8. Run axe and Lighthouse; fix what they find.
9. Open it in a browser on a real phone.

**Carried forward from earlier phases (unchanged):** MB-02 credit approval
ladder, MB-12 no lender data, MB-11 working week, MB-23–26 from Phase 09.
