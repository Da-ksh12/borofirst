# 80 — Production Readiness

**Date:** 2026-08-07

> **Overall: 41%. NOT production ready.**
> Not because the build is poor — the backend is genuinely strong — but because
> **no user can log in and no application can be created.**

---

## Scores

Scored on: does it work *in production, today*, for a real user?

| # | Area | Score | Basis |
|---|---|---|---|
| 1 | **Authentication** | **5%** | `auth.users = 0`. Model excellent, zero identities exist |
| 2 | **Authorization** | **90%** | 147 permissions, 56 roles, 858 mappings, RLS forced 177/177 |
| 3 | CRM | 25% | Leads page wired; no pipeline, scoring or follow-up |
| 4 | Lead Management | 30% | Table + RLS + UI list; Phase 07 never built |
| 5 | Customer Module | 30% | Tables complete; no 360 view |
| 6 | Partner Module | 35% | Onboarding wizard + commission/payout views; no empanelment or scorecards |
| 7 | **Workflow Engine** | **85%** | 27 stages, 39 transitions, 20 assertions. Never executed in prod |
| 8 | Credit | 55% | Engine + 19 assertions; **no UI**, matrix unseeded (MB-02) |
| 9 | Legal | 60% | Engine + assertions; **no UI** |
| 10 | Technical | 60% | 12-photo gate, valuation, assertions; **no UI** |
| 11 | Finance | 50% | Queue, dashboard, reports live; **no UI** |
| 12 | Accounts | 50% | Receipts, adjustments, dashboard live; **no UI** |
| 13 | Commission | 45% | 15 assertions, arithmetic exact; **0 rules (MB-01)**, no UI |
| 14 | Payout | 55% | Full lifecycle + maker-checker; partial UI |
| 15 | Notifications | 35% | 44 rules; **4 dead in prod**, **worker not deployed** |
| 16 | Reports | 40% | 13 RPCs live; **zero UI** |
| 17 | Realtime | 60% | 36 tables published, client built; financial tables unmapped; unverified |
| 18 | **Database** | **95%** | 184 tables, 630 indexes, 359 policies, integrity clean |
| 19 | Storage | 75% | 8 buckets, 7 private; `profile-images` **public** |
| 20 | Performance | 78% | Splitting works; 1 MB chunk, 240 uncached policies |
| 21 | **Security** | **86%** | RLS forced, search_path pinned, no secret leakage; signup open, keys need rotation |
| 22 | UI | 72% | Design system excellent; two visual languages coexist |
| 23 | UX | 65% | 21 pages show hardcoded zeros |
| 24 | Responsiveness | 70% | Right patterns; **unverified in a browser** |
| 25 | **OVERALL** | **41%** | |

---

## Why 41% when the database is 95%

The backend is production quality. The gap is everything around it:

```
Database & business logic ████████████████████░  95%
Security model            █████████████████░░░░  86%
Frontend wiring           ████████░░░░░░░░░░░░░  40%
Operational deployment    ███░░░░░░░░░░░░░░░░░░  15%
Actually usable            ░░░░░░░░░░░░░░░░░░░░   0%
```

**Zero users can perform zero business transactions.**

---

## Blockers to first login

Strictly ordered — each depends on the one above.

| # | Blocker | Effort |
|---|---|---|
| 1 | Deploy 4 Edge Functions | 30 min |
| 2 | Provision auth identities + backfill `auth_user_id` | 2 h |
| 3 | Load products + geography | 4 h |
| 4 | Schedule `event-worker` | 1 h |
| 5 | Fix the 4 dead notification rules | 5 min |

**~1 day to a system where one person can log in and see a dashboard.**

## Blockers to first loan

| # | Blocker | Owner |
|---|---|---|
| 6 | Lender panel | **client — MB-12** |
| 7 | Credit approval ladder | **client — MB-02** |
| 8 | Phase 07 intake module | engineering, ~2 weeks |
| 9 | Credit/Legal/Technical/Finance UI | engineering, ~3 weeks |

## Blockers to first commission payment

| # | Blocker | Owner |
|---|---|---|
| 10 | Commission rates + slab basis | **client — MB-01** |
| 11 | TDS/GST rates | **client — MB-05** |
| 12 | Clawback policy | **client — MB-03** |
| 13 | Commission/payout UI | engineering, ~1 week |

---

## Go / no-go

| Gate | Status |
|---|---|
| Any user can log in | ❌ |
| Any application can be created | ❌ |
| Any notification is delivered | ❌ |
| Any commission can be calculated | ❌ (MB-01) |
| Security model sound | ✅ |
| Data model sound | ✅ |
| Business logic correct | ✅ (93 assertions) |
| Verified in a browser | ❌ never |

**Verdict: NO-GO.** Not a quality problem — a completion and configuration
problem.

---

## Realistic timeline

| Milestone | Elapsed | Depends on |
|---|---|---|
| Login works | 1 day | engineering |
| Dashboard shows real data | 3 days | + master data |
| One loan traverses the pipeline | 3 weeks | + Phase 07, department UI |
| Commission calculates | 3 weeks + client | **MB-01** |
| Pilot-ready | 6 weeks | + UAT, monitoring, staging |
| Production-ready | 10 weeks | + all 32 MB answers, security sign-off |

**The client-side answers (MB-01, MB-02, MB-12) are on the critical path and
cannot be engineered around.** They have been outstanding since Phase 02.
