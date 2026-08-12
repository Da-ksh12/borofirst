# 77 — Feature Verification

**Date:** 2026-08-07
**Legend:** ✅ verified · ⚠ built, unverified (no browser / blocked by BUG-01) ·
🔶 backend only, no UI · ❌ absent

---

## Phase 04 — Database (184 tables)

| Feature | State | Evidence |
|---|---|---|
| Schema | ✅ | 177 public + 7 audit, deployed |
| RLS | ✅ | 177/177 enabled **and forced**, 359 policies |
| Soft deletes | ✅ | 39 tables carry `deleted_at` |
| Audit trail | ✅ | 969 record changes, 893 activity logs |
| Effective dating | ✅ | commission rules, approval matrix, lender products |
| Closure tables | ✅ | org units, employee reporting, partner network |

## Phase 05 — IAM

| Feature | State | Evidence |
|---|---|---|
| Permissions | ✅ | 147 |
| Roles | ✅ | 56 |
| Role→permission mappings | ✅ | 858 |
| `get_my_auth_context()` | ✅ | live, returns `{"authenticated": false}` for anon |
| Rate limiting / lockout | ⚠ | 15 DB assertions pass; unexercised in browser |
| Session management | ⚠ | `revoke-other-sessions` **not deployed** |
| **Login** | ❌ | **`auth.users` = 0 — BUG-01** |
| Dynamic navigation | 🔶 | `NAV_REGISTRY` exists; sidebar ignores it — BUG-05 |

## Phase 06 — Business engine

| Feature | State | Evidence |
|---|---|---|
| Event bus (outbox) | ✅ | 112 event types |
| Workflow engine | ✅ | 32 stages, 46 transitions, 20 assertions |
| Status engine | ✅ | 124 transitions |
| Timeline | ✅ | auto-written from events |
| Task engine | ✅ | assertions pass |
| Approval engine | ✅ | matrix-driven, self-approval blocked |
| Notification engine | ⚠ | 44 rules; **4 reach nobody on prod** — BUG-04 |
| Realtime | ⚠ | 36 tables published; client built; sync unverified |
| **Event delivery** | ❌ | **`event-worker` not deployed** — BUG-02 |

## Phase 08 — Loan processing

| Feature | State | Evidence |
|---|---|---|
| Credit engine | 🔶 | `credit_queue`, `credit_dashboard` live · no UI |
| FOIR / LTV / EMI | ✅ | arithmetic asserted (L2) |
| Banking engine | 🔶 | `banking_queue` live · UI wired (bank/approvals) |
| Sanction → disbursement | ✅ | 19 assertions |
| Query management | 🔶 | live · no UI |
| Department queues | 🔶 | live · no UI |
| **Approval matrix (credit)** | ❌ | **0 rows — MB-02 contradictory** |

## Phase 09 — Property verification

| Feature | State | Evidence |
|---|---|---|
| Legal department | 🔶 | `legal_queue`, `decide_legal` → HTTP 200 · **no UI** |
| Technical department | 🔶 | 12-photo gate, valuation · **no UI** |
| Document verification | 🔶 | `verify_document` live · **no UI** |
| Deficiency management | 🔶 | full lifecycle · **no UI** |
| Property register | 🔶 | duplicate detection, blacklist · **no UI** |
| Verification queue | 🔶 | live · **no UI** |
| Masters | ✅ | 20 property types, 73 document types |

## Phase 10 — Financial operations

| Feature | State | Evidence |
|---|---|---|
| Commission engine | 🔶 | 15 assertions · **no UI** · **0 rules — MB-01** |
| Slab cliff/marginal | ✅ | asserted exactly (24000 / 29000) |
| Hierarchy override | ✅ | walks 2 levels, cycle-guarded |
| Payout engine | 🔶 | live · UI reads tables directly, not the RPCs |
| Ledger | ✅ | immutable, balanced, trial balance **0.00** |
| Payment tracking | 🔶 | live · no UI |
| Finance / Accounts queues | 🔶 | HTTP 200 · **no UI** |
| Reports | 🔶 | 4 reports live · **no UI** |
| Payout approval matrix | ✅ | 3 bands seeded from documentation |
| Tax | ❌ | zero rates — MB-05 |

## Phase 09.5 — Platform

| Feature | State |
|---|---|
| Supabase connection | ✅ verified live |
| Convex removal | ✅ zero references, zero in bundle |
| Design system | ✅ tokens + dark mode |
| Code splitting | ✅ 64 chunks |
| Realtime client | ✅ built |
| Global search | ❌ **not built** — `search_financials` / `search_applications` exist server-side only |
| Onboarding tour | ❌ **not built** (customer/partner wizards exist; guided tour does not) |

---

## Workflow chain — end to end

The brief's target chain:

```
Lead → Customer → Application → Documents → Credit → Legal
     → Technical → Finance → Bank → Disbursement → Commission → Payout
```

| Link | Backend | UI | Blocker |
|---|---|---|---|
| Lead | ✅ | ✅ | — |
| Customer | ✅ | partial | — |
| Application | ✅ | ❌ | **no products (BUG-03)** |
| Documents | ✅ | ✅ | — |
| Credit | ✅ | ❌ | MB-02 |
| Legal | ✅ | ❌ | — |
| Technical | ✅ | ❌ | — |
| Finance | ✅ | ❌ | — |
| Bank | ✅ | partial | MB-12 |
| Disbursement | ✅ | ❌ | — |
| Commission | ✅ | partial | **MB-01** |
| Payout | ✅ | partial | — |

**The chain is complete in the database and proven by 93 assertions. It has
never executed in production** — `workflow_instances = 0`, `domain_events = 0`.

---

## Counts

| | |
|---|---|
| Routes | 52 |
| Page files | 38 |
| Pages wired to data | 16 |
| Pages with hardcoded zeros | 21 |
| Modules (Phases 04–10) | 8 |
| Roles | 56 |
| Roles with a user | 32 |
| Dashboards (backend) | 8 |
| Dashboards (UI) | 9 role shells |
| Reports (backend RPCs) | 13 |
| Reports (UI) | 0 |
| Workflow definitions | 2 |
| Workflow stages / transitions | 32 / 46 |
| Database tables | 184 |
| Database functions | 416 |
| RPCs exposed | 101+ |
| Realtime tables | 36 |
| Edge Functions written / deployed | 4 / **0** |
| Test assertions | 93 |
