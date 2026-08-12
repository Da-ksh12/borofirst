# 82 — Next Steps

**Date:** 2026-08-07 · Ordered by dependency, not by preference.

---

## Sprint 0 — Make it usable (1 day)

Nothing else can be tested until these are done. Each depends on the one above.

| # | Task | Owner | Effort |
|---|---|---|---|
| 0.1 | `supabase functions deploy --project-ref pdvsmxnznbubsbgdcdjy` | Eng | 30 m |
| 0.2 | Provision auth identities for the 35 users; backfill `users.auth_user_id` | Eng | 2 h |
| 0.3 | **Open the app in a browser and log in** | Eng | 30 m |
| 0.4 | Schedule `event-worker` (pg_cron every 1 min) | Eng | 1 h |
| 0.5 | Fix the 4 dead notification rules (SQL in BUG-04) | Eng | 5 m |
| 0.6 | Load products + geography master data | Eng | 4 h |

**Exit criterion:** one person logs in, sees a dashboard, and a notification is
delivered.

Step 0.3 is not optional. **No one has opened this application in a browser in
any phase.** Every UI assertion in every report — including this audit — is a
claim about source code.

---

## Sprint 1 — Security hardening (0.5 day)

| # | Task | Ref |
|---|---|---|
| 1.1 | **Rotate the service-role key** — shared in plaintext | SEC-03 |
| 1.2 | **Rotate the database password** — shared in plaintext | SEC-03 |
| 1.3 | Disable public signup | SEC-01 |
| 1.4 | Make `profile-images` private; mint signed URLs | SEC-02 |
| 1.5 | Revoke redundant `anon` grants | SEC-05 |
| 1.6 | Resolve `password_history` RLS (policy, or drop the table) | SEC-04 |

Do this **before** anyone outside the team gets a login.

---

## Sprint 2 — Client decisions (blocking, not engineering)

**These have been outstanding since Phase 02 and cannot be engineered around.**

| # | Question | Blocks | Ref |
|---|---|---|---|
| 2.1 | Commission rates per product **per lender**; slab rates; **cliff or marginal** | All commission | MB-01 |
| 2.2 | Which credit approval ladder is authoritative | All credit approval | MB-02 |
| 2.3 | Empanelled lender panel + credit policies | Lender matching, eligibility | MB-12 |
| 2.4 | TDS / GST rates and charge mechanism | Every net payout figure | MB-05 |
| 2.5 | Clawback clause and window | Recovery provisioning | MB-03 |
| 2.6 | Confirm partner taxonomy (BSM/ZSM/RSM/NSM are employees) | Commission beneficiaries | MB-32 |

**Recommend a single 2-hour session with the client covering 2.1–2.3.** Those
three unblock more than everything else on this list combined.

---

## Sprint 3 — Phase 07: intake (2 weeks)

**The pipeline has no entry point.** Nothing in the system creates an
application. Every downstream module — Credit, Legal, Technical, Banking,
Finance, Commission — is unreachable in practice.

| # | Task |
|---|---|
| 3.1 | Lead capture and qualification |
| 3.2 | Lead → customer conversion |
| 3.3 | Application creation calling `start_application_workflow()` + `assign_entity()` |
| 3.4 | Document checklist generation |
| 3.5 | Duplicate detection (blocked by MB-04) |

Integration point is already defined: insert the application row, then call
`start_application_workflow()` and `assign_entity()`. The Phase 10 test suite
exercises exactly that pair.

---

## Sprint 4 — Department UI (3 weeks)

~25 screens. `bank/approvals/page.tsx` is the reference pattern:
`useRealtime(area)` + queue hook + `DataTable` + `PresetEmptyState`.

| Week | Screens |
|---|---|
| 1 | Credit queue + assessment + decision; Finance queue + sign-off |
| 2 | Legal review; Technical inspection (12-photo gate); Verification queue |
| 3 | Deficiency management; Accounts queue; Commission; Payout; Ledger |

**Also in this sprint:**
- Wire or hide the 21 hardcoded-zero pages (BUG-06)
- Migrate `OperationalPage` to design tokens — makes ~21 pages dark-mode capable
- Map financial tables into `src/realtime/registry.ts` (PERF-04)

---

## Sprint 5 — Architecture cleanup (1 week)

| # | Task | Ref |
|---|---|---|
| 5.1 | Repoint Sidebar/TopNav at `NAV_REGISTRY`; delete the `ChromeUser` bridge | BUG-05, BUG-17 |
| 5.2 | Wrap 240 RLS policies in `(select …)` | PERF-02 |
| 5.3 | Index hot-path FKs (selectively, not all 430) | PERF-03 |
| 5.4 | Split the 1,337-line onboarding wizard | PERF-05 |
| 5.5 | Delete 9 empty scaffolding directories | BUG-15 |
| 5.6 | `manualChunks` to split vendor from app | PERF-01 |
| 5.7 | Replace count-based numbering with sequences | BUG-23 |

---

## Sprint 6 — Missing features (2 weeks)

| # | Feature | Ref |
|---|---|---|
| 6.1 | **Global search** — RPCs exist, no UI | 09.5 brief |
| 6.2 | **Onboarding tour** — never built | 09.5 brief |
| 6.3 | Reports UI — 13 RPCs, zero screens | |
| 6.4 | Customer 360 | Phase 13 |
| 6.5 | Partner empanelment + scorecards | Phase 12 |

---

## Sprint 7 — Operational readiness (1 week)

| # | Task |
|---|---|
| 7.1 | **Provision a staging environment** |
| 7.2 | CI/CD with `ON_ERROR_STOP=1` on every migration run |
| 7.3 | Verify backup / PITR |
| 7.4 | Monitoring and alerting |
| 7.5 | Schedule remaining jobs (`escalate_deficiencies`, sanction expiry, SLA sweep) |
| 7.6 | Regenerate types: `supabase gen types typescript` — removes the `any` fallback |

7.1 and 7.2 matter more than they look. The Phase 10 deployment found three
latent production defects because production was the only place they could
surface, and they were latent because a migration run had swallowed errors.

---

## Sprint 8 — Verification (1 week)

The steps this audit could not perform:

| # | Task |
|---|---|
| 8.1 | Manual pass: every route, every role, in a browser |
| 8.2 | Multi-session realtime verification |
| 8.3 | Responsive at 320/375/390/414/768/1024/1440/1920 |
| 8.4 | Screen reader pass (NVDA + VoiceOver) |
| 8.5 | Automated contrast audit |
| 8.6 | Lighthouse on the five heaviest routes |
| 8.7 | Playwright E2E for the critical path |
| 8.8 | Penetration test with a real authenticated session |

Add **8.7 first** — it converts this audit's unverified rows into a permanent
regression suite, and it is what would have caught BUG-01 on day one.

---

## Critical path

```
Sprint 0 (1d) ──► Sprint 1 (0.5d) ──► Sprint 3 (2w) ──► Sprint 4 (3w) ──► Sprint 8 (1w)
                                          ▲
Sprint 2 (client) ────────────────────────┘
   MB-01 / MB-02 / MB-12 gate Credit, Commission and lender matching
```

**~8 weeks engineering, gated on client answers that have been open since
Phase 02.**

---

## If you do only three things

1. **Deploy the Edge Functions and log in** (Sprint 0). Everything is
   theoretical until this happens.
2. **Rotate both credentials** (Sprint 1). They are in a chat transcript.
3. **Get MB-01, MB-02 and MB-12 answered.** No amount of engineering
   substitutes for them, and they have been open for eight phases.
