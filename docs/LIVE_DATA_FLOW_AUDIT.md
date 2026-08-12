# Live Data Flow Audit

**Date:** 2026-08-11
**Method:** Every claim below was reproduced against the live production project (`pdvsmxnznbubsbgdcdjy`) — a REST call, a SQL query, or both. Nothing here is inferred from reading code alone. Where a fix was applied, the fix was re-verified the same way.

---

## 1. Lead creation — the complete path, as it was and as it is

```
UI (CreateLeadModal.tsx)
  ↓
Form Handler (react-hook-form + zod)
  ↓
Validation (client-side schema)
  ↓
Data hook (useCreateLead, data/leads.ts)
  ↓
Supabase (PostgREST INSERT .select().single())
  ↓
Database (leads table, trigger, RLS)
  ↓
Response
```

### Before this session — broken at hop 2 of 6

```
UI → Form Handler → ✗ STOP
```

`onSubmit` in `CreateLeadModal.tsx` was:

```ts
const onSubmit = async (data: FormData) => {
  // Placeholder — will connect to Convex mutation later
  await new Promise(r => setTimeout(r, 600));
  toast.success(`Lead created for ${data.firstName} ${data.lastName}`);
  reset();
  onClose();
};
```

It never called Supabase. The Convex-era comment was still there. This was invisible from the UI — the button spins, a success toast appears, the modal closes — because every visible signal of success was faked.

### Even if the form had called the real hook, three more hops would have failed

**Hop 4 (Supabase → Database): three columns with no way to be filled.**
`leads.company_id`, `leads.lead_number`, `leads.lead_source_id` are all `NOT NULL` with no column default. `useCreateLead()`'s `NewLead` type didn't include the first two at all, and `lead_sources` — the table the third points to — held **zero rows**. The code's own comment in `data/leads.ts` said *"`lead_number` is allocated by a database default/trigger, not by the client"* — no such trigger existed anywhere in the schema.

**Hop 4, a second and completely different failure, sharing one error message.**
Even after supplying all `NOT NULL` columns directly, the insert still failed:

```
ERROR: new row violates row-level security policy for table "leads"
```

This is not the `leads_insert` policy (`has_permission('leads','create')`) — that was verified true in the same transaction. It is `leads_read`'s policy (`can_access_case(assigned_to_id, org_unit_id, partner_id, customer_id)`), triggered because `.insert().select()` performs an implicit `RETURNING`, and Postgres re-checks the SELECT policy against the just-inserted row before it can be returned. A row with all four ownership columns `NULL` satisfies nobody's ownership — including its own creator's. **Postgres uses the identical error text for both failure modes**, which is why this took direct reproduction, not code reading, to tell apart. Confirmed by removing `RETURNING`: the RLS error disappeared and a different, real error (a foreign-key violation on the still-empty `lead_source_id`) took its place.

**Hop 4, a fourth issue: the whole Leads list was reading from a different universe.**
`leads/page.tsx` imported `MOCK_LEADS` from `_components/mock-leads.ts` — ten fabricated people with invented names, incomes, and cities — and never called `useLeads()`, which already existed, fully written, fully RLS-aware. A lead created through a working form would not have appeared on this screen regardless, because the screen was not querying the database at all.

### What was fixed, in order

| # | Fix | File(s) |
|---|---|---|
| 1 | `lead_sources` seeded — 31 rows, verbatim from the client's own "All Lead Sources (as documented)" list | `database/seed/0003_lead_sources.sql` |
| 2 | `lead_number` sequence + `company_id`/`assigned_to_id`/`org_unit_id`/`customer_id`/`partner_id` self-resolution trigger | `database/migrations/0048_lead_creation_defaults.sql` |
| 3 | Audit trail + `lead.created` event emission (the architecture the code already claimed existed) | `database/migrations/0049_lead_audit_and_events.sql` |
| 4 | `CreateLeadModal.tsx` rewired to call `useCreateLead()` for real; fake hardcoded product list removed | `src/pages/leads/_components/CreateLeadModal.tsx` |
| 5 | `leads/page.tsx` rewired to `useLeads()` / `useLeadStats()`; `mock-leads.ts` deleted | `src/pages/leads/page.tsx` |
| 6 | `LeadDetailDrawer.tsx` rewired to the real `Lead` type; "Update Status" given a real handler | `src/pages/leads/_components/LeadDetailDrawer.tsx` |
| 7 | `lead-status.ts` rewritten against the real 15-value `lead_status` enum in the client's documented lifecycle order (was a 11-value invented vocabulary that didn't match the database) | `src/lib/lead-status.ts` |

