# PHASE 06 — COMPLETION REPORT

**Enterprise Business Engine**
Date: 2026-08-05
Status: **Complete and verified against PostgreSQL 17.2.**

---

## 1. Verified build

`.\database\apply.ps1` rebuilds from an empty database and runs three suites.

| Metric | Phase 05 | **Phase 06** |
|---|---|---|
| Tables | 165 | **183** (+18) |
| RLS policies | 325 | **357** (+32) |
| Triggers | 171 | **173** |
| Functions | ~300 | **339** |
| Indexes | ~590 | **653** |
| Event types | — | **67** |
| Status transitions | — | **59** |
| Business error codes | — | **20** |
| Migration failures | 0 | **0** |

### Test results — 44 assertions, all passing

| Suite | Assertions | Result |
|---|---|---|
| Phase 04 — schema & RLS smoke | 9 | **pass** |
| Phase 05 — IAM | 15 | **pass** |
| **Phase 06 — business engine** | **20** | **pass** |

```
PASS E1  emit_event: 1 event, 3 deliveries, actor captured
PASS E2  idempotency key collapses retries to one event
PASS E3  unregistered event type rejected
PASS E4  timeline written synchronously; template rendered; opt-out honoured
PASS E5  workflow start -> advance, SLA opened, history recorded
PASS E6  undeclared transition refused (state machine holds)
PASS E7  parallel group holds until all siblings report done
PASS E8  rollback: reason required, target validated, privilege enforced
PASS E9  status engine: legal/illegal/reason-required all enforced
PASS E10 assignment: single active owner, full history, idempotent
PASS E11 tasks: created, SLA due date, ownership enforced, assignment released
PASS E12 approval: sequential 2-level, self-approval blocked, trail complete
PASS E13 unconfigured approval authority fails loudly (never auto-approves)
PASS E14 comment visibility: internal notes never reach the customer
PASS E15 worker: exclusive claim, back-off retry, dead-letter, replay
PASS E16 stale worker lease reclaimed
PASS E17 business error registry: codes raise correctly, unknown codes rejected
PASS E18 SLA sweep: breach detected, marked and emitted
PASS E19 document lifecycle: upload + verify emitted, timeline built
PASS E20 engine configuration is coherent
```

---

## 2. Success criteria

| Criterion | Status | Evidence |
|---|---|---|
| Event Bus | ✅ | 67 types, outbox, retry, dead-letter — E1–E3, E15, E16 |
| Workflow Engine | ✅ | Configurable, parallel, rollback — E5–E8 |
| Status Engine | ✅ | 59 transitions, one registry — E9 |
| Timeline | ✅ | Synchronous projection, templates — E4, E19 |
| Audit Logs | ✅ | Five trails, immutable — Phase 04/05 + `status_history` |
| Task Engine | ✅ | Types, SLA, escalation, reminders — E11 |
| Notification Engine | ✅ | Declarative recipients, multi-channel — E20 |
| Approval Engine | ✅ | 4 modes, maker-checker — E12, E13 |
| Assignment Engine | ✅ | Generic, single-owner, history — E10 |
| Realtime Engine | ⚠️ | Configured; **not observed** — no Supabase project |
| File Events | ✅ | Document lifecycle → events → timeline — E19 |
| Activity Feed | ✅ | `v_activity_feed`, `my_activity_feed()` |
| Automated Tests | ✅ | 20 engine assertions in the harness |
| Documentation | ✅ | Docs 26–34 + this report |

**One criterion cannot be ticked honestly.** Realtime is configured and its RLS
is tested, but WebSocket delivery cannot be observed without a live project.

---

## 3. Delivered

### Migrations (8)

