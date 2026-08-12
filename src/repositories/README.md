# `src/repositories/` — superseded

The Phase 03b port landed in **`src/data/`**, not here.

| Module | Covers |
|---|---|
| `data/client.ts` | `rpc()`, `selectFrom()`, currency/number formatting |
| `data/queues.ts` | Every Phase 08/09 queue and dashboard RPC |
| `data/leads.ts` | Leads, lead stats, customer onboarding |
| `data/users.ts` | Users, roles, managers, provisioning |
| `data/documents.ts` | Upload, signed URLs, verification |
| `data/commissions.ts` | Commission earnings (read + status) |
| `data/payouts.ts` | Payouts (read + status) |
| `data/notifications.ts` | Bell count, list, mark-read |

Why `data/` rather than `repositories/`: these are not repositories in the
pattern sense. They do not wrap tables and return domain entities — most call a
PostgreSQL function that already encapsulates the business rule, and return its
result. Naming them repositories would imply a mapping layer that deliberately
does not exist, because the logic lives in the database.

This directory is kept as a marker only. Delete it once the structure settles.