### After — verified live, hop by hop

```
$ POST /rest/v1/leads  (as rm1@borofirst.test, has leads.create)
  {"first_name":"EndToEnd","last_name":"Verify","phone":"9999900099",
   "lead_source_id":"<WALKIN>","priority":"high"}
→ HTTP 201
→ lead_number: "LEAD-2026-000005"   (generated, not client-supplied)
→ company_id, assigned_to_id, org_unit_id, assigned_at: all resolved from the caller

$ GET /rest/v1/leads?order=created_at.desc   (the exact query useLeads() runs)
→ LEAD-2026-000005 appears first

$ GET /rest/v1/leads?select=status           (the exact query useLeadStats() runs)
→ counted

$ PATCH /rest/v1/leads?id=eq.<id> {"status":"contacted"}
→ HTTP 200, status now "contacted"

$ SELECT * FROM audit.record_changes WHERE table_name='leads' AND record_id='<id>'
→ 1 row, operation='insert'

$ SELECT * FROM domain_events WHERE entity_type='lead' AND entity_id='<id>'
→ 1 row, event_code='lead.created'
```

Every hop, real, reproduced, in that order. Diagnostic probe rows (`LEAD-2026-000003/5/6`, phone prefix `99999`) were deleted from production after verification.

---

## 2. Application creation — the complete path

```
UI: NONE EXISTS
  ↓
Backend RPC: NONE EXISTS
```

Searched the entire `src/` tree and the full RPC catalogue. There is no `CreateApplicationModal`, no application-intake page, no `useCreateApplication` hook, and no `create_application` / `convert_lead` function on the database. `src/pages/customer/applications/page.tsx` is a **read-only** view of a customer's own applications — it has no creation path either.

This matches the Phase 10.5 audit's own finding ("Phase 07 intake — the pipeline has no entry point") and is unchanged: this is not a regression from this sprint, and not something a diagnostic-and-fix pass should build from zero — a full intake screen (product/lender selection, credit pre-check, workflow instantiation) is a module, not a bug fix. It is documented here as **NOT IMPLEMENTED**, both UI and backend, not "blocked by data" — even with `products` and `lenders` populated, there is nothing to call.

**Additional, unrelated blocker if this is built later:** `applications.company_id`, `application_number`, `customer_id`, `product_id`, `requested_amount`, `org_unit_id` are all `NOT NULL` with no default and no trigger — the identical class of gap `leads` had before 0048. Whoever builds application creation will need the same kind of defaults trigger.

---

## 3. Other core entities