| File | Contents |
|---|---|
| `0025_event_bus.sql` | `event_types`, `domain_events`, `event_subscriptions`, `event_deliveries`, `emit_event()`, worker API, health view |
| `0026_workflow_runtime.sql` | `workflow_actions`, `start/advance/rollback/cancel_workflow()`, conditions, parallel groups, SLA, `available_transitions()` |
| `0027_status_and_timeline.sql` | `status_transitions`, `status_history`, `change_status()`, `timeline_entries`, `write_timeline()`, `get_timeline()` |
| `0028_task_and_assignment.sql` | `assignments`, `assign_entity()`, `claim_assignment()`, round-robin, `task_types`, `tasks`, escalation, reminders |
| `0029_approval_and_comments.sql` | `approval_steps`, `approval_decisions`, `request_approval()`, `decide_approval()`, `comments`, mentions, attachments |
| `0030_notification_feed_errors.sql` | `business_error_codes`, `notification_rules`, `dispatch_notification()`, document lifecycle trigger, activity feed |
| `0031_engine_rls_and_realtime.sql` | RLS on all 18 new tables, realtime publication, replica identity |
| `0032_engine_seed.sql` | 67 event types, 10 notification rules, 59 status transitions, 7 task types, reference workflow |

### Edge Function

`event-worker/index.ts` — the Make.com replacement. Claims with
`FOR UPDATE SKIP LOCKED`, dispatches seven handler types, retries with back-off,
dead-letters on exhaustion.

### Tests & tooling

`database/tests/engine_test.sql` (20 assertions); `apply.ps1` extended to three
suites on three separate databases.

### Docs

26 workflow · 27 event bus · 28 status · 29 notification · 30 timeline ·
31 audit · 32 task/assignment · 33 approval/comments · 34 realtime.

---

## 4. Decisions worth knowing

**The outbox is the point, not the tool.** Replacing Make.com is not about
moving HTTP calls into our code — it is about the delivery guarantee. A webhook
fired after `COMMIT` can be lost with no record. An outbox row is written in the
same transaction as the business change, so it cannot be. Emitting an event
performs no I/O; a slow WhatsApp API can never roll back a disbursement.

**Timeline is synchronous; notifications are not.** A user who acts and sees no
timeline entry assumes the click failed. Nobody minds an email two seconds late.
Different guarantees for different consumers, deliberately.

**Conditions are not an expression language.** `wf_evaluate_condition()` supports
a fixed operator set (`$gt`, `$in`, `$exists`, …). A general eval engine inside
the database is an injection surface that cannot be reasoned about. Unknown
operators return false — fail closed.

**Unconfigured approval authority fails loudly.** `request_approval()` deletes
the request and raises when no matrix row matches. Auto-approving because nobody
configured an authority is how unapproved money leaves a company.

**Tasks do not own their assignee.** Ownership lives in `assignments`. A column
would create a second assignment mechanism with its own history and its own bugs.

**One active owner is a unique index**, not a convention. Two owners is the
classic cause of duplicated work and disputed commission.

**Delivery is at-least-once, not exactly-once.** Handlers must be idempotent.
Exactly-once would require distributed transactions with every external service —
not achievable, and the wrong trade here.

---

## 5. A bug the tests caught in my own work

**E20 failed on first run.** Four seeded notification rules —
`approval_requested`, `approval_decided`, `approval_rejected`, `comment_mention` —
had **no recipient source configured**. They would have produced zero
notifications, silently, forever. No constraint catches that: a rule with no
recipients is valid SQL and useless behaviour.

The fix required two genuine engine additions:

- `notify_pending_approvers` — resolves approvers **structurally** from
  `approval_steps`, because `can_decide_step()` depends on `auth.uid()` and
  returns nothing in a background worker.
- `notify_payload_path` extended to handle **arrays**, because
  `comment.posted` carries `mentioned_user_ids[]` while `task.escalated` carries
  a single id.

Worth recording because it is exactly the class of defect that ships quietly and
is discovered months later when someone asks why they never got notified.

---

## 6. Other defects found by execution

