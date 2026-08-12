# 52 — Verification Workflow & Approval

**Phase 09 · Steps 7, 8, 9**
Tests: `database/tests/property_verification_test.sql` — P3, P4, P5, P10, P15

---

## 1. Where verification sits

Legal and Technical are stages **80** and **90** of the `LOAN_APPLICATION`
workflow defined in Phase 08 (`0033`). Phase 08 built the stages and proved the
routing; Phase 09 fills them.

```
credit_approved (60)
      |
operations_review (70)
      |
      +--> legal_review (80) -----+
      |     parallel group        |
      +--> technical_review (90) -+
                                  |
                            login_ready (100)
```

Both stages carry `entry_condition {"requires_property_review": true}`, so an
unsecured file skips them entirely (asserted by Phase 08's L6/L6b).

---

## 2. The parallel group

Legal and Technical run **concurrently**. `advance_workflow()` records each
branch's completion in `workflow_instances.parallel_state` and holds the file
until every sibling reports done. Only then does it move to `login_ready`.

### A defect this phase found

The gate applied to **every** transition out of a parallel stage, including
rejections. A file declined by Legal sat in the workflow waiting for Technical
to finish inspecting collateral that was no longer being lent against — a
rejected file that never reached `rejected`.

Fixed in `0026`: only **forward** movement waits. A reject or a backward return
is an exit from the group, not a completion of it. Those paths clear the stage's
completion flag (so re-entering the group re-requires the work) and move the
instance immediately.

Phase 06's E7 still asserts the forward hold; Phase 09's P4 asserts the
rejection exit. Both are correct and both now pass.

---

## 3. Approval authority

Every decision separates **approve**, **reject** and **edit** into distinct
permissions:

| Action | Legal | Technical |
|---|---|---|
| Approve / conditionally approve | `legal.approve` | `technical.approve` |
| Reject | `legal.reject` | `technical.reject` |
| Return / hold | `legal.edit` | `technical.edit` |

An officer holds `*.edit` and `*.view` only. P3 asserts a Legal Officer cannot
approve; P5 asserts the technical gates hold for the Head of Technical too.

Denials are logged through `log_authorization_denial()` with the user, the
required permission and the entity — subject to the transaction caveat carried
forward from Phase 08 §9.5.

---

## 4. Deficiency-driven hold

`hold` deliberately **does not move the workflow**. The file stays in the
department while the deficiency is chased, so it remains in that department's
queue and against that department's SLA. Moving it would make the delay
invisible.

The complementary control is on approval: `decide_technical` refuses to approve
while a blocking deficiency linked to the review is open (P10).

---

## 5. Everything runs through the engines

| Concern | Uses | Not |
|---|---|---|
| Stage movement | `advance_workflow()` | direct `UPDATE` |
| Status changes | `change_status()` | an `if` ladder |
| Assignment | `assign_entity()` | a module assignment table |
| Tasks | `create_task()` | a module task table |
| Timeline | `emit_event()` → automatic | a module timeline |
| Notifications | `notification_rules` | inline send calls |
| Errors | `raise_business_error()` | ad-hoc `RAISE` |
| SLA dates | `add_working_days()` | naive date arithmetic |
| LTV | `compute_ltv()` (Phase 08) | a second implementation |

**P15 asserts this structurally**, in three ways:

1. Every Phase 09 application whose stage is not `draft` has a matching
   `application_stage_history` row. A direct stage update fails the test.
2. No `domain_events` row carries an event code absent from `event_types`.
3. No deficiency exists without an application, so none can sit outside the RLS
   reachability path.

---

## 6. Row-level security

`deficiencies` has RLS **enabled and forced**.

| Policy | Rule |
|---|---|
| `deficiencies_read` | super admin, or `can_access_case()` on the parent application |
| `deficiencies_write` | `documents.edit` or `applications.edit` |

Reachability is inherited from the application rather than duplicated, so a
deficiency is visible to exactly the people who can see the file it is about.

All write paths go through `SECURITY DEFINER` functions that enforce their own
permission checks, so the table policies are defence in depth rather than the
only control.