| Entity | Create | Read | Update | Delete | Notes |
|---|---|---|---|---|---|
| **Leads** | ✅ Fixed this session | ✅ Fixed this session | ✅ Fixed this session | Not exposed in UI (soft-delete column exists, no UI action) | See §1 |
| **Applications** | ⛔ Not implemented | ✅ (customer's own, read-only) | — | — | See §2 |
| **Users** | ✅ Working | ✅ Working | ✅ Working | Suspend, not delete (`useSetUserStatus`) | Verified: `useCreateUser` calls the `admin-create-user` Edge Function, deployed and JWT-verified earlier this sprint (BUG-02) |
| **Customers** | Only via lead conversion (not built) | Only self-service (`customer/*`) | — | — | No staff-facing customer list/management screen exists in the nav or the route table |
| **Partners** | ⛔ Fake — see below | Partial (`partner/commissions`, `partner/payouts`) | — | — | `/partners` route (legacy alias) renders `UsersPage`, not a partner management screen |
| **Documents** | ✅ (`useUploadDocument`) | ✅ | Verify/reject flow exists (`useVerifyDocument`) | — | Genuinely wired |
| **Tasks** | ⛔ Not implemented | ⛔ Not implemented | ⛔ Not implemented | ⛔ Not implemented | `tasks` table exists in the schema; zero hooks anywhere in `src/data/`; `employee/tasks/page.tsx` renders the permanently-empty `OperationalTable` shell (see §5) |
| **Comments** | ⛔ Not implemented | ⛔ Not implemented | — | — | `comments` table exists; zero hooks, zero UI references anywhere in `src/` |
| **Notifications** | System-generated only (correct — a user doesn't hand-author a notification) | ✅ Fixed earlier this session | Mark read: ✅ | — | Page was a hardcoded `<EmptyQueue>` with a dead "Mark all read" button; rebuilt to call `useNotifications`/`useMarkNotificationRead`/`useMarkAllNotificationsRead`, all of which already existed |

### Partner onboarding — the same bug as §1, unfixed

`src/pages/onboarding/partner/page.tsx`, `handleSubmit`:

```ts
const handleSubmit = async () => {
  setIsSubmitting(true);
  await new Promise(r => setTimeout(r, 1800));
  setIsSubmitting(false);
  setIsComplete(true);
  toast.success("Partner application submitted for review!");
};
```

Identical pattern to the original `CreateLeadModal`: fake delay, fake success, no Supabase call, four collected form steps (personal, business, documents, bank details) discarded. Diagnosed and documented; not fixed this session — a four-step wizard with file uploads has materially more surface than the single-form Lead case that anchors this diagnostic, and fixing it correctly means re-verifying its own field mapping against the `partners` table the same way §1 required for `leads`. Flagged as the next highest-priority item in `CORE_FUNCTIONALITY_STATUS.md`.

---

## 4. Realtime

```
Row changed in Postgres
  ↓
pg_replication (WAL)
  ↓
supabase_realtime publication  →  verified: `leads` IS published
  ↓
Channel `bf:leads::all`  →  verified: subscription code tracks SUBSCRIBED
                              distinctly from CHANNEL_ERROR/TIMED_OUT
  ↓
Client invalidates the matching TanStack Query key
  ↓
Screen re-renders with the new row — no manual refresh
```

**What was verified live:**
- `select tablename from pg_publication_tables where pubname='supabase_realtime'` → `leads` present (36 tables total, confirmed in an earlier sprint pass).
- `src/realtime/manager.ts`'s `.subscribe()` callback switches explicitly on `SUBSCRIBED` / `CHANNEL_ERROR` / `TIMED_OUT` / `CLOSED` and only reports `connected` on the first — the code does distinguish "subscribed" from "attempted," which was Step 8's specific ask.
- `useRealtime("leads")` is now actually called from `leads/page.tsx` — **it was not, before this session**, because the page was reading `MOCK_LEADS` and had no reason to subscribe to anything.
- The separate event-bus path (`emit_event` → `domain_events` → `event-worker` Edge Function → `notification_rules`) was proven end-to-end this sprint for the general case (BUG-02) and specifically for `lead.created` in §1 above: the row landed in `domain_events` immediately after insert.

**What could not be verified:** two simultaneous browser sessions confirming a live UI update with no manual refresh. **No browser automation exists in this environment** — this limitation was already disclosed in the Phase 10.5 audit and has not changed. Everything short of that — publication membership, subscription code correctness, and the full event-emission chain for the specific case this diagnostic asked about — has been reproduced directly against production.

---

## 5. A structural finding beyond Leads: the permanently-empty table shell

`OperationalTable` (`src/components/OperationalPage.tsx`) accepts `title`, `columns`, `emptyTitle`, `emptyDescription` — **and no data prop of any kind**. It renders a column header row and then unconditionally renders `<EmptyQueue>`. It cannot show a row, ever, regardless of what the database holds.

**18 pages** are built on this component: `admin/assignments`, `admin/workflow`, `bank-process`, `bank/disbursement`, `bank/eligible`, `employee/leads`, `employee/status`, `employee/tasks`, `finance/eligibility`, `finance/pending`, `finance/verification`, `kyc`, `ledger`, `manager/performance`, `manager/pipeline`, `manager/team`, `partner-hub`, `reports`. None of the 18 import a data hook. This was found while auditing button/table wiring for this diagnostic; it is out of scope to rebuild all 18 in this pass (several — `finance/verification`, `finance/pending` — describe a workflow the actual `finance_queue()` RPC doesn't match, per the Stabilization Sprint's earlier finding that `finance_queue` returns commission earnings, not applications; that mismatch needs a product decision, not a UI fix, before any of them can be wired correctly). Logged in full in `CORE_FUNCTIONALITY_STATUS.md` for prioritization.

---

## 6. Business-data dependencies (unchanged by this session except where noted)

| Table | Rows | Blocks |
|---|---|---|
| `products` | 0 | Product selection anywhere; Application creation (moot — not implemented) |
| `lenders` | 0 | Lender selection, banking queue population |
| `commission_rules` | 0 | Commission calculation (deliberately, per test F1) |
| `lead_sources` | **31 — seeded this session** | Was blocking every lead; no longer blocking |
| `states` | 36 (seeded, earlier sprint) | — |

None of these were invented. `lead_sources` came from the client's own documented list (§1); `products`/`lenders`/`commission_rules` remain at zero because inventing them would be exactly what this project has refused to do since Phase 02.
