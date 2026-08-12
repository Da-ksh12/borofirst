# 66 — Supabase Deployment Record

**Date:** 2026-08-07
**Project:** `pdvsmxnznbubsbgdcdjy` · PostgreSQL 17.6 · `ap-south-1`
**Status:** Migrations 0001–0046 deployed. Realtime enabled. Edge Functions still pending.

---

## 1. The project was in an inconsistent state

Before this deployment, `0001`–`0037` had been applied — but **without
`ON_ERROR_STOP`**, so failures were swallowed and the migration run reported
success. The result:

| Expected | Found |
|---|---|
| 12 departments | **0** |
| 54 roles | **0** |
| 822 role→permission mappings | **0** |
| 32 employees | **0** |
| 35 users | 35 ✓ |

**35 users existed with no roles, no departments and no employee records.**
Every permission check would have failed; the application was unusable.

Two Phase 08 config sections were also missing (7 event types, 9 notification
rules), because `0037` had failed the same way.

---

## 2. Root cause: the deployment predates three fixes

The project had been seeded from an **older snapshot** of the migrations, before
three defects were corrected locally.

### 2.1 Audit trigger vs composite primary keys

`audit_record_change()` assumed `new.id`. `role_permissions` has a **composite**
PK and no `id`, so every role-permission insert raised:

```
ERROR: record "new" has no field "id"
```

That single error killed the role seeding in `0022` and cascaded into `0024`.

Fixed locally in Phase 04 by adding `audit.record_changes.record_key jsonb` and
deriving the identifier defensively. The deployed copy had neither the column
nor the fixed function.

**Applied:**
```sql
alter table audit.record_changes add column if not exists record_key jsonb;
alter table audit.record_changes alter column record_id drop not null;
create or replace function audit_record_change() …  -- current version
```

`record_id` had to become nullable: a composite-PK table has no single UUID, so
`record_key` carries the whole key instead.

### 2.2 Notification rules missing two columns

`notification_rules` lacked `notify_pending_approvers` and `notify_requester`,
added by the Phase 06 E20 fix. Every Phase 09 and Phase 10 notification rule
failed to insert, and `0037`'s rules had failed earlier for the same reason.

**Applied:** both columns, plus the current
`resolve_notification_recipients()` — which also carries the Phase 08
entity-aware customer/partner resolution and the Phase 09.5 department and
parent-entity fallbacks. Without the function, the rules would insert but reach
nobody.

### 2.3 `uq_approval_matrix` was too narrow — found during this deployment

The index was `(company_id, activity, level, effective_from)`.

`request_approval()` selects **every** row matching the amount band and builds a
ladder ordered by `level`. The documented payout matrix is three bands each
needing one approver at level 1 — so the index allowed only the **first** band
to exist and silently dropped the other two.

**Effect:** every payout above ₹25,000 would have had no configured authority
and raised `NO_APPROVAL_AUTHORITY`.

This had never surfaced because Phase 10 is the first phase to seed the matrix
at all — Phase 08 could not, since MB-02 remains unresolved.

**Fixed in `0015`** (the owning migration) and applied as a delta:
```sql
create unique index uq_approval_matrix
  on approval_matrix (company_id, activity, level, min_amount, effective_from);
```

`F8` now probes **all three** documented bands, not just the one it uses.

---

## 3. Applied in this session

| Step | Result |
|---|---|
| Audit trigger delta | ✅ |
| `notification_rules` delta + resolver | ✅ |
| `uq_approval_matrix` widened | ✅ |
| Re-ran `0022`, `0024` (IAM seeds) | ✅ |
| Re-ran `0037` (Phase 08 config) | ✅ |
| Applied `0038`–`0042` (Phase 09) | ✅ |
| Applied `0043`–`0046` (Phase 10) | ✅ |
| Realtime publication | ✅ 36 tables |

`0000_local_validation_shim.sql` was **not** applied, and never should be — it
stubs `auth.users` and `storage.*`, which Supabase provides for real.

---

## 4. Deployed state — matches local exactly

```
tables=184  policies=359  permissions=147  roles=56  mappings=858
event_types=112  notification_rules=44  status_transitions=124  reason_codes=48
ledger_accounts=15  property_types=20  document_types=73
commission_rules=0        ← correct: MB-01
```

### Live verification over PostgREST (anon key)

```
verification_queue   200      finance_dashboard     200
deficiency_queue     200      accounts_dashboard    200
legal_queue          200      legal_dashboard       200
technical_queue      200      technical_dashboard   200
finance_queue        200
accounts_queue       200

get_my_auth_context  → {"authenticated": false}   ← fails closed
trial_balance_check  → 0.0                        ← ledger balances
```

### Payout approval matrix, live

```
0.00       .. 25000.00    →  finance_manager
25000.01   .. 100000.00   →  cfo
100000.01  .. inf         →  md        (see MB-28)
```

---

## 5. Still outstanding

1. **Edge Functions not deployed** — `admin-create-user`, `event-worker`,
   `revoke-other-sessions`, `health`.
   ```bash
   supabase functions deploy --project-ref pdvsmxnznbubsbgdcdjy
   ```
   `event-worker` matters most: without it on a schedule, events are recorded in
   `domain_events` but never delivered, so notifications silently stop.

2. **Commission rates (MB-01)** — `commission_rules` is empty by design.
   `calculate_commissions()` raises `NO_COMMISSION_RULE` until real rates exist.

3. **Tax rates (MB-05)** — `settings.commission_tax_rates` holds zeros with an
   explicit placeholder note.

4. **Realtime registry** — financial tables are published on the server but not
   yet mapped in `src/realtime/registry.ts`.

5. **Regenerate types**
   ```bash
   supabase gen types typescript --project-id pdvsmxnznbubsbgdcdjy > src/supabase/types.ts
   ```
   This removes the `any` fallback in that file and types all 184 tables.

6. **Rotate the service-role key** — it was shared in plaintext during setup.

7. **Rotate the database password** — likewise.

---

## 6. Lesson for future deployments

Always run migrations with `-v ON_ERROR_STOP=1`. The three defects above were
all present and all silent; the project reported a clean deployment while
sitting in a state where no user could authorise anything.
