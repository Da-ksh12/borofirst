# 73 — System Audit

**Date:** 2026-08-07 · **Auditor role:** QA / Solution Architect
**Scope:** local repository + live Supabase `pdvsmxnznbubsbgdcdjy`

---

## 0. Audit method, and its limits

**What I executed:** `tsc -b`, `pnpm lint`, `vite build`, `pnpm dev` + HTTP
probe, 93 database assertions across six local suites, ~40 SQL queries against
production, ~20 live REST/Auth probes, full static analysis of `src/`.

**What I could NOT execute — no browser automation is available in this
environment** (no Playwright/Puppeteer). `Invoke-WebRequest` retrieves the HTML
shell only; this is a client-rendered SPA.

Therefore the following brief steps are **UNVERIFIED**, and are marked so
throughout rather than assumed passing:

| Step | Status |
|---|---|
| 1 — console/runtime errors | ⚠ unverified |
| 3 — login/logout/reset/session/multi-tab | ⚠ unverified (and blocked — BUG-01) |
| 4 — per-role UI behaviour | ⚠ unverified (blocked — BUG-01) |
| 7 — multi-session realtime sync | ⚠ unverified |
| 9 — upload/download/preview | ⚠ unverified |
| 11 — visual UI review | ⚠ static only |
| 12 — responsive at 8 breakpoints | ⚠ static only |
| 15 — screen reader / contrast | ⚠ static only |

Everything else is evidence-backed and cited.

---

## 1. Headline

**The application cannot be used by anyone today.**

`auth.users = 0`. There are 35 application user records and zero authentication
identities. Every login fails. Every RLS policy correctly denies. The system is
structurally complete and operationally dead.

Three Critical defects form a chain:

```
BUG-02  no Edge Functions deployed
   └──► BUG-01  no auth identities can be provisioned  ──► nobody logs in
BUG-03  no products / geography / lenders               ──► nothing can be created
```

Fixing BUG-01 alone is not enough: with `products = 0`, no application can exist
even once login works.

---

## 2. Build health

| Check | Result |
|---|---|
| `tsc -b` | ✅ 0 errors |
| `pnpm lint` | ✅ 0 errors, 3 warnings |
| `vite build` | ✅ 64 chunks, 1.7 MB JS |
| `pnpm dev` | ✅ ready in 2.8 s, HTTP 200, correct `<title>`, root mount present |
| Local DB suites | ✅ 93/93 assertions |

No broken imports, no compilation errors, no dead routes at module level.

---

## 3. Route inventory

**52 routes** declared in `App.tsx`, all lazy-loaded behind
`RouteBoundary → Suspense → RoleGuard`.

| Group | Routes |
|---|---|
| Public | `/`, `/auth/callback`, `*` (404) |
| Core | dashboard, leads, documents, users, analytics, kyc, bank-process |
| Finance | financials, commissions, payouts, transactions, ledger, reports |
| Department | finance/×3, bank/×3, employee/×3, manager/×3, admin/×2 |
| Partner | partner-hub, partner/commissions, partner/payouts |
| Customer | my-applications, customer/documents, customer/kyc, customer/support |
| Onboarding | onboarding/customer, onboarding/partner |
| Legacy aliases | roles, activity, insurance, banking, partners, products, tasks, performance, profile, help |

**Gap:** 52 routes vs 29 `NAV_REGISTRY` entries → 23 routes are outside the
permission registry (BUG-05).

**404 handling:** `<Route path="*" element={<NotFound />} />` — present.
**Unauthorised:** `RoleGuard` fails closed, renders an access-denied panel.
**Chunk-load failure:** `RouteBoundary` detects stale-deploy chunk errors and
offers reload — a genuinely well-handled edge case.

---

## 4. Data-binding reality

| Category | Count |
|---|---|
| Page files | 38 |
| Import `@/data/` (genuinely wired) | **16** |
| Contain hardcoded `count={0}` / `"—"` | **21** |

**No UI consumes any Phase 09 or Phase 10 engine.** `verification_queue`,
`deficiency_queue`, `legal_queue`, `technical_queue`, `finance_queue`,
`accounts_queue`, `ledger_trial_balance`, `report_*` — all live and returning
HTTP 200, all with zero front-end callers.

---

## 5. Database

| Metric | Value |
|---|---|
| Tables (public / audit) | 177 / 7 |
| Views | 4 |
| Functions | 416 |
| Triggers | 181 |
| Indexes | 630 |
| Foreign keys | 696 |
| RLS enabled | **177/177** |
| RLS forced | **177/177** |
| Policies | 359 across 176 tables |
| Soft-delete columns | 39 tables |
| Audit rows | 969 record changes, 893 activity logs |

Deployed state matches local exactly on every structural metric.

**Integrity:** 0 orphan users, 0 orphan employees, trial balance 0.00.

---

## 6. Workflow engine

```
LOAN_APPLICATION   v1 current   27 stages   39 transitions
ENGINE_REFERENCE   v1 current    5 stages    7 transitions
workflow_instances = 0
```

The state machine is complete and correct — 93 local assertions prove stage
movement, parallel groups, rollback, SLA and the workflow→application bridge.

**But it has never run in production.** Zero instances, zero domain events.

---

## 7. Realtime

**Server:** 36 tables in `supabase_realtime` — every table the client registry
maps, including all Phase 09/10 additions.

**Client:** `src/realtime/` implements a refcounted, frame-coalescing
subscription manager with connection-state tracking.

**Gap:** financial tables (`commission_earnings`, `payouts`, `journal_entries`,
`lender_receipts`, `invoices`) are published on the server but **not mapped in
`src/realtime/registry.ts`** — a change would push but invalidate nothing.

**Unverified:** actual multi-session sync (no browser).

---

## 8. Verdict

| Layer | State |
|---|---|
| Database schema | Production quality |
| Business logic (SQL) | Production quality, 93 assertions |
| Security model | Strong — RLS forced everywhere, search_path pinned, no secret leakage |
| Deployment | Complete but **unconfigured and unpopulated** |
| Authentication | **Non-functional** |
| Frontend | ~40% wired; Phase 09/10 have no UI at all |
| Operational readiness | **Not usable by any user today** |

The gap is not quality — the backend is genuinely well built. The gap is that
nothing has been switched on.
