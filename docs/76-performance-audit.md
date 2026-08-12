# 76 — Performance Audit

**Date:** 2026-08-07 · **Method:** build analysis + live SQL introspection

---

## 1. Bundle

```
64 chunks · 1.7 MB total JS
main chunk        1,000 kB  (286 kB gzip)
CSS                 170 kB  ( 27 kB gzip)
largest page chunk   84 kB
```

**Code splitting works.** All 52 routes are `React.lazy`; the landing page and
shell are the only eager imports.

**History:** Phase 09.5 found `import * as Icons from "lucide-react"` in
`BottomNav.tsx` — a namespace import that defeats tree-shaking and pulled the
entire icon library (1000+ components) to render five. Fixing it removed
**589 kB**:

```
1,610 kB → 1,021 kB     gzip 440 → 286 kB
```

### 🟡 PERF-01 · Main chunk still 1,000 kB

Above Vite's 500 kB warning. Everything shared by two or more routes lands here.
Likely contributors, in order:

| Candidate | Approach |
|---|---|
| `recharts` | Lazy-load chart components; only dashboards need them |
| `motion` | Used decoratively across many pages — consider CSS transitions |
| Radix set | ~25 packages; each is small but they aggregate |
| `date-fns` | Verify only named imports are used |

`manualChunks` splitting vendor from app code would let the vendor chunk cache
across deploys — currently one app change invalidates the whole 1 MB.

---

## 2. Database

### 🟡 PERF-02 · 240 RLS policies re-evaluate auth functions per row

Policies calling `auth_user_id()` or `has_permission()` **without** a
`(select …)` wrapper cannot be cached as an initPlan, so PostgreSQL re-evaluates
them **once per row scanned**.

On a 10,000-row `applications` scan that is 10,000 function calls instead of
one. Each `has_permission()` call itself queries `v_user_effective_permissions`.

Phase 04 applied the wrapper to 18 sites, so the pattern is understood and
established:

```sql
-- current (240 policies)
using ( has_permission('applications','view') )

-- cached
using ( (select has_permission('applications','view')) )
```

**Impact scales with data volume.** With production currently empty this is
invisible; it will surface as the first real load problem.

### 🟡 PERF-03 · 430 unindexed foreign-key columns

Of 696 FK constraints. Two costs: slow joins, and slow cascading deletes (which
must scan the child table without an index).

Many are `created_by`/`updated_by` audit columns rarely joined on. The ones that
matter on hot paths:

```
applications.lead_id
applications.income_program_id
application_queries.assigned_department_id
application_queries.escalated_to_id
application_stage_history.changed_by
application_document_checklist.document_type_id
```

Recommend indexing selectively rather than all 430 — every index costs write
throughput, and this system is write-heavy on `domain_events` and `audit.*`.

### ✅ Indexing otherwise strong

630 indexes across 177 tables, including partial indexes
(`where deleted_at is null`), trigram indexes for fuzzy address matching, and
covering indexes on the queue lookups.

---

## 3. Query design — verified good

**Queues are capped at source.** Every queue RPC applies
`limit greatest(1, least(p_limit, 200))`, so an unbounded fetch is impossible.

**Dashboards are one round trip.** Each returns a single JSONB document rather
than a row set.

**Reports aggregate in the database**, not the client.

**No N+1 in the data layer.** `data/users.ts` uses PostgREST embedded resources
(`user_roles!inner(roles(code))`) rather than per-row lookups.

---

## 4. Realtime performance

The Phase 09.5 manager addresses the three failure modes that matter:

| Problem | Mitigation |
|---|---|
| Channel explosion | Reference counting — 8 widgets on one table open 1 channel |
| Invalidation storms | Frame coalescing — bulk-approving 50 documents costs 1 refetch |
| Silent staleness | Connection state tracked; refetch-all on reconnect |

`requestAnimationFrame` is used rather than a timer, so a burst on a background
tab is throttled by the browser instead of spinning the CPU.

**React Query is tuned for a realtime app:** `refetchOnWindowFocus: false`,
`refetchOnMount: false`, `refetchOnReconnect: true`. Without the socket these
defaults would make the app feel stale — they are correct only because realtime
is doing the work.

### 🟡 PERF-04 · Financial tables published but not mapped

`commission_earnings`, `payouts`, `journal_entries`, `lender_receipts`,
`invoices` are in `supabase_realtime` but absent from
`src/realtime/registry.ts`. Changes push to the client and invalidate nothing —
the cost of the subscription without the benefit.

---

## 5. Frontend runtime

| Check | Result |
|---|---|
| Route-level lazy loading | ✅ 52/52 |
| Suspense boundaries | ✅ shape-matched skeletons |
| Error boundaries | ✅ per route + app level |
| Skeleton delay | ✅ 400 ms (no flash on fast responses) |
| Table pagination | ✅ client-side over capped sets |
| Largest component | `onboarding/customer/page.tsx` — **1,337 lines** |

### 🟡 PERF-05 · One 1,337-line component

The customer onboarding wizard. Six steps, document upload, draft autosave and
a success screen in a single file. Re-renders the whole tree on every keystroke
in any field. Splitting per step would cut render cost and make it reviewable.

---

## 6. Not measured

No browser available, so these are **unverified**:

- Time to Interactive / First Contentful Paint
- Actual query latency under load
- Memory profile over a long session
- Realtime throughput at scale
- Lighthouse scores

With production data empty, load testing would be meaningless anyway.

---

## 7. Score

| Area | Score | Note |
|---|---|---|
| Code splitting | 90% | works; main chunk still large |
| Bundle size | 65% | 1 MB shared chunk |
| Query design | 92% | capped, aggregated server-side |
| Indexing | 70% | strong overall, 430 FK gaps |
| RLS efficiency | 55% | 240 uncached policies |
| Realtime design | 90% | genuinely well engineered |
| Loading UX | 95% | shape-matched, delayed skeletons |
| **Overall** | **78%** | |
