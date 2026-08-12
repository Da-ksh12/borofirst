# 81 — Project Health

**Date:** 2026-08-07

---

## 1. The shape of this project

An unusual profile: **the deepest layer is the strongest**.

```
Database & business logic  ████████████████████░  95%   ← 184 tables, 416 fns, 93 assertions
Security model             █████████████████░░░░  86%
Architecture               █████████████████░░░░  85%
Documentation              ███████████████████░░  92%   ← 40+ documents
Frontend wiring            ████████░░░░░░░░░░░░░  40%
Operational deployment     ███░░░░░░░░░░░░░░░░░░  15%
```

Most projects at 41% overall have a thin, shaky backend and a demo-able front
end. This is the inverse: a rigorous backend nobody can reach.

---

## 2. Genuine strengths

**Business logic lives in the database.** 416 functions, and the invariants are
enforced where they cannot be bypassed — the ledger is immutable by trigger, a
payout's preparer cannot approve it by trigger, an unbalanced posting is
rejected by trigger. Not by convention. Not by a comment.

**93 assertions across six suites**, run from an empty database on every build.
They assert behaviour, not coverage: cliff vs marginal slabs computed to the
rupee, hierarchy overrides walking two levels, the trial balance netting to
zero, reversals never mutating the original.

**Configuration is data.** Commission rules, approval matrices, workflow stages,
notification rules, status transitions, reason codes — all rows. Changing a
threshold is an INSERT, not a deploy.

**Unknowns are recorded, not guessed.** 32 entries in the missing-information
register. When the client documentation says *"Example: 0.35%"*, the engine
ships with zero rules and raises `NO_COMMISSION_RULE` — and a test asserts it
fails that way. That discipline is rare and is the single most valuable
property of this codebase.

---

## 3. Genuine weaknesses

**Nothing has ever run.** `workflow_instances = 0`, `domain_events = 0`,
`applications = 0`, `auth.users = 0`. Every claim of correctness rests on test
fixtures, never on production behaviour.

**The backend has outrun the frontend by two full phases.** Phases 09 and 10
delivered ~60 RPCs and zero screens. That gap compounds — the next phase widens
it again.

**No staging environment.** The Phase 10 deployment discovered three latent
production defects (stale audit trigger, missing notification columns, a
too-narrow unique index) because production was the first place they could
surface.

**Never opened in a browser — by anyone, in any phase.** Every UI claim in every
report to date, including mine, is a claim about source code.

---

## 4. Technical debt

| Item | Cost |
|---|---|
| Two navigation sources (`lib/nav.ts` vs `NAV_REGISTRY`) | Phase 05's core guarantee is not in force |
| Two visual languages (`oklch()` literals vs tokens) | ~21 pages are light-mode only |
| `lib/current-user.ts` bridge adapter | Deliberate; delete when the sidebar migrates |
| 1,337-line onboarding wizard | Hard to review, re-renders wholesale |
| 9 empty scaffolding directories | Misleading structure |
| 240 uncached RLS policies | Invisible now, will surface as first load problem |
| 430 unindexed FKs | Same |
| Count-based number allocation | Racy under concurrency |

**Debt is well understood and documented.** None of it is mysterious.

---

## 5. Process observations

**What worked:** local PostgreSQL for real SQL validation instead of asserted
correctness. Every phase found defects only execution could find — the parallel-
group rejection bug, dead notification columns, the composite-PK audit trigger,
the approval matrix index. Reading the SQL would not have found any of them.

**What did not:** the UI was never exercised. A single browser session in Phase
09.5 would have caught BUG-01 immediately.

**Migrations applied without `ON_ERROR_STOP`** at some point before Phase 10 —
the project reported a clean deployment while sitting in a state where no user
could authorise anything. That is now documented in `66-supabase-deployment.md`.

---

## 6. Risk register

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| MB-01 unanswered indefinitely | High | Critical | Commission engine inert; escalate |
| MB-02/MB-12 unanswered | High | Critical | Credit + lender matching inert |
| Frontend gap keeps widening | High | High | Freeze backend; build UI |
| No staging | Certain | High | Provision one before the next deploy |
| Never browser-tested | Certain | High | One manual pass would retire most of it |
| Service key was shared in plaintext | Certain | High | **Rotate now** |
| Phase 07 missing | Certain | Critical | Pipeline has no entry point |

---

## 7. Health summary

| Dimension | Grade |
|---|---|
| Code quality | **A−** |
| Architecture | **A−** |
| Test rigour (backend) | **A** |
| Test rigour (frontend) | **F** — none exists |
| Documentation | **A** |
| Security posture | **B+** |
| Operational maturity | **D** |
| Feature completeness | **C−** |
| **Usable today** | **F** |

**Overall: C+.** A strong engine in a car with no ignition.

The good news is that the hard part is done and the remaining work is
well-understood. The bad news is that three of the highest-value blockers
(MB-01, MB-02, MB-12) have been outstanding since Phase 02 and cannot be
engineered around.