| Found | Fix |
|---|---|
| `claim_event_deliveries` used correlated subqueries in JOIN clauses | Rewritten as a three-stage CTE |
| `make_interval(hours => numeric)` — the function needs integer | `(expr) * interval '1 hour'` |
| Bare CASE assigned to `sla_status` / `workflow_instance_status` | Explicit enum casts |
| `authorization_denials.surface` CHECK rejected `'workflow'` | Widened to include `workflow`, `engine` |
| `RAISE ... COLUMN_NAME` is not valid PL/pgSQL | It is spelled `COLUMN` |

None of these would have been found by reading the SQL.

---

## 7. Scope discipline

Nothing department-specific was implemented. No Finance, Banking, Legal,
Technical, HRMS, Reports or APIs.

Two judgement calls worth stating:

**Event types for business domains were registered.** `application.credit_approved`
exists in `event_types`. Registering the vocabulary is Step 1 of this phase;
implementing Credit is not. No credit logic was written.

**A reference workflow was seeded.** `ENGINE_REFERENCE` is a five-stage fixture
with one parallel group, used by the test suite to prove the engine without
depending on a business module. The real LOS workflow belongs to its own phase.

---

## 8. Open items

### Blocking (unchanged since Phase 03)

1. **No Supabase project.** Realtime, Edge Function deployment and end-to-end
   delivery cannot be observed. You indicated credentials would be supplied
   manually; everything is ready to receive them.
2. **Hosting question.** `@usehercules/vite` is a build plugin; whether it can be
   removed still gates the cutover.

### New in Phase 06

3. **Email / SMS / WhatsApp adapters not built.** `notification_deliveries` rows
   are created in `queued` state; the provider adapters are a Phase 07
   integration task. Vendors are unconfirmed (**MB-12**).
4. **`workflow_actions` is defined but not executed.** The table and its
   constraints exist; the runtime honours transitions and conditions but does not
   yet fire per-stage actions. Subscriptions cover the same ground today, so this
   is a refinement rather than a gap.
5. **No partitioning yet.** `domain_events`, `audit.record_changes` and
   `timeline_entries` are the growth tables. Monthly range partitioning is the
   natural move; premature partitioning costs planning time for no benefit at
   current volume.

### Carried forward

6. **MB-11 — working week.** `add_working_days()` treats Saturday as
   non-working. If Borofirst works six days, **every SLA in the engine is
   currently miscalculated**. This now has teeth: the workflow engine computes
   real SLA targets from it.
7. **MB-08 — retention periods.** Nothing is purged. `domain_events` and
   `timeline_entries` grow without bound.

---

## 9. What the next module has to do

Every future module plugs in rather than reimplementing:

| Need | Call | Do NOT |
|---|---|---|
| Record something happened | `emit_event()` | Write your own log |
| Move a case forward | `advance_workflow()` | Write `current_stage_id` |
| Change a status | `change_status()` | Write the column directly |
| Show history | `get_timeline()` | Build a per-module timeline |
| Assign work | `assign_entity()` | Add an `assigned_to` column |
| Create work | `create_task()` | Build a module task table |
| Get a decision | `request_approval()` | Write approval logic |
| Notify | Add a `notification_rules` row | Call a send function inline |
| Discuss | `post_comment()` | Add a notes column |
| Fail | `raise_business_error()` | Ad-hoc `RAISE EXCEPTION` |

If a future phase adds a `lead_timeline` table or an `assigned_to` column, the
engine has been bypassed and the duplication this phase existed to prevent has
started.

---

## 10. Files changed

| Category | Count |
|---|---|
| Migrations added | 8 |
| Migrations modified | 1 (`0023` — widened a CHECK constraint) |
| Edge Functions added | 1 |
| Test files added | 1 |
| Test files modified | 1 (`engine_test.sql` E20 assertion) |
| Tooling modified | 1 (`apply.ps1` — third suite) |
| Docs added | 10 |
| **Application/UI files modified** | **0** |

No page, route, component or UI file was touched. The frontend bundle is
unchanged.
