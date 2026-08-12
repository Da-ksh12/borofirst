# `src/events/` — not used on the client

Events are a **server-side** concern in Borofirst. Phase 06 built a
transactional outbox in PostgreSQL:

```
business function → emit_event() → domain_events → event_deliveries
                                                 → event-worker (Edge Function)
```

The browser neither emits nor consumes domain events. It observes their
*effects* through Supabase Realtime — see `src/realtime/`, which maps Postgres
changes to React Query invalidations.

Nothing should be added here. If you find yourself wanting to emit an event from
the client, the operation belongs in a database function instead.
