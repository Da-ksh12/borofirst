# 55 — Realtime Architecture

**Phase 09.5**
`src/realtime/registry.ts` · `manager.ts` · `hooks.ts` ·
`src/components/providers/realtime.tsx`

---

## 1. The problem Convex left behind

Convex made **every `useQuery` a live subscription implicitly**. Nobody wrote
subscription code; reactivity was a property of the data layer.

Supabase does not work that way. A `select()` is a request, and it stays stale
until something refetches it. So the reactivity that 65 pages silently depended
on had to be rebuilt as something explicit — without asking every page to hand-
roll channel management.

---

## 2. Invalidate, don't patch

The obvious approach is to apply the realtime payload to the cache: an UPDATE
arrives, patch that row. **That is wrong here**, for two reasons.

**Almost nothing reads raw tables.** Pages call RPCs — `credit_queue()`,
`legal_dashboard()`, `verification_queue()`, `report_deficiencies()` — whose
results are aggregates over many tables. A new row in `applications` does not
tell you the new value of `credit_dashboard()`. You cannot patch an aggregate.

**RLS makes the payload untrustworthy as a mirror.** The realtime stream is
filtered by the subscriber's own policies. A row that moves *out* of your
visibility arrives as an ordinary UPDATE, not a DELETE — patch it and you keep
showing a row you are no longer allowed to see.

So a change invalidates the affected query keys and React Query re-runs the
authoritative query under the caller's own RLS. One extra round trip, and
correctness that does not depend on client-side reasoning about permissions.

---

## 3. Three engineering problems

A naïve `supabase.channel()` per component fails in three ways.

### 3.1 Channel explosion → reference counting

A dashboard with eight widgets that each subscribe to `applications` opens
**eight WebSocket channels for identical data**. Supabase caps concurrent
channels per client, and each one is a server-side subscription.

`RealtimeManager` keys channels on `table::filter` and reference-counts them.
The first subscriber opens the channel; the last to leave closes it. Eight
widgets, one channel.

### 3.2 Invalidation storms → frame coalescing

Bulk-approving 50 documents fires 50 UPDATE events. Invalidating per event
triggers 50 refetches of the same queue.

Invalidations accumulate in a `Set` and flush once per animation frame. Fifty
events cost one refetch. `requestAnimationFrame` rather than a timer because
browsers throttle it in background tabs — a burst on a hidden tab does not spin
the CPU.

### 3.3 Lying about connectedness → tracked state

Because screens no longer refetch on focus, **a dropped socket is invisible**:
the page looks fine and quietly goes stale. In a loan system that is genuinely
dangerous — two officers could act on a file whose status changed twenty
minutes ago.

Connection state is tracked and published. On reconnect, every subscribed table
is invalidated to close the gap of events missed while offline. `<LiveDot>`
shows the real state, and `<ConnectionBanner>` surfaces a drop after a 4-second
grace period (shorter and it flickers on mobile, training people to ignore it).

---

## 4. Area subscriptions

Subscribing to all 26 tables from every screen would be wasteful and would
cause invalidation storms during bulk operations. Screens subscribe to an
**area**:

```ts
useRealtime("credit");        // Credit queue
useRealtime("verification");  // Legal + Technical
useRealtime("documents");     // Document workspace
```

`AREA_TABLES` maps each area to its tables; `TABLE_QUERY_MAP` maps each table
to the query keys a change affects. Both live in `registry.ts`, so a page
cannot drift out of sync with what it actually reads.

`global` — `notifications`, `assignments`, `tasks` — is mounted once by
`RealtimeProvider`, because the notification bell is on every screen.

### Over-invalidation is deliberate

`TABLE_QUERY_MAP` errs toward invalidating too much. A needless refetch costs
one request; a **missed** invalidation shows stale data and defeats the entire
point. React Query only refetches queries with active observers, so unmounted
screens cost nothing.

---

## 5. React Query defaults

Because freshness comes from the socket, the usual defensive refetching is not
just unnecessary but harmful — it doubles request volume for data that was
already pushed.

| Option | Value | Why |
|---|---|---|
| `staleTime` | 60s | Realtime pushes changes; cached data is trusted |
| `refetchOnWindowFocus` | **false** | The socket already told us |
| `refetchOnMount` | **false** | Same |
| `refetchOnReconnect` | **true** | A reconnecting browser genuinely missed events |
| `retry` (queries) | 2, never on 4xx | A 403 does not become a 200 on retry |
| `retry` (mutations) | **false** | Retrying "approve" risks approving twice |

---

## 6. Session lifecycle

Channels authenticate with the user's JWT **at subscribe time**. Leaving them
open across a user switch means the next user's tab holds subscriptions opened
under the previous user's identity.

`RealtimeProvider` therefore:
- tears down every channel on sign-out,
- rebuilds them keyed on `user.id`, so a user switch within one tab rebuilds
  under the new JWT,
- calls `queryClient.clear()` on sign-out, so the previous user's rows cannot
  flash on the next user's screens.

---

## 7. Server-side requirement — NOT YET DONE

Realtime must be enabled per table:

```sql
alter publication supabase_realtime add table public.applications;
alter publication supabase_realtime add table public.application_stage_history;
alter publication supabase_realtime add table public.application_properties;
alter publication supabase_realtime add table public.application_document_checklist;
alter publication supabase_realtime add table public.application_queries;
alter publication supabase_realtime add table public.leads;
alter publication supabase_realtime add table public.customers;
alter publication supabase_realtime add table public.partners;
alter publication supabase_realtime add table public.employees;
alter publication supabase_realtime add table public.credit_assessments;
alter publication supabase_realtime add table public.sanctions;
alter publication supabase_realtime add table public.disbursements;
alter publication supabase_realtime add table public.legal_reviews;
alter publication supabase_realtime add table public.technical_reviews;
alter publication supabase_realtime add table public.technical_review_photos;
alter publication supabase_realtime add table public.properties;
alter publication supabase_realtime add table public.documents;
alter publication supabase_realtime add table public.document_links;
alter publication supabase_realtime add table public.deficiencies;      -- needs 0038
alter publication supabase_realtime add table public.tasks;
alter publication supabase_realtime add table public.assignments;
alter publication supabase_realtime add table public.notifications;
alter publication supabase_realtime add table public.timeline_entries;
alter publication supabase_realtime add table public.approval_requests;
alter publication supabase_realtime add table public.approval_steps;
alter publication supabase_realtime add table public.comments;
alter publication supabase_realtime add table public.workflow_instances;
alter publication supabase_realtime add table public.workflow_history;
```

`deficiencies` requires migration `0038` first.

**RLS still applies to the realtime stream**, so a subscriber receives only
changes to rows their policies let them read. Publication does not widen access.

Until this runs, the client is correct but inert: `useRealtimeStatus()` reports
`disabled` and nothing pushes.

---

## 8. Coverage

| Surface | Area | State |
|---|---|---|
| Notifications | `global` | Client ready |
| Tasks, assignments | `global` | Client ready |
| Dashboard statistics | `dashboard` | Client ready |
| Credit queue | `credit` | Client ready |
| Banking queue | `banking` | **Wired** (`bank/approvals`) |
| Legal / Technical / Verification | `legal` `technical` `verification` | Blocked on `0038`–`0042` |
| Documents, deficiencies | `documents` | Blocked on `0041` |
| Timeline, comments | `timeline` | Client ready |
| Approvals | `approvals` | Client ready |

"Client ready" means the hook exists and the registry maps it; it becomes live
when the publication is enabled and the page calls `useRealtime(area)`.
