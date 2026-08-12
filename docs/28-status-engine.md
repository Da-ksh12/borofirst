# 28 — Status Engine

Phase 06 · Step 3
**59 transitions across 5 domains. One place that decides what is legal.**

---

## 1. The problem it solves

> "Status changes should never be duplicated across modules."

Phase 04 defined statuses as PostgreSQL enums — correct, because they are fixed
state machines the application branches on.

What was missing is governance of the **transitions**. Without it, every module
grows its own `if status = 'x' then allow 'y'` ladder, and they drift: Leads
allows `contacted → lost` without a reason, Applications requires one, and
nobody can say which is right.

`status_transitions` is the single registry. Statuses stay as enums; this table
references their labels as text.

---

## 2. Table

```sql
status_transitions (
  status_domain,        -- lead | application | document | kyc | payout | task | ...
  from_status,          -- null = initial state
  to_status,
  required_permission_id,
  allowed_role_codes,   -- narrower gate, regardless of permission
  requires_reason,      -- forces a reason (rejections, cancellations)
  is_terminal,
  condition,            -- same JSON predicate syntax as workflow conditions
  action_label          -- what the button says
)
```

Unique on `(domain, from_status, to_status)`.

---

## 3. Two functions

### Validate (no side-effects)

```sql
select validate_status_change('lead', 'new', 'disbursed');
-- {"allowed": false,
--  "error_code": "INVALID_STATUS_TRANSITION",
--  "message": "lead cannot move from new to disbursed"}
```

Checks, in order: transition exists → reason supplied if required → permission →
role → condition. Returns a structured verdict rather than raising, so a caller
can present the reason.

### Change (validates, records, emits)

```sql
select change_status(
  p_domain      => 'lead',
  p_entity_type => 'lead',
  p_entity_id   => :id,
  p_from_status => 'contacted',
  p_to_status   => 'lost',
  p_reason      => 'Customer chose another lender',
  p_event_code  => 'lead.lost'
);
```

Writes `status_history` with **dwell time** and emits the event.

**Modules call this. They never write a status column directly.**

*Verified: E9 — legal move allowed, illegal refused, reason enforcement working
in both directions.*

---

## 4. A no-op is not an error

`from_status = to_status` returns `{"allowed": true, "no_op": true}` and writes
nothing. Forms re-save; a system that errors on an unchanged status is a system
people work around.

---

## 5. Status history is domain-agnostic

One table for every domain:

```sql
status_history (status_domain, entity_type, entity_id,
                from_status, to_status, reason,
                changed_by, changed_at, duration_seconds)
```

Because it is not per-module, this is one query rather than six:

```sql
-- Average time in each stage, by domain
select status_domain, from_status,
       round(avg(duration_seconds) / 3600.0, 1) as avg_hours
from status_history
where duration_seconds is not null
group by 1, 2
order by 3 desc;
```

That question — "where do files actually sit?" — is asked by every operations
review in the documentation (Phase 6 TAT, Phase 7 lender TAT, Phase 16 MIS). It
should not require a bespoke report per module.

---

## 6. Seeded domains

| Domain | Transitions | Source |
|---|---|---|
| `lead` | 19 | Phase 4 Lead Status Master |
| `document` | 12 | Phase 15 DMS |
| `kyc` | 9 | Phase 13 CMS |
| `task` | 8 | Phase 06 |
| `payout` | 11 | Phase 10 Finance |
| **Total** | **59** | |

Domains not yet seeded (`application`, `partner`, `commission`, `bank_login`,
`invoice`, `ticket`) are declared in the CHECK constraint and are populated by
their own module phases. Seeding them here would be implementing those modules.

---

## 7. Driving the UI

```sql
select * from available_status_changes('lead', 'contacted');
```

| to_status | action_label | requires_reason | is_terminal | permitted |
|---|---|---|---|---|
| follow_up | Follow Up | false | false | true |
| interested | Interested | false | false | true |
| lost | Lost | **true** | true | true |

The UI renders exactly these buttons, prompts for a reason where flagged, and
disables what the user may not do — all from the same rows the engine enforces.
The menu and the rule cannot drift, because there is only one of them.

---

## 8. Relationship to the workflow engine

They are different concerns and both are needed:

| | Status engine | Workflow engine |
|---|---|---|
| Governs | One field on one record | A record's journey across departments |
| Scope | `lead.status`, `document.status` | Sales → Credit → Ops → Banking |
| Ownership | Whoever owns the record | The workflow instance |
| Parallelism | No | Yes |
| SLA | No | Yes |

A lead's `status` moves through the status engine. An application's *journey*
moves through the workflow engine, and each stage may itself change statuses.

Using the workflow engine for a simple field would be heavy; using the status
engine for a multi-department journey would lose SLA, parallelism and routing.
