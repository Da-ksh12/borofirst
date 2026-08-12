# 27 — Event Bus

Phase 06 · Step 1
**67 event types · transactional outbox · at-least-once delivery**

---

## 1. Why an outbox, not a webhook

The brief says "Replace Make.com completely." The important part is not
replacing the *tool* — it is replacing the *delivery guarantee*.

A webhook fired from application code after `COMMIT` can be lost: the process
dies, the network drops, the remote returns 500, and nothing knows. There is no
record that the side-effect was supposed to happen.

`emit_event()` writes to `domain_events` **inside the same transaction** as the
business change:

```
BEGIN
  UPDATE applications SET stage = 'sanctioned' ...
  INSERT INTO domain_events ...          ← same transaction
  INSERT INTO event_deliveries ...       ← same transaction
COMMIT
```

Either both land or neither does. A worker then delivers with retry.

**Consequence:** emitting an event performs **no I/O**. It inserts rows. A slow
WhatsApp API can never slow down — or roll back — a loan disbursement.

---

## 2. Tables

| Table | Purpose |
|---|---|
| `event_types` | Catalogue. Configuration, not an enum — a new event is an INSERT |
| `domain_events` | Append-only outbox. The source of truth for "what happened" |
| `event_subscriptions` | Which handler reacts to which event pattern |
| `event_deliveries` | One row per event × subscription, with retry state |

`domain_events` and `event_deliveries` use `bigserial` keys: high-volume,
insert-heavy, strictly ordered logs where a monotonic key materially helps.
Both are candidates for monthly range partitioning once volume justifies it.

---

## 3. Emitting

```sql
select emit_event(
  p_event_code  => 'application.sanctioned',
  p_entity_type => 'application',
  p_entity_id   => v_app_id,
  p_payload     => jsonb_build_object('sanctioned_amount', 4000000),
  p_idempotency_key => 'sanction-' || v_sanction_id
);
```

Automatically captured, so handlers need no joins: actor, actor's dominant role,
company, org unit, department, correlation id.

### Idempotency

Supplying `p_idempotency_key` makes a retry return the **existing** event rather
than creating a second one. Enforced by a unique index on
`(event_code, idempotency_key)`, so it holds under concurrency.

*Verified: E2.*

### Unknown events fail loudly

Emitting an unregistered code raises. Silently accepting `lead.craeted` would
mean the typo produces no notifications and nobody notices for a month.

*Verified: E3.*

---

## 4. Subscriptions

Pattern matching: `'*'`, `'application.*'`, or an exact code. Optional
`payload_filter` (a JSON containment test) narrows further — e.g. only Home Loan
applications.

| Handler type | Effect |
|---|---|
| `notification` | Resolves recipients and creates notifications |
| `realtime_broadcast` | Delivered by Postgres logical replication (see §7) |
| `webhook` | Outbound HTTP to a configured integration |
| `workflow_advance` | Fires a workflow transition |
| `task_create` | Creates a task |
| `edge_function` | Invokes another Edge Function |
| `sql_function` | Calls a SQL routine |
| `timeline_write` | No-op — the timeline is written synchronously (§6) |

`is_blocking` halts remaining subscribers when one fails. Use it for
order-critical chains; leave it false so one failing channel does not suppress
the others.

---

## 5. Delivery, retry, dead-letter

```
pending → running → succeeded
              ↓
           failed → (back-off) → running → …
              ↓  attempts exhausted
            dead   ← human intervention required
```

Default back-off: **30s → 5min → 30min**, per subscription.

Workers claim with `FOR UPDATE SKIP LOCKED`, so any number can run concurrently
without a distributed lock. A crashed worker's rows are released by
`reclaim_stale_deliveries()` after 10 minutes.

`replay_event_delivery(id)` requeues a dead delivery once the underlying fault
is fixed.

*Verified: E15 (exclusive claim, back-off, dead-letter, replay), E16 (stale lease).*

### The health metric that matters

```sql
select * from v_event_bus_health;
```

`deliveries_dead > 0` means **a business side-effect did not happen** and a
human must decide. That number is the single most important operational signal
in the engine — monitor it.

---

## 6. Delivery semantics

**At-least-once, not exactly-once.** A handler may run twice: it succeeded but
the completion write failed, and the row was retried. Handlers must therefore be
idempotent — creating a notification twice is tolerable; charging a card twice is
not, so a payment handler must use an idempotency key of its own.

Exactly-once was not attempted. It requires distributed transactions between
Postgres and every external service, which is not achievable here and is the
wrong trade for this system.

---

## 7. What is NOT in the bus

**The timeline is written synchronously**, by a trigger on `domain_events`
(migration 0027), not by a subscription. Users expect a timeline entry the
instant they act; an async timeline that lags by a worker cycle looks broken.
Notifications stay async — nobody minds an email two seconds late.

**Realtime is not pushed by the worker.** Supabase Realtime streams row changes
from the `supabase_realtime` publication; clients are already subscribed. The
`realtime_broadcast` handler exists so the behaviour is visible in configuration
rather than invisible magic.

---

## 8. The worker

`supabase/functions/event-worker/index.ts`, scheduled every minute.

- Reclaims stale leases, then drains in batches of 25
- Stops at 50 s to stay inside the Edge Function limit; unclaimed work is picked
  up next run
- Runs a batch concurrently — handlers are independent
- A handler that throws is caught and recorded as a failure, never crashing the
  worker

---

## 9. Event catalogue

67 types across 16 domains. Naming is `domain.past_tense`, enforced by a CHECK.

Past tense matters: `lead.created` states a fact that already happened.
`create.lead` would be a command, and a command can be refused — an event cannot.

Notable groups: lead (7), document (8), application lifecycle (15), workflow (8),
approval (5), task (4), finance (5), IAM (4).

---

## 10. Adding an event

1. `INSERT INTO event_types (...)` — set `writes_timeline` and a template if it
   should appear on a record's history
2. Call `emit_event('your.code', ...)` from the business operation
3. Optionally add a `notification_rules` row for who should hear about it

No code deployment is required for steps 1 and 3.
