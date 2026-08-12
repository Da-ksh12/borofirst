# 43 — Banking Department

Phase 08 · Step 3
Ref: Phase 7 "Banking Department & Lender Relationship Management"

---

## 1. Two clocks, deliberately separate

`applications.stage` tracks what **Borofirst** is doing with the file.
`bank_logins.status` tracks what the **lender** is doing with it.

They advance together but are not the same thing. A file can sit at
`logged_in` for us while the lender has it at `legal_review` internally. Folding
them into one column would make "how long do lenders actually take?"
unanswerable — which is the core question of Phase 7's lender scorecard.

---

## 2. Submission requires readiness

`submit_to_lender()` refuses unless `applications.stage = 'login_ready'`.

**The workflow stage IS the readiness gate.** Phase 6 defines a "Login Readiness
Checklist"; implementing that as a second checklist table would give two sources
of truth that drift. Instead, a file reaches `login_ready` only by passing
Operations review — so being at that stage *is* the checklist being satisfied.

On submission the function:

1. Creates the `bank_logins` row with `status = 'logged_in'`
2. Computes `target_sanction_at` from `lender_products.login_to_sanction_tat_days`
   using **working** days
3. Writes the first `bank_login_stage_history` row
4. Syncs `applications.lender_id`
5. Advances the workflow, which emits `application.logged_in`

*Verified: L7 — premature submission refused, login recorded with history.*

---

## 3. Lender-side stages (Phase 7)

| Stage | Owner (per Phase 7) |
|---|---|
| Login | Banking Executive |
| Initial Scrutiny | Lender RM |
| Credit Assessment | Lender Credit Team |
| Legal Review | Lender Legal |
| Technical Review | Lender Technical |
| Approval Committee | Lender Credit Authority |
| Sanction | Lender |
| Documentation | Banking + Customer |
| Disbursement | Lender Operations |

`record_bank_stage()` records each transition with dwell time. It is
**idempotent** — re-recording the current status is a no-op, because status
updates arrive by phone and email and get entered twice.

When the lender reaches `under_credit`, the function mirrors that onto our
workflow so queues stay accurate. If the file is already past that point the
mirror is skipped rather than erroring: the lender's status is still worth
recording even when our side has moved on.

---

## 4. Sanction

`record_sanction()` requires `banking.approve` — recording a sanction commits
Borofirst to a set of terms, so it is not routine data entry.

It writes the sanction, computes the EMI, mirrors `approved_amount` and
`interest_rate` back onto the application, and advances the workflow.

`accept_sanction()` refuses an **expired** sanction:

```sql
if v_sanc.valid_until < current_date then
  raise WORKFLOW_BLOCKED 'Sanction expired on ...';
end if;
```

`sweep_sanction_expiry()` runs nightly, marks unaccepted sanctions past validity
and emits `application.sanction_expired` — Phase 7 asks for "Sanction expiry
alerts", and an alert nobody receives is not an alert.

---

## 5. Disbursement is tranche-aware

Construction, builder and project finance disburse in stages. Phase 14
recognises "Partially Disbursed" explicitly.

`record_disbursement()`:

- Auto-numbers the tranche
- **Refuses to exceed the sanctioned amount** — the cumulative check runs before
  the insert
- Requires the sanction to be customer-accepted first
- Advances to `partially_disbursed` or `fully_disbursed` depending on whether the
  cumulative total has reached the sanction

`applications.disbursed_amount` is **derived** by the Phase 06 roll-up trigger,
never written here.

*Verified: L10 — disbursement before acceptance refused; over-disbursement
refused; two tranches summed to exactly the sanctioned amount; stage advanced
correctly at each point.*

---

## 6. Queues (Step 3)

```sql
select * from banking_queue('pending_submission');  -- at login_ready
select * from banking_queue('submitted');           -- with the lender
select * from banking_queue('query_raised');        -- lender query open
select * from banking_queue('sanctioned');
select * from banking_queue('rejected');
select * from banking_queue('disbursed');
select * from banking_queue('completed');
select * from banking_queue('mine');
```

Each row carries `target_sanction_at`, an `is_overdue` flag computed against the
lender's own TAT, and the count of open queries.

Overdue files sort first — the queue is ordered by what is at risk, not by what
arrived first.

*Verified: L14 asserts the `pending_submission` queue contains nothing that is
not actually `login_ready`.*

---

## 7. Dashboard (Step 13)

`banking_dashboard(from, to)` returns:

- `pending_submission`, `submitted`, `open_queries`
- `sanctioned`, `rejected`, `disbursed_count`, `disbursed_amount`
- `overdue_at_lender` — past the lender's TAT and still undecided
- `avg_login_to_sanction_days`
- `by_lender` — submitted, sanctioned and **sanction ratio** per lender

The per-lender breakdown is the number Phase 7 actually asks for: it is what
tells you which lender relationships are working.

---

## 8. Lender performance (Phase 7 KPIs)

`lender_performance(from, to)` implements the documented scorecard:

| Metric | Phase 7 name |
|---|---|
| `logins` / `sanctioned` | Login Acceptance Rate |
| `sanction_ratio` | Sanction Ratio |
| `disbursement_ratio` | Disbursement Ratio |
| `avg_sanction_days` | Average TAT |
| `avg_queries_per_file` | Query Frequency |

**Payout Timeliness** is listed in Phase 7 but is not implemented here — it
depends on `lender_receipts`, which belongs to the Finance phase.

---

## 9. What is not built

Per the Phase 08 exclusions:

- **Finance / commission / payout** — the workflow stage
  `commission_processed` exists so the flow terminates, but no commission logic
  is written.
- **Property Legal / Technical** — stages exist and route correctly; no legal or
  technical business logic.
- **Lender APIs** — Phase 7 §"Lender Integration Layer" notes that many lenders
  have no API and require manual updates. `record_bank_stage()` is that manual
  path. API adapters belong to the integration phase.
