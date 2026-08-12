# 56 — Supabase Configuration

**Phase 09.5**
Project: `pdvsmxnznbubsbgdcdjy` · `https://pdvsmxnznbubsbgdcdjy.supabase.co`

---

## 1. What this phase actually did

Phase 03 was split into **03a** (build the Supabase layer alongside Convex) and
**03b** (cut over). 03a shipped. **03b never ran** — it was blocked on a project
existing. Six phases of database work were built and tested against local
PostgreSQL while the application still ran on Convex and Hercules OIDC.

Phase 09.5 executed 03b.

| Concern | Before | After |
|---|---|---|
| Auth | Hercules OIDC (`@usehercules/auth`) | Supabase Auth (password + magic link) |
| Auth→backend bridge | `ConvexProviderWithHerculesAuth` | JWT → RLS, no bridge |
| Identity resolution | `useQuery(api.users.getCurrentUser)` | `get_my_auth_context()` — one RPC |
| Database | Convex (11 tables) | PostgreSQL (184 tables) |
| Reactivity | Implicit (every `useQuery` live) | Explicit (`useRealtime(area)`) |
| Route guard | Single `user.role` string | All held roles, fails closed |

Deleted: `providers/auth.tsx`, `providers/convex.tsx`, `hooks/use-auth.ts`.

---

## 2. Environment

`.env` (gitignored — `.gitignore:30` is `.env*`, with `!.env.example` excepted):

```bash
VITE_SUPABASE_URL=https://pdvsmxnznbubsbgdcdjy.supabase.co
VITE_SUPABASE_ANON_KEY=<anon>
SUPABASE_SERVICE_ROLE_KEY=<service_role>   # NOT VITE_ prefixed
SUPABASE_PROJECT_ID=pdvsmxnznbubsbgdcdjy
```

**The `VITE_` prefix is the security boundary.** Vite inlines any `VITE_*`
variable into the client bundle at build time. The service-role key bypasses
Row Level Security completely, so prefixing it would publish a key that can
read every customer's PAN, Aadhaar and bank statements to anyone who opens
DevTools. It is deliberately unprefixed and is never imported by `src/`.

`src/lib/env.ts` now sets `SUPABASE_REQUIRED = true`. Missing configuration is
a hard failure at startup rather than a warning — Convex is gone, so an app
that boots without Supabase has no backend at all and would only fail later,
further from the cause.

> ⚠ **Rotate the service-role key.** It was shared in plaintext during setup.
> Dashboard → Project Settings → API → *Reset service role key*. Nothing in
> `src/` reads it, so rotating breaks nothing on the client.

---

## 3. Client

`src/supabase/client.ts` — one lazily-created singleton.

```ts
auth: {
  persistSession: true,
  autoRefreshToken: true,
  detectSessionInUrl: true,   // completes magic-link / OAuth redirects
  flowType: "pkce",           // no token in the URL fragment
  storageKey: "borofirst.auth",
}
```

PKCE rather than the implicit flow: the implicit flow puts the access token in
the URL fragment, where it lands in browser history and any `Referer` header.

---

## 4. Database

### 4.1 Deployment state, verified 2026-08-06

Read from the live PostgREST schema: **180 relations, 101 RPC functions.**

| Migrations | Phase | State |
|---|---|---|
| `0001`–`0021` | 04 — schema, RLS | ✅ applied |
| `0022`–`0024` | 05 — IAM | ✅ applied |
| `0025`–`0032` | 06 — engine | ✅ applied |
| `0033`–`0037` | 08 — loan processing | ✅ applied |
| **`0038`–`0042`** | **09 — property verification** | ❌ **NOT applied** |

Missing on the server: the `deficiencies` table, and `legal_queue`,
`technical_queue`, `verification_queue`, `deficiency_queue`, `verify_document`,
`verify_documents_bulk`, `decide_legal`, `decide_technical`,
`raise_deficiency`, `register_property`, `search_properties`,
`blacklist_property`, `property_detail`.

`src/data/queues.ts` already calls these. Until 0038–0042 are applied, the
Legal, Technical, Verification and Deficiency screens will return
`PGRST202 (function not found)`.

### 4.2 Applying the remainder

**`0000_local_validation_shim.sql` must never be applied.** It stubs
`auth.users`, `auth.uid()` and `storage.*` for local testing. Supabase provides
real ones; the shim would overwrite them.

```bash
psql "postgresql://postgres:[PASSWORD]@db.pdvsmxnznbubsbgdcdjy.supabase.co:5432/postgres" \
  -v ON_ERROR_STOP=1 \
  -f database/migrations/0038_property_and_document_masters.sql \
  -f database/migrations/0039_legal_department.sql \
  -f database/migrations/0040_technical_department.sql \
  -f database/migrations/0041_document_verification.sql \
  -f database/migrations/0042_property_management_and_config.sql
```

