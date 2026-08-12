# 75 — Security Audit

**Date:** 2026-08-07 · **Method:** live probes against production + static analysis

**Overall posture: strong.** The database security model is genuinely
well-constructed. The findings are configuration and least-privilege issues, not
architectural weaknesses.

---

## 1. Verified secure — with evidence

### Row Level Security

```
RLS enabled : 177 / 177 tables
RLS FORCED  : 177 / 177 tables
Policies    : 359 across 176 tables
```

`FORCE ROW LEVEL SECURITY` matters: without it the table owner bypasses RLS
entirely. Every table has it.

### Anonymous access — probed live

| Probe | Result |
|---|---|
| `POST /rest/v1/deficiencies` (insert) | `42501 new row violates row-level security policy` |
| `GET /customers?select=first_name,pan` | `42501 permission denied` |
| `GET /commission_earnings` | `42501 permission denied` |
| `GET /journal_lines` | `42501 permission denied` |
| `POST /rpc/get_my_auth_context` | `{"authenticated": false}` |
| `POST /rpc/credit_queue` | `[]` (RLS-scoped to nothing) |

No PII, no financial data and no ledger content is reachable anonymously.

### SQL injection

**All `SECURITY DEFINER` functions have a pinned `search_path`** — zero
exceptions across 416 functions. This is the primary defence against
search-path hijacking in a definer function, and it is complete.

All parameterised — no dynamic SQL string concatenation found. PostgREST
parameterises by construction.

One deliberate hardening in `src/data/leads.ts` and `users.ts`: user search
terms are stripped of `,` `(` `)` before entering a PostgREST `or` filter, since
those characters terminate the filter grammar and would otherwise widen the
result set.

### Secret exposure

| Check | Result |
|---|---|
| `service_role` key in `dist/` | **absent** |
| DB password in `dist/` | **absent** |
| `.env` gitignored | yes — `.env*` with `!.env.example` |
| Service key `VITE_`-prefixed | **no** — correctly server-only |
| anon key in bundle | present — **expected and safe**, it is RLS-constrained |

The `VITE_` prefix is the security boundary: Vite inlines any `VITE_*` variable
into the client bundle. The service-role key is deliberately unprefixed and is
imported by nothing in `src/`.

### CSV injection (export)

`data-table.tsx` prefixes any cell beginning `=`, `+`, `-`, `@` with a tab, so
exported customer data cannot execute as a formula when opened in Excel. This is
a commonly missed vector and it is handled.

### XSS

No `dangerouslySetInnerHTML` in the codebase. React escapes by default.

### CSRF

Supabase uses bearer tokens in the `Authorization` header, not cookies, so
classic CSRF does not apply. PKCE flow is enabled (`flowType: "pkce"`), which
avoids putting tokens in the URL fragment where they reach browser history and
`Referer` headers.

---

## 2. Findings

### 🟠 HIGH — SEC-01 · Public signup enabled

`disable_signup: false`, `mailer_autoconfirm: false`.

**Probed:** two signup attempts, both rejected with `email_address_invalid`, so
the project's email validation currently blocks it. **No account was created.**

Borofirst is an internal LOS where identities are provisioned by an
administrator. Signup should be explicitly disabled, not incidentally blocked by
an email filter that could change.

**Fix:** Dashboard → Authentication → Providers → disable email signup.

---

### 🟠 HIGH — SEC-02 · `profile-images` bucket is public

```
customer-documents  private     property   private
partner-documents   private     loan       private
employee-documents  private     reports    private
kyc                 private
profile-images      PUBLIC  ←
```

Every avatar is world-readable by URL with no authentication. For staff and
customers of a lending business that is a privacy exposure — an enumerable URL
space of employee and customer photographs.

The other seven buckets are correctly private with signed URLs (60 s expiry).

**Fix:** set `public = false` and mint signed URLs, as the other buckets do.

---

### 🟠 HIGH — SEC-03 · Credentials shared in plaintext

Both the **service-role key** and the **database password** were pasted into a
chat transcript during setup. The service-role key bypasses RLS entirely — it
can read every customer's PAN, Aadhaar and bank statements.

**Fix:** rotate both.
- Dashboard → Settings → API → *Reset service role key*
- Dashboard → Settings → Database → *Reset database password*

Nothing in `src/` reads either, so rotation breaks no client code.

---

### 🟡 MEDIUM — SEC-04 · `password_history` has RLS on with zero policies

RLS enabled + no policy = **denies everyone**, including the table owner. Either
the password-history control silently fails, or the table is unused. Both are
worth resolving: a password-reuse check that always passes is worse than none.

---

### 🟢 LOW — SEC-05 · Redundant `anon` write grants

`anon` holds INSERT/UPDATE/DELETE on `deficiencies` and on the
`v_lender_catalogue` view — almost certainly from Supabase's default privileges
for newly created tables.

**Probed: RLS blocks them.** Defence in depth holds. Still worth revoking for
least privilege:

```sql
revoke insert, update, delete on public.deficiencies from anon;
revoke insert, update, delete on public.v_lender_catalogue from anon;
```

---

## 3. Authorisation model

Three independent layers, which is the right design:

| Layer | Mechanism | Enforces |
|---|---|---|
| Route | `RoleGuard` | Rendering — fails closed, no default role |
| Function | `has_permission()` inside every mutating RPC | Authority |
| Row | RLS with `can_access_case()` | Visibility |

The route guard is explicitly **not** the security boundary — Phase 09.5 fixed a
real defect where it defaulted to `"customer"` when the user record was missing,
which meant an unresolved Head of Credit silently became a customer.

**Segregation of duties** is enforced in the database, not the UI: a payout's
preparer cannot approve it (trigger, asserted by test F8). Approval authority is
data (`approval_matrix`), not code.

---

## 4. Not verified

Requires a browser and a working login (BUG-01):

- Session expiry and idle timeout in practice
- Multi-tab session behaviour
- Token refresh under load
- Actual role-based UI gating
- File upload authorisation end to end

The IAM logic behind these has 15 passing assertions in the Phase 05 suite
(lockout, rate limiting, session revocation, denial logging), but that is
database-level proof, not browser-level proof.

---

## 5. Score

| Area | Score | Note |
|---|---|---|
| RLS coverage | 100% | enabled and forced everywhere |
| SQL injection | 100% | all definer functions pinned |
| Secret management | 85% | correct in code; both credentials need rotation |
| Storage security | 88% | 7/8 buckets correct |
| Auth configuration | 60% | signup open; no identities exist |
| Least privilege | 90% | redundant anon grants |
| **Overall** | **86%** | strong model, configuration gaps |
