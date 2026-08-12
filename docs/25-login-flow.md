# 25 — Login Flow

Phase 05 · Step 11

---

## 1. The documented flow

```
Login → Session Validation → Load User → Load Role → Load Department
      → Load Permissions → Generate Navigation → Redirect to Dashboard
```

Steps 3–6 (*user, role, department, permissions*) are **one round trip**, not
four. `get_my_auth_context()` returns the whole context as a single JSON
document. Four sequential queries on a cold connection is a visible delay on
every sign-in, and each would need its own RLS evaluation.

---

## 2. Sequence

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant App as React App
    participant Auth as Supabase Auth
    participant DB as PostgreSQL

    U->>App: email + password + rememberMe
    App->>DB: check_rate_limit('login_email', email)
    alt blocked
        DB-->>App: allowed=false, blocked_until
        App->>DB: log_login_attempt(succeeded=false, 'rate_limited')
        App-->>U: "Too many attempts"
    else allowed
        App->>Auth: signInWithPassword()
        alt invalid
            Auth-->>App: error
            App->>DB: log_login_attempt(succeeded=false)
            Note over DB: failed_login_count++<br/>lock after 5
            App-->>U: "Invalid email or password"
        else valid
            Auth-->>App: JWT session
            App->>DB: get_my_auth_context()
            alt no active users row
                DB-->>App: {authenticated:false}
                App->>Auth: signOut()
                App-->>U: "Account not active"
            else active
                DB-->>App: user + employee + roles + permissions + scope
                App->>DB: log_login_attempt(succeeded=true)
                Note over DB: resets lockout + rate limit
                App->>DB: INSERT user_sessions
                App->>App: resolveAuthContext()
                App->>App: buildNavigation(ctx)
                App-->>U: Redirect → /dashboard
            end
        end
    end
```

---

## 3. What `get_my_auth_context()` returns

```jsonc
{
  "authenticated": true,
  "user": {
    "id": "…", "full_name": "…", "email": "…",
    "status": "active", "principal_type": "employee",
    "mfa_enabled": false, "must_change_password": false
  },
  "employee": {
    "id": "…", "employee_code": "EMP-RM1",
    "department_id": "…", "department_code": "SALES", "department_name": "Sales",
    "designation_name": "Relationship Manager",
    "org_unit_id": "…", "org_unit_name": "Indore Branch",
    "reporting_manager_id": "…"
  },
  "partner_id": null,
  "customer_id": null,
  "roles": [{ "code": "rm", "name": "Relationship Manager", "scope_level": "self" }],
  "permissions": ["dashboard.view", "leads.view", "…"],
  "scope_level": "self"
}
```

For a partner: `employee` is `null` and `partner_id` is set. For a customer:
`customer_id` is set. The same document shape serves all three principal types,
so the client has one code path.

---

## 4. Post-login routing

| Condition | Destination |
|---|---|
| `must_change_password` | `/auth/change-password` (forced) |
| MFA required by role, not enrolled | `/auth/mfa-setup` |
| `location.state.from` present | The originally attempted route |
| Otherwise | `/dashboard` |

`ProtectedRoute` preserves the attempted destination in `location.state.from`, so
a user who lands on `/payouts` while signed out returns there after signing in
rather than to a generic dashboard.

---

## 5. Session lifecycle after login

```
Login → user_sessions row created
          ├── expires_at        = now + 8h  (or +30d if "remember me")
          └── idle_timeout      = 30 min    (UNCHANGED by "remember me")

Activity → touch_session()
          ├── past expires_at            → end_reason='absolute_expiry' → sign out
          ├── idle > idle_timeout        → end_reason='idle_timeout'    → sign out
          └── otherwise                  → last_activity_at = now()

Logout   → end_reason='manual'
Password change → all other sessions end_reason='password_change'
Every 15 min → expire_stale_sessions() sweeps the rest
```

"Remember me" extends the **absolute** lifetime only. An unattended machine still
times out after 30 idle minutes.

---

## 6. Refreshing the context

The context is loaded once per session. It must be refreshed when the underlying
grants change:

```ts
const { refresh } = useIam();
await refresh();   // after a role change, transfer, or department move
```

Cases that require it: a role granted or revoked, a department transfer, a
reporting-manager change, account reactivation.

**A stale client context is not a security hole** — RLS re-evaluates on every
query, so a revoked permission stops working immediately at the database. The
only symptom is a menu item that remains visible until refresh, and clicking it
fails cleanly.

---

## 7. Failure handling

| Failure | Behaviour | Visible to user |
|---|---|---|
| Rate limited | Attempt logged, no credential check | "Too many attempts. Try again later." |
| Wrong password | `failed_login_count++`; lock at 5 | "Invalid email or password." |
| Account locked | Same generic message | "Invalid email or password." |
| No `users` row | Signed out immediately | "Your account is not active." |
| Suspended user | Context returns unauthenticated | "Your account is not active." |
| Context RPC fails | Context = `null`, fail closed | Access denied |
| Supabase unreachable | Login fails | Network error toast |

**Wrong password, non-existent account and locked account all produce the same
message.** Distinguishing them turns the login form into an account-enumeration
oracle. The audit log records the true reason; the user does not see it.

---

## 8. Audit trail per login

| Event | Table | Notes |
|---|---|---|
| Every attempt | `audit.login_history` | success/failure, method, IP, device, MFA |
| Suspicious IP | `audit.login_history.is_suspicious` | Set on the 5th failure from one IP within an hour |
| Session start | `user_sessions` | Device, user agent, expiry |
| Session end | `user_sessions.end_reason` | Which of six reasons |
| Route denial | `audit.authorization_denials` | Path, required permission, reason |
| Role change | `audit.activity_logs` | Severity `high`, automatic trigger |

---

## 9. Not yet wired

The flow above is **implemented and typechecked** but **not mounted** in
`DefaultProviders`. Hercules Auth remains the live provider.

Reason: swapping now would break the app in two ways — Convex still needs
Hercules JWTs for its 28 dependent files, and there is no Supabase project to
authenticate against, so nobody could sign in.

The cutover is a single documented step. See
`PHASE_05_COMPLETION_REPORT.md` §Cutover.
