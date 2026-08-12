# 79 — Missing Features

**Date:** 2026-08-07 · Implementation compared against all 29 client documents.

---

## 1. Missing UI (backend exists and is live)

**The largest category.** Every item below returns HTTP 200 from the API today
and has no screen.

| Module | Live RPCs with no UI |
|---|---|
| Credit | `credit_queue`, `credit_dashboard`, `submit_credit_assessment`, `record_credit_decision`, `recommend_lenders` |
| Legal | `legal_queue`, `legal_dashboard`, `open_legal_review`, `record_legal_scrutiny`, `decide_legal`, `report_legal` |
| Technical | `technical_queue`, `technical_dashboard`, `record_site_inspection`, `record_valuation`, `decide_technical`, `report_inspections` |
| Verification | `verification_queue`, `deficiency_queue`, `application_deficiency_list` |
| Documents | `verify_document`, `verify_documents_bulk`, `raise_deficiency`, `send_correction_request` |
| Property | `register_property`, `search_properties`, `property_detail`, `blacklist_property` |
| Finance | `finance_queue`, `finance_dashboard`, `finance_file_summary`, `record_finance_review` |
| Accounts | `accounts_queue`, `accounts_dashboard`, `record_lender_receipt`, `record_adjustment` |
| Commission | `calculate_commissions`, `approve_commission`, `reverse_commission` |
| Payout | `create_payout`, `decide_payout`, `confirm_payout_payment`, `fail_payout`, `retry_payout` |
| Ledger | `ledger_trial_balance`, `ledger_entries`, `ledger_balance` |
| Reports | 13 report RPCs |

**Effort:** the pattern is established — `bank/approvals/page.tsx` is the
reference (`useRealtime` + queue hook + `DataTable` + `PresetEmptyState`).
Roughly 25 screens at ~150 lines each.

---

## 2. Missing modules (never started)

| Module | Phase | Notes |
|---|---|---|
| **Lead intake / CRM** | **07** | **Skipped entirely.** Nothing creates applications — the pipeline has no entry point |
| HRMS | 11 | Attendance, payroll, leave tables exist; no logic |
| Partner Management | 12 | Onboarding wizard exists; empanelment, scorecards, tiering do not |
| Customer Management | 13 | Customer tables exist; 360 view does not |
| MIS / BI | 16 | Reporting RPCs exist; executive dashboards do not |
| API integrations | 17 | CIBIL, Aadhaar, PAN, bank statement — all absent (MB-06, MB-07 licensing) |
| Mobile app | 18 | Web is responsive; no native app |

**Phase 07 is the critical gap.** Without intake, no application enters the
system, so every downstream module is unreachable in practice.

---

## 3. Missing features named in the briefs

| Feature | Asked in | State |
|---|---|---|
| **Global search** | 09.5 Step "SEARCH" | ❌ `search_applications`, `search_properties`, `search_financials` exist server-side; **no global search UI** |
| **Onboarding tour** | 09.5 "ONBOARDING EXPERIENCE" | ❌ guided tour, feature highlights, walkthrough, progress tracking — none built |
| Invoice raising | 10 Step 3 | ❌ tables exist; blocked by MB-05 (GST charge mechanism) |
| Refunds | 10 Step 3 | ❌ undefined — MB-31 |
| Employee incentives | 10 Step 5 | 🔶 rule kind resolves; no formulas — MB-14 |
| Campaign bonuses | 10 Step 4 | 🔶 `calc_type = 'campaign_bonus'` supported; no campaigns configured |
| Partial/Refunded payment statuses | 10 Step 8 | 🔶 modelled differently — MB-30 |

---

## 4. Missing configuration (blocks live operation)

| Data | Count | Blocker |
|---|---|---|
| Products | **0** | none — just needs loading |
| Geography (states/cities) | **0** | none — just needs loading |
| Lenders | **0** | **MB-12** — no lender named in any document |
| Commission rules | **0** | **MB-01** — every rate labelled "Example" |
| Credit approval matrix | **0** | **MB-02** — two documents contradict |
| Tax rates | zeros | **MB-05** |
| Auth identities | **0** | **BUG-01/02** |

---

## 5. Missing roles vs the brief

Phase 10.5 asks to test: Super Admin, Admin, NSM, RSM, ZSM, BSM, Partner,
Customer, Employee, Manager, Finance, Accounts, Credit, Legal, Technical, HR,
Support.

| Role | Seeded | Has a user |
|---|---|---|
| super_admin, admin | ✅ | ✅ |
| nsm, zsm, rsm | ✅ | nsm/zsm ✅, rsm ✅ |
| **bsm, asm, srm** | ✅ | ❌ **no user — untestable** |
| partner, customer | ✅ | ✅ |
| manager tier | ✅ | partial |
| finance_manager, cfo | ✅ | ✅ |
| **accounts_manager, payout_manager** | ✅ | ❌ |
| **credit_executive, senior_credit_manager** | ✅ | ❌ |
| **legal_manager, technical_manager** | ✅ | ❌ |
| hr, support (cs) | ✅ | partial |

**24 of 56 roles have no user** — they cannot be tested end to end even once
login works.

> Reminder from Phase 10: NSM/ZSM/RSM/BSM are **employee sales roles**, not
> partner types (MB-32). "Super Distributor" appears in no document.

---

## 6. Missing operational infrastructure

| Item | Impact |
|---|---|
| **Edge Functions (4)** | No user provisioning, no event delivery, no session revocation |
| **`event-worker` schedule** | Outbox never drains → notifications never send |
| **Scheduled jobs** | `escalate_deficiencies`, sanction-expiry sweep, SLA sweep — all registered in `scheduled_jobs`, none running |
| Backup / PITR | Not verified |
| Monitoring / alerting | Not configured |
| CI/CD | No pipeline; migrations applied by hand |
| Staging environment | None — production is the only environment |

**No staging environment is itself a significant risk.** The Phase 10 deployment
found three latent defects in production because there was nowhere else to find
them.

---

## 7. Business rules still unanswered

32 entries in `docs/21-missing-business-information.md`. The blocking ones:

| ID | Question | Blocks |
|---|---|---|
| MB-01 | Commission rates, slab rates, cliff vs marginal | All commission |
| MB-02 | Which credit approval ladder is real | All credit approval |
| MB-03 | Clawback clause and window | Recovery |
| MB-05 | TDS / GST rates and charge mechanism | Every net payout figure |
| MB-12 | Empanelled lender panel | Lender matching, eligibility |
| MB-32 | Partner taxonomy contradiction | Commission beneficiary model |
