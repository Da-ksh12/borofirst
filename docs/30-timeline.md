# 30 — Timeline Engine

Phase 06 · Step 4
**Read-optimised projection of the event log. Written synchronously.**

---

## 1. What it is

Every record carries a human-readable history:

```
Lead → Created → Assigned → Document Uploaded → Credit Approved
     → Legal Approved → Technical Approved → Sanctioned → Disbursed
```

`timeline_entries` is a **projection** of `domain_events`, not a second source
of truth. The event log remains authoritative; the timeline exists to be read.

---

## 2. Why synchronous

Notifications are asynchronous — nobody minds an email two seconds late.

The timeline is **not**. A user who approves a file and sees no entry assumes
the click failed. So a trigger on `domain_events` writes the entry in the same
transaction:

```
emit_event() → INSERT domain_events → trigger → INSERT timeline_entries
                                    → INSERT event_deliveries (async from here)
```

One extra insert. The cost is trivial; a timeline that lags by a worker cycle
looks broken.

*Verified: E4.*

---

## 3. Opt-in per event type

```sql
event_types (
  writes_timeline    boolean,
  timeline_template  text,     -- 'Moved from {from_stage} to {to_stage}'
  timeline_icon      text,     -- lucide icon name
  timeline_severity  text      -- info | success | warning | error
)
```

Not every event belongs on a timeline. `iam.user_login` and
`document.superseded` are flagged `false` — they are noise on a record's
history.

*Verified: E4 asserts an opt-out event creates no entry.*

### Templates

`tl_render()` substitutes `{placeholders}` from the payload. Unresolved
placeholders are stripped rather than left as literal `{lender_name}`, which
would look broken.

---

## 4. Denormalisation is deliberate

`timeline_entries` stores `actor_name`, `actor_role`, `department_name`
directly rather than joining.

Two reasons:

1. **It is rendered constantly.** A timeline must not join five tables.
2. **It must survive deletion.** If a user is removed, "Approved by Priya Sharma
   on 12 March" must still read correctly. A join would render "Approved by
   (deleted)" — destroying the audit value of the record.

---

## 5. Parent linkage

An entry can carry `parent_entity_type` / `parent_entity_id`, so a document's
event also surfaces on its application's timeline:

```sql
select * from get_timeline('application', :app_id, p_include_children => true);
```

Returns the application's own entries **plus** every linked document, review and
approval — the single view an operations user actually wants.

---

## 6. Internal vs external

`is_internal` decides whether an entry appears in customer- and partner-facing
views.

```sql
-- Staff view
select * from get_timeline('application', :id, p_include_internal => true);

-- Customer portal — MUST pass false
select * from get_timeline('application', :id, p_include_internal => false);
```

Enforced in **two** places:

1. `get_timeline()` filters by the flag
2. RLS on `timeline_entries` denies internal rows to customer/partner principals

Two layers because a future caller might query the table directly. RLS is the
boundary; the function is the convenience.

---

## 7. Indexes

| Index | Serves |
|---|---|
| `(entity_type, entity_id, occurred_at desc)` | The main read |
| `(parent_entity_type, parent_entity_id, ...)` | Child roll-up |
| `(entity_type, entity_id, ...) where not is_internal` | Customer portal |
| `(actor_user_id, occurred_at desc)` | "What did this person do?" |

The partial index on non-internal entries matters: customer portals are the
highest-traffic read and should not scan past internal rows.

---

## 8. Realtime

`timeline_entries` is in the `supabase_realtime` publication, so an open case
screen updates without a refresh.

`REPLICA IDENTITY` is left **DEFAULT**, not FULL. Entries are insert-only, so
the OLD row is never needed, and FULL would double WAL volume on what will be
the busiest table in the system.

---

## 9. Growth

The timeline grows monotonically — roughly 15–30 entries per application.

At the documented volume (1,000 applications/month) that is ~25k rows/month,
~300k/year. Comfortable for years. Beyond that, monthly range partitioning on
`occurred_at` is the natural move, with no application change required.

---

## 10. Adding a timeline event

```sql
-- 1. Register the type with a template
insert into event_types (code, name, domain, entity_type,
                         writes_timeline, timeline_template,
                         timeline_icon, timeline_severity)
values ('application.reworked', 'Sent for rework', 'application', 'application',
        true, 'Sent back for rework: {reason}', 'Undo2', 'warning');

-- 2. Emit it. The entry appears automatically.
select emit_event('application.reworked', 'application', :id,
                  jsonb_build_object('reason', 'Missing income proof'));
```

No timeline code is written. Ever.
