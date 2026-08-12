# 34 — Realtime Engine

Phase 06 · Step 8
**Postgres logical replication. RLS-respecting. No polling.**

---

## 1. How it works

Supabase Realtime streams row changes from the `supabase_realtime` publication
over WebSocket. There is no push code: a client subscribes to a table, and
`INSERT`/`UPDATE`/`DELETE` arrive as they commit.

```
business change → COMMIT → WAL → logical replication → Realtime → subscribed clients
```

**Realtime respects RLS.** A client subscribing to `tasks` receives only rows
its policies permit. The publication widens the *stream*, not the *security
boundary*. That property is what makes it safe to publish operational tables at
all.

---

## 2. Published tables

| Table | Drives |
|---|---|
| `notifications` | Badge count, toasts |
| `tasks` | Work queue reordering |
| `assignments` | Ownership changes |
| `timeline_entries` | Live case history |
| `comments` | Live discussion |
| `workflow_instances` | Stage changes |
| `approval_requests` | Approval queue |
| `domain_events` | Generic dashboard hook |

Enabled by migration 0031, guarded so it is a no-op on plain PostgreSQL where
the publication does not exist.

---

## 3. REPLICA IDENTITY — a real trade-off

```sql
alter table notifications      replica identity full;
alter table tasks              replica identity full;
alter table assignments        replica identity full;
alter table workflow_instances replica identity full;
```

`FULL` includes the **OLD** row on UPDATE and DELETE. Without it a client sees
only the primary key and cannot tell what changed — "task 47 updated" is not
enough to decide whether to move it between columns on a board.

`timeline_entries` is deliberately left **DEFAULT**. Entries are insert-only, so
the OLD row is never needed, and `FULL` would roughly double WAL volume on what
will be the busiest table in the system.

This is a per-table decision, not a blanket setting.

---

## 4. Client usage

The subscription helper was built in Phase 03 (`src/supabase/realtime.ts`):

```ts
import { subscribeToTable } from "@/supabase/realtime.ts";

useEffect(() => {
  const unsubscribe = subscribeToTable<Notification>(
    { table: "notifications", event: "INSERT",
      filter: `recipient_user_id=eq.${userId}` },
    (payload) => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      toast(payload.new.title);
    },
  );
  return unsubscribe;   // MUST unsubscribe
}, [userId]);
```

The helper no-ops safely when Supabase is unconfigured, so call sites need no
environment guard.

---

## 5. Two rules that matter

**Always unsubscribe.** A leaked channel holds a connection; leaked channels
across a few hundred users hit the connection cap and Realtime stops working for
everyone. `subscribeToTable()` returns the unsubscribe function precisely so it
can be returned from `useEffect`.

**Filter server-side, not client-side.**

```ts
// Correct — the server filters
{ table: "notifications", filter: `recipient_user_id=eq.${userId}` }

// Wrong — every row crosses the wire, then is discarded
{ table: "notifications" }   // ...and filter in the callback
```

RLS would still prevent seeing others' rows, but an unfiltered subscription on a
busy table wakes every client on every write.

---

## 6. What Realtime is *not* for

- **Not a queue.** Delivery is best-effort: a disconnected client misses events.
  Guaranteed side-effects go through the event bus, which retries.
- **Not an event bus.** The `realtime_broadcast` handler in `event_subscriptions`
  is a no-op that exists so the behaviour is visible in configuration rather
  than invisible magic. The delivery is logical replication, not the worker.
- **Not authorisation.** A subscription is filtered by RLS, but a client should
  still not subscribe to tables it has no business reading.

---

## 7. Reconnection

The client library reconnects automatically, but **events during the gap are
lost**. Any screen relying on realtime must also load its state on mount, and
treat realtime as an optimisation rather than the source of truth.

The pattern: fetch on mount → subscribe → invalidate the query cache on each
event. State is always re-derivable from the database.

---

## 8. Capacity

Supabase Realtime limits concurrent connections per plan. At the documented
scale (a few hundred concurrent staff) the eight published tables are
comfortable.

Two things to watch as volume grows:

- `domain_events` is published for dashboard convenience but is the
  highest-frequency table. If dashboards start to lag, unpublish it and drive
  them from the specific tables instead.
- `timeline_entries` grows fastest; its DEFAULT replica identity keeps WAL
  overhead low, which is why that choice was made now rather than later.

---

## 9. Verification status

Realtime is **configured but not observed working**, because no Supabase project
exists (Phase 03 Blocker 2, still open). What has been verified:

- The publication block executes correctly and no-ops on plain PostgreSQL
- `REPLICA IDENTITY` is set as intended
- RLS policies on every published table are in place and tested (44 assertions)

What cannot be verified without a project: actual WebSocket delivery, and
end-to-end latency.
