# 31 — Audit Engine

Phase 06 · Step 5
**Five complementary trails. Append-only. Immutable by construction.**

---

## 1. Five trails, five questions

Audit is not one table. Each answers a different question, and collapsing them
would make all five worse.

| Trail | Question | Table | Since |
|---|---|---|---|
| Field-level | *What changed, from what to what?* | `audit.record_changes` | Phase 04 |
| Activity | *Who did what, in business terms?* | `audit.activity_logs` | Phase 04 |
| Domain events | *What happened, and what did it cause?* | `domain_events` | Phase 06 |
| Status history | *How long did it sit there?* | `status_history` | Phase 06 |
| Timeline | *What does a human need to see?* | `timeline_entries` | Phase 06 |

Plus, from Phase 05: `audit.login_history`, `audit.authorization_denials`,
`audit.api_logs`, `audit.webhook_logs`, `audit.document_access_logs`.

---

## 2. Why not one table

A single "audit log" fails every consumer:

- A **compliance officer** needs before/after values on 31 sensitive tables.
- An **operations manager** needs dwell time per stage, not a JSON diff.
- A **customer** needs a readable history with no internal notes.
- The **engine** needs a machine-readable event to trigger side-effects from.

`record_changes` stores raw JSONB diffs — perfect for the auditor, unreadable in
a UI. `timeline_entries` stores rendered prose — perfect for the UI, useless for
proving a field changed. Both are needed.

---

## 3. What Phase 19 required, and where it lives

| Requirement | Where |
|---|---|
| User | `actor_user_id` + denormalised `actor_name` |
| Date & time | `occurred_at` (timestamptz) |
| Old value | `record_changes.old_values` |
| New value | `record_changes.new_values` |
| Department | `activity_logs.department_id`, `domain_events.department_id` |
| IP | `activity_logs.ip_address`, `login_history`, `authorization_denials` |
| Device | `login_history.device_id`, `activity_logs.device_id` |
| Reason | `status_history.reason`, `workflow_history.notes`, `approval_decisions.comments` |
| Affected record | `entity_type` + `entity_id` throughout |

All present. The one gap: `ip_address` and `device_id` are only populated when
the caller supplies them — Postgres cannot see the client IP through a
connection pooler. The Edge Function layer passes them; a direct RPC from the
browser does not.

---

## 4. Immutability

The `audit` schema has RLS enabled and forced, with **SELECT policies only**.
No INSERT, UPDATE or DELETE policy exists for any client role.

Consequences:

- No client can alter or erase an audit row — the operations are simply not
  permitted, not merely discouraged.
- Writes arrive through `SECURITY DEFINER` functions and triggers, or
  `service_role`.

The `audit_record_change()` trigger is `SECURITY DEFINER` **specifically** so a
user who may UPDATE a business row cannot suppress the resulting audit record —
they hold no INSERT right on `audit.record_changes`.

---

## 5. Field-level audit

Attached to 31 tables where "who changed what" is a compliance question:
`users`, `user_roles`, `role_permissions`, `customers`, `customer_kyc`,
`partners`, `partner_bank_accounts`, `applications`, `credit_assessments`,
`legal_reviews`, `technical_reviews`, `sanctions`, `disbursements`,
`commission_rules`, `commission_earnings`, `payouts`, `salary_structures`,
`approval_matrix`, `settings`, `documents`, `watchlists`, and others.

Only **changed** columns are recorded. `updated_at` alone is not a change — a
diff containing nothing but a timestamp is noise that hides real ones.

Composite-key tables (`role_permissions`) have no `id` column; the trigger
falls back to `record_key jsonb`. *(Found by the Phase 05 test suite, not by
reading the code.)*

---

## 6. Correlation and causation

`domain_events` carries:

- `correlation_id` — every event in one business flow shares it
- `causation_event_id` — which event directly caused this one

So the full cascade of a disbursement is one query:

```sql
select event_code, entity_type, occurred_at, actor_role
from domain_events
where correlation_id = :cid
order by occurred_at;
```

```
application.sanctioned
  → workflow.advanced
  → task.created            (documentation)
  → approval.requested      (disbursement authority)
  → approval.granted
  → application.disbursed
  → commission.generated
```

That chain is what makes "why did this partner get paid?" answerable in one
step, months later.

---

## 7. Retention

| Table | Growth driver | Note |
|---|---|---|
| `audit.record_changes` | Every write to 31 tables | Highest volume; `bigserial` key |
| `domain_events` | Every business action | `event_types.retention_days` per type |
| `audit.api_logs` | Every integration call | Highest volume once integrations live |
| `timeline_entries` | ~15–30 per application | Read-heavy, insert-only |

All are candidates for monthly range partitioning. None is partitioned yet —
premature partitioning costs query planning time for no benefit at current
volume.

> **Retention periods are not set.** Phase 15 and Phase 19 both require a
> retention policy; neither states a duration. RBI, DPDP and PMLA impose
> different minimums. Tracked as **MB-08**. Until answered, nothing is purged.

---

## 8. Reading the trails

```sql
-- Field-level history of one record
select occurred_at, operation, changed_fields, actor_user_id
from audit.record_changes
where table_name = 'applications' and record_id = :id
order by occurred_at desc;

-- Human timeline, customer-safe
select * from get_timeline('application', :id, p_include_internal => false);

-- Where do files actually sit?
select status_domain, from_status,
       round(avg(duration_seconds)/3600.0, 1) as avg_hours
from status_history
group by 1,2 order by 3 desc;

-- Today's activity, scoped to what the caller may see
select * from my_activity_feed(50);

-- Privilege changes (severity high, written automatically)
select * from audit.activity_logs
where action in ('role_granted','role_revoked','permission_granted')
order by occurred_at desc;
```

---

## 9. Access

| Trail | Who may read |
|---|---|
| `audit.*` | `audit_logs.audit_view` or super admin |
| `audit.login_history` | …plus **any user, for their own** rows |
| `domain_events` | Scoped by org unit / department / actorship |
| `status_history` | Any employee |
| `timeline_entries` | Scoped; external principals see non-internal only |

`domain_events` is scoped rather than open because an event names an entity. An
unrestricted event log would leak the *existence* of records that RLS hides —
a side channel around the whole access model.
