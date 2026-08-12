# 21 — Authentication

Phase 05 · Step 1
Supabase Auth + application-side session, rate-limit and password controls.

> **Filename note:** `21-missing-business-information.md` (Phase 04) also carries
> the `21-` prefix. Two files share it. Renaming was declined, so both remain;
> consider renaming the register to `MISSING_BUSINESS_INFORMATION.md` when
> convenient.

---

## 1. Division of responsibility

Supabase Auth (GoTrue) owns credentials and tokens. It does **not** provide
several controls the documentation requires (Phase 19 §1), so those are built on
top rather than assumed.

| Concern | Owner | Where |
|---|---|---|
| Password storage & hashing | Supabase Auth | — |
| JWT issue / refresh / revoke | Supabase Auth | — |
| Email verification | Supabase Auth | `supabase/config.toml` |
| OAuth / OTP providers | Supabase Auth | Dashboard |
| **Rate limiting** | **Application** | `auth_rate_limits`, `check_rate_limit()` |
| **Login attempt audit** | **Application** | `audit.login_history`, `log_login_attempt()` |
| **Account lockout** | **Application** | `users.failed_login_count`, `locked_until` |
| **Idle session timeout** | **Application** | `user_sessions`, `touch_session()` |
| **Password complexity & history** | **Application** | `password_policies`, `password_history` |
| **Forced session revocation** | **Application** | `revoke_user_sessions()` |

Supabase's own rate limiting is per-project and coarse; it cannot express
"lock this account after five failures" or record *why* an attempt failed.

---

## 2. Login

`src/services/auth-service.ts` → `login()`

```
1. Normalise email (trim + lowercase)
2. check_rate_limit('login_email', email)        ← BEFORE credentials
   └─ blocked → return { reason: 'rate_limited', blockedUntil }
3. supabase.auth.signInWithPassword()
   └─ fails → log_login_attempt(succeeded: false) → generic error
4. get_my_auth_context()
   └─ no active users row → signOut() → { reason: 'inactive' }
5. log_login_attempt(succeeded: true)            ← clears lockout + rate limit
6. Create user_sessions row (idle 30 min; absolute 8 h, or 30 d if remembered)
7. Return session + mustChangePassword
```

### Two deliberate decisions

**Rate limiting runs before the credential check.** Checking credentials first
and limiting afterwards still lets an attacker test passwords at full speed —
the limiter must gate the expensive call, not follow it.

**Failure messages are uniform.** "Invalid email or password" is returned whether
the account exists, the password is wrong, or the account is locked.
Distinguishing them turns the login form into an account-enumeration oracle.
The *audit log* records the true reason; the *user* does not see it.

---

## 3. Rate limiting

`check_rate_limit(bucket, subject, max_attempts, window_minutes, block_minutes)`

Buckets: `login_email`, `login_ip`, `password_reset`, `otp_request`, `api_key`.

Defaults: 5 attempts / 15 min window / 30 min block.

- Atomic: `SELECT … FOR UPDATE` serialises concurrent attempts.
- `SECURITY DEFINER` + granted to `anon` — it must work *before* authentication.
- Cleared by `reset_rate_limit()` on success.
- **Fails open.** If the limiter errors, the login proceeds and a warning is
  logged. Refusing every login because the limiter is unavailable would be a
  self-inflicted outage; the attempt is still recorded either way.

Verified by IAM test T9: attempts 1–4 allowed, 5th blocked with `blocked_until`
set, cleared on success.

---

## 4. Account lockout

`log_login_attempt()` maintains `users.failed_login_count` and `locked_until`.

- 5 consecutive failures → locked for 30 minutes
- A success resets both to zero / null
- 5+ failures from one IP within an hour → `login_history.is_suspicious = true`

Verified by IAM test T11.

---

## 5. Sessions

`user_sessions` exists because a JWT has a fixed expiry and no idle concept.

| Field | Meaning |
|---|---|
| `expires_at` | Absolute lifetime. 8 h normally; 30 d with "remember me" |
| `idle_timeout_minutes` | Default 30. **Unchanged by "remember me"** |
| `last_activity_at` | Refreshed by `touch_session()` |
| `end_reason` | `manual` / `idle_timeout` / `absolute_expiry` / `forced` / `password_change` / `concurrent_limit` |

**"Remember me" extends the absolute lifetime only.** An unattended machine
still times out after 30 idle minutes — remembering a *device* must not mean
leaving a *session* open indefinitely.

`expire_stale_sessions()` runs every 15 minutes via `scheduled_jobs`.

Verified by IAM test T12.

---

## 6. Password management

### Policy — `password_policies`

Defaults per Phase 19 §1: minimum 12 characters, upper + lower + number +
special, history of 5, lockout after 5 failures for 30 minutes.

`mfa_required_role_codes` lists the privileged roles for which MFA is mandatory:
`super_admin`, `system_admin`, `md`, `ceo`, `cfo`, `cto`, `finance_manager`,
`payout_manager`, `accounts_manager`, `banking_manager`.

### Reset

`requestPasswordReset()` is rate-limited on the `password_reset` bucket and
**never reveals whether the address exists** — same enumeration concern as login.

### Change

`changePassword()` validates against the policy, updates via Supabase Auth, then
invokes the `revoke-other-sessions` Edge Function. A password change usually
means "I think someone else has access"; leaving their sessions live defeats the
purpose.

### History

`password_history` stores hashes only, to reject reuse of the last N. It has
**no SELECT policy** — it is compared inside `SECURITY DEFINER` functions and is
never readable by a client.

---

## 7. Security headers, CSRF and cookies

| Control | Status |
|---|---|
| Token storage | `localStorage`, key `borofirst.auth`, PKCE flow |
| CSRF | **Not applicable in the current design** — see below |
| Secure cookies | Not used; tokens are not in cookies |
| JWT validation | Supabase verifies signature and expiry server-side on every request |
| Session validation | `touch_session()` on activity |
| Input validation | Zod at the boundary; CHECK constraints in the database |
| Security headers | **Not implemented — hosting concern, see below** |

**On CSRF:** the app is a SPA sending a bearer token in an `Authorization`
header, not a cookie. A cross-site request cannot attach that header, so classic
CSRF does not apply. This changes the moment auth moves to cookies (e.g. SSR) —
at which point `SameSite=Lax` plus a CSRF token become mandatory. Recorded here
so the assumption is visible rather than silently inherited.

**On security headers** (CSP, HSTS, X-Frame-Options): these are set by the host
or CDN, not by the application bundle. They cannot be configured until the
hosting question from `PHASE_03_MIGRATION_REPORT.md` §3 Blocker 5 is answered.
**Outstanding.**

---

## 8. OTP — prepared, not enabled

`requestOtp()` exists and is rate-limited on the `otp_request` bucket. Enabling
it requires only switching on the provider in the Supabase dashboard; no schema
or code change. Phase 05 asked for the architecture to support it, not for it to
be live.

---

## 9. What could not be verified

**No Supabase project exists** (unchanged since Phase 03, Blocker 2), so the
following are *implemented and typechecked* but **not observed working**:

- Actual sign-in against Supabase Auth
- Password reset email delivery
- JWT refresh behaviour
- Edge Function deployment

Everything that can be verified without a project **has** been: all IAM database
functions, rate limiting, lockout, session expiry and audit logging are covered
by `database/tests/iam_test.sql`, 15/15 passing against PostgreSQL 17.2.
