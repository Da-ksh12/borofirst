# 26 — Workflow Engine

Phase 06 · Step 2
**Configurable state machine. No hardcoded workflows.**

---

## 1. Principle

> "Do NOT hardcode workflows. Workflow should be stored in database."

A workflow is five tables of data:

```
workflow_definitions      what process this is
  └── workflow_stages     the states
  └── workflow_transitions which moves are legal, and who may make them
  └── workflow_actions    what happens on entry/exit/transition
workflow_instances        one live run against one entity
  └── workflow_history    every movement, with dwell time
```

Adding a stage, changing routing, or making Legal and Technical run in parallel
is an INSERT. No module contains an `if stage == 'x'` ladder.

---

## 2. The single entry point

**No module may write `workflow_instances.current_stage_id` directly.** Three
functions own all movement:

| Function | Purpose |
|---|---|
| `start_workflow(entity_type, entity_id, definition_code, context)` | Begin |
| `advance_workflow(instance_id, to_stage_code, action, notes, context_patch)` | Move |
| `rollback_workflow(instance_id, to_stage_code, reason)` | Correct a mistake |
| `cancel_workflow(instance_id, reason)` | Abandon |

Each validates, records history, manages the SLA clock, and emits an event.

---

## 3. What `advance_workflow` enforces

In order:

1. **Instance is active** — a completed workflow cannot be nudged
2. **The transition is declared** — this is what makes it a state machine rather
   than a free-for-all. You cannot jump from "documents pending" to "disbursed"
3. **Permission** — `workflow_transitions.required_permission_id`; a denial is
   written to `audit.authorization_denials`
4. **Note required** — where `requires_note` is set (rejections, returns)
5. **Entry condition** — the target stage's `entry_condition` against the
   instance context
6. **Transition condition** — the transition's own predicate

Only then does it move, close the outgoing SLA, open the incoming one, write
history with dwell time, and emit.

*Verified: E5 (start→advance, SLA, history), E6 (undeclared transition refused).*

---

## 4. Conditions

`wf_evaluate_condition(condition, context)` supports:

```jsonc
{"product_category": "HL"}          // exact
{"amount": {"$gt": 2500000}}        // $gt $gte $lt $lte
{"stage": {"$in": ["a","b"]}}       // membership
{"lender_id": {"$exists": true}}    // presence
{"status": {"$ne": "rejected"}}     // inequality
```

**Deliberately not a general expression language.** An eval-style rule engine
inside the database is an injection surface and cannot be reasoned about. An
unknown operator returns `false` — fail closed.

---

## 5. Parallel stages

Legal and Technical run concurrently (Phase 14). Stages sharing a
`parallel_group` do not advance the instance individually:

```
intake ──┬──> legal_review   ──┐
         └──> technical_review ─┴──> banking
```

Completing `legal_review` records `parallel_state.property_review.legal_review =
true` and returns:

```json
{ "advanced": false, "reason": "awaiting_parallel_siblings" }
```

The instance moves only when every sibling reports done. A rollback clears
`parallel_state` — re-running those stages is the point.

*Verified: E7.*

---

## 6. Rollback vs backward

These are different and the distinction matters.

| | `backward` transition | `rollback_workflow()` |
|---|---|---|
| What it is | Part of the designed flow — "return for correction" | Correction of a **mistake** |
| Declared? | Yes, in `workflow_transitions` | No — bypasses the state machine |
| Permission | The transition's own | `workflow.configure` or super admin |
| Reason | Optional | **Mandatory** |
| Target | Any declared target | Must appear in `workflow_history` |
| SLA | Normal | Open trackers **waived** |
| Audit | Ordinary history row | `workflow.rolled_back` event |

Rolling back to a stage the instance never occupied is refused — that is not a
rollback.

*Verified: E8 (reason required, target validated, privilege enforced).*

---

## 7. SLA

Every documented SLA is in **working** hours. `wf_sla_target()` uses
`add_working_days()`, which consults `holidays` and skips weekends — calendar
arithmetic would overstate every breach across a weekend.

```
stage entered → sla_trackers row (target_at, warn_at)
              → sweep_sla_breaches() every 10 min
                  ├── past warn_at  → at_risk
                  └── past target_at → breached + workflow.sla_breached event
stage left    → tracker closed, status met|breached, breach_minutes recorded
```

Because trackers are closed with an outcome, "what is our average TAT in Credit,
and how often do we breach?" is one query.

*Verified: E18.*

> **Open item:** `add_working_days()` treats Saturday as non-working. Many
> Indian financial firms work six days. If Borofirst does, every SLA is
> currently miscalculated. Tracked as **MB-11**.

---

## 8. Introspection — driving the UI

```sql
select * from available_transitions(instance_id);
```

Returns each legal move with `permitted` — so the UI renders the buttons the
user may actually press, and greys out the rest, from the same source the engine
enforces.

```sql
select current_workflow_state('application', app_id);
```

Returns stage, department, SLA status and overdue flag in one call.

---

## 9. Reference workflow

`ENGINE_REFERENCE` (seeded in 0032) is a five-stage fixture with one parallel
group, used by the test suite to exercise start / advance / parallel / reject /
rollback **without depending on any business module**.

The real LOS workflow is seeded by its own phase. Seeding it here would be
implementing LOS, which this phase excludes.

---

## 10. Defining a workflow

```sql
-- 1. Definition (must be approved before instances can run)
insert into workflow_definitions (company_id, code, name, entity_type,
                                  is_current, approval_status, approved_at)
values (:co, 'HOME_LOAN', 'Home Loan Process', 'application',
        true, 'approved', now());

-- 2. Stages, with SLA in working hours
insert into workflow_stages (workflow_definition_id, code, name, sequence,
                             is_initial, department_id, sla_hours)
values (:def, 'credit_review', 'Credit Review', 3, false, :credit_dept, 8);

-- 3. Transitions, with the permission required to fire them
insert into workflow_transitions (workflow_definition_id, from_stage_id,
                                  to_stage_id, action, required_permission_id)
values (:def, :ops, :credit, 'forward',
        (select id from permissions where code = 'credit.edit'));
```

Nothing above is code. All of it is configuration a Phase 20 admin screen can
edit.