The password is not the service-role key — Dashboard → Project Settings →
Database → Connection string.

**Why not the MCP connector or the service-role key?** The connector is scoped
to a different organisation (`kokvbqjrvecofbdnoflu`) and returns *permission
denied* for this project. The service-role key authenticates to PostgREST,
which executes queries against existing relations — it cannot run DDL.

### 4.3 Types

`src/supabase/types.ts` is hand-written and covers three IAM relations. It now
carries an index-signature fallback so the other 181 are usable but untyped —
without it, `supabase.from("applications")` was a compile error, i.e. the
client was "type-safe" in the sense of rejecting every real table.

Replace it wholesale once 0038–0042 land:

```bash
supabase gen types typescript --project-id pdvsmxnznbubsbgdcdjy > src/supabase/types.ts
```

That deletes the fallback and makes all 184 tables genuinely typed.

---

## 5. Storage

Eight private buckets exist (`supabase/migrations/0001_storage_buckets.sql`),
verified live:

| Bucket | Holds |
|---|---|
| `customer-documents` | KYC, income, banking |
| `partner-documents` | Empanelment, agreements |
| `employee-documents` | HR records |
| `kyc` | Identity documents (restricted) |
| `property` | Title deeds, EC, approved plans, inspection photos |
| `loan` | Sanction letters, agreements |
| `profile-images` | Avatars |
| `reports` | Generated exports |

All private, 25 MB cap, `application/pdf image/jpeg image/png image/webp`.

### Upload order

`src/data/documents.ts` uploads the **object first**, then writes the metadata
row — the reverse of what feels natural. A row pointing at a missing object is
a broken document in every list and every checklist; an orphaned object is
invisible and cleanable. If the row insert fails, the object is removed.

### Signed URLs

Buckets are private, so there is no public URL. Links are minted per view with
a 60-second expiry. Loan documents contain PAN, Aadhaar and bank statements —
a URL that stays valid is a URL that gets forwarded.

> **Note:** the initial implementation uploaded everything to a bucket named
> `documents`, which does not exist. Corrected to route by owning entity —
> property → `property`, application → `loan`, customer → `customer-documents`.

---

## 6. Edge Functions

Four exist in `supabase/functions/`, **none deployed yet**:

| Function | Purpose |
|---|---|
| `admin-create-user` | Mints an Auth identity — needs service-role, so it cannot be client-side |
| `event-worker` | Drains the transactional outbox (`domain_events` → deliveries) |
| `revoke-other-sessions` | Session management (Phase 05) |
| `health` | Liveness probe |

```bash
supabase functions deploy --project-ref pdvsmxnznbubsbgdcdjy
```

`event-worker` is the one that matters operationally: Phase 06 replaced
Make.com with a transactional outbox, and without the worker running on a
schedule, events are recorded but never delivered — notifications silently stop.

---

## 7. Realtime

Requires per-table publication, which **has not been enabled yet**:

```sql
alter publication supabase_realtime add table public.applications;
-- …and the other 25 tables in src/realtime/registry.ts
```

Full list and rationale in [55-realtime-architecture.md](55-realtime-architecture.md).

Until then the app is correct but not live: `useRealtimeStatus()` reports
`disabled`, `<LiveDot>` shows grey, and the connection banner stays hidden
(it distinguishes "not configured" from "dropped").

---

## 8. Verification performed

```
REST /rest/v1/            service_role → 200, full OpenAPI spec
                          anon         → 401 (correct: endpoint is service-only)
RPC  get_my_auth_context  anon         → {"authenticated": false}   ← fails closed
RPC  credit_queue         anon         → []                         ← RLS scoped
Storage /bucket           service_role → 8 buckets, all private
tsc -b                                 → pass
vite build                             → pass
```

`get_my_auth_context()` returning `{"authenticated": false}` rather than an
error, and `credit_queue()` returning `[]` rather than every row, are the two
results that matter: they show RLS is applied and the permission layer fails
closed for an unauthenticated caller.

---

## 9. Outstanding

1. **Apply `0038`–`0042`** — needs the database password.
2. **Enable realtime publication** — same migration window.
3. **Deploy the four Edge Functions.**
4. **Schedule `event-worker`** (pg_cron or an external scheduler).
5. **Regenerate types**, then delete the fallback in `src/supabase/types.ts`.
6. **Rotate the service-role key.**
7. **Configure Auth** in the dashboard: redirect URLs, email templates, and
   password policy to match `password_policies` (Phase 05).
