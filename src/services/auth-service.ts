/**
 * Authentication service — Phase 05 Step 1.
 *
 * Wraps Supabase Auth with the controls the documentation requires but Supabase
 * does not provide: rate limiting, attempt logging, application-side sessions
 * with idle timeout, and password-history enforcement.
 *
 * ── ORDER OF OPERATIONS MATTERS ──────────────────────────────────────────────
 * Rate limiting runs BEFORE the credential check. Checking credentials first
 * and rate-limiting afterwards still lets an attacker test passwords at full
 * speed — the limiter must gate the expensive call, not follow it.
 */
import type { Session } from "@supabase/supabase-js";
import { getSupabase, requireSupabase } from "@/supabase/client.ts";
import { AppError, toAppError } from "@/lib/errors.ts";
import { createLogger } from "@/lib/logger.ts";

const log = createLogger("auth-service");

// ── Configuration ────────────────────────────────────────────────────────────

const RATE_LIMIT = {
  maxAttempts: 5,
  windowMinutes: 15,
  blockMinutes: 30,
} as const;

const SESSION = {
  /** Idle timeout for a normal sign-in. */
  defaultIdleMinutes: 30,
  /** Absolute lifetime for a normal sign-in. */
  defaultHours: 8,
  /**
   * Absolute lifetime when "remember me" is chosen. The IDLE timeout is
   * unchanged — remembering a device must not mean an unattended machine stays
   * open indefinitely.
   */
  rememberedDays: 30,
} as const;

// ── Types ────────────────────────────────────────────────────────────────────

export type LoginInput = {
  email: string;
  password: string;
  rememberMe?: boolean;
  deviceId?: string;
};

export type LoginResult =
  | { ok: true; session: Session; mustChangePassword: boolean }
  | { ok: false; reason: "invalid_credentials" | "rate_limited" | "locked" | "inactive"; message: string; blockedUntil?: string };

// ── Helpers ──────────────────────────────────────────────────────────────────

async function checkRateLimit(
  bucket: string,
  subject: string,
): Promise<{ allowed: boolean; blockedUntil: string | null }> {
  const supabase = getSupabase();
  if (!supabase) return { allowed: true, blockedUntil: null };

  const { data, error } = await supabase.rpc("check_rate_limit", {
    p_bucket: bucket,
    p_subject: subject,
    p_max_attempts: RATE_LIMIT.maxAttempts,
    p_window_minutes: RATE_LIMIT.windowMinutes,
    p_block_minutes: RATE_LIMIT.blockMinutes,
  });

  if (error) {
    // Fail OPEN on a limiter outage — refusing every login because the limiter
    // is unavailable is a self-inflicted outage. The attempt is still logged.
    log.warn("Rate-limit check failed; allowing attempt", error);
    return { allowed: true, blockedUntil: null };
  }

  const row = Array.isArray(data) ? data[0] : data;
  return {
    allowed: row?.allowed ?? true,
    blockedUntil: row?.blocked_until ?? null,
  };
}

async function logAttempt(params: {
  userId: string | null;
  email: string;
  succeeded: boolean;
  failureReason?: string;
  deviceId?: string;
}): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) return;

  const { error } = await supabase.rpc("log_login_attempt", {
    p_user_id: params.userId,
    p_email: params.email,
    p_succeeded: params.succeeded,
    p_auth_method: "password",
    p_failure_reason: params.failureReason ?? null,
    p_device_id: params.deviceId ?? null,
    p_mfa_used: false,
  });
  if (error) log.warn("Failed to record login attempt", error);
}

// ── Login ────────────────────────────────────────────────────────────────────

export async function login(input: LoginInput): Promise<LoginResult> {
  const supabase = requireSupabase();
  const email = input.email.trim().toLowerCase();

  // 1. Rate limit BEFORE touching credentials.
  const limit = await checkRateLimit("login_email", email);
  if (!limit.allowed) {
    await logAttempt({ userId: null, email, succeeded: false, failureReason: "rate_limited" });
    return {
      ok: false,
      reason: "rate_limited",
      message: "Too many attempts. Please try again later.",
      blockedUntil: limit.blockedUntil ?? undefined,
    };
  }

  // 2. Credential check.
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password: input.password,
  });

  if (error || !data.session) {
    await logAttempt({
      userId: null,
      email,
      succeeded: false,
      failureReason: error?.message ?? "invalid_credentials",
      deviceId: input.deviceId,
    });
    // Deliberately generic: distinguishing "no such user" from "wrong password"
    // turns the login form into an account-enumeration oracle.
    return {
      ok: false,
      reason: "invalid_credentials",
      message: "Invalid email or password.",
    };
  }

  // 3. Application user record must exist and be active.
  const { data: ctx, error: ctxError } = await supabase.rpc("get_my_auth_context");
  if (ctxError || !ctx || (ctx as { authenticated?: boolean }).authenticated !== true) {
    await supabase.auth.signOut();
    await logAttempt({
      userId: null,
      email,
      succeeded: false,
      failureReason: "no_active_user_record",
    });
    return {
      ok: false,
      reason: "inactive",
      message: "Your account is not active. Please contact your administrator.",
    };
  }

  const typed = ctx as { user: { id: string; must_change_password: boolean } };

  await logAttempt({
    userId: typed.user.id,
    email,
    succeeded: true,
    deviceId: input.deviceId,
  });
  await startSession(typed.user.id, Boolean(input.rememberMe), input.deviceId);

  return {
    ok: true,
    session: data.session,
    mustChangePassword: typed.user.must_change_password,
  };
}

// ── Session lifecycle ────────────────────────────────────────────────────────

let activeSessionId: string | null = null;

async function startSession(
  userId: string,
  rememberMe: boolean,
  deviceId?: string,
): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) return;

  const expiresAt = new Date(
    Date.now() +
      (rememberMe
        ? SESSION.rememberedDays * 24 * 60 * 60 * 1000
        : SESSION.defaultHours * 60 * 60 * 1000),
  ).toISOString();

  const { data, error } = await supabase
    .from("user_sessions")
    .insert({
      user_id: userId,
      device_id: deviceId ?? null,
      user_agent: typeof navigator !== "undefined" ? navigator.userAgent : null,
      expires_at: expiresAt,
      idle_timeout_minutes: SESSION.defaultIdleMinutes,
      is_remembered: rememberMe,
    })
    .select("id")
    .single();

  if (error) {
    log.warn("Failed to create application session record", error);
    return;
  }
  activeSessionId = (data as { id: string }).id;
}

/**
 * Refresh the idle window. Returns false when the session has expired, in which
 * case the caller must sign the user out.
 */
export async function touchSession(): Promise<boolean> {
  const supabase = getSupabase();
  if (!supabase || !activeSessionId) return true;

  const { data, error } = await supabase.rpc("touch_session", {
    p_session_id: activeSessionId,
  });
  if (error) {
    log.warn("touch_session failed", error);
    return true; // do not sign a user out because of a transient error
  }
  return data === true;
}

export async function logout(): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) return;

  if (activeSessionId) {
    await supabase
      .from("user_sessions")
      .update({ ended_at: new Date().toISOString(), end_reason: "manual" })
      .eq("id", activeSessionId);
    activeSessionId = null;
  }

  const { error } = await supabase.auth.signOut();
  if (error) throw toAppError(error);
}

// ── Password management ──────────────────────────────────────────────────────

export async function requestPasswordReset(email: string): Promise<void> {
  const supabase = requireSupabase();
  const normalised = email.trim().toLowerCase();

  const limit = await checkRateLimit("password_reset", normalised);
  if (!limit.allowed) {
    throw new AppError(
      "RATE_LIMITED",
      "Too many reset requests. Please try again later.",
    );
  }

  const { error } = await supabase.auth.resetPasswordForEmail(normalised, {
    redirectTo: `${window.location.origin}/auth/reset-password`,
  });

  // Never surface whether the address exists — same enumeration concern as login.
  if (error) log.warn("Password reset request failed", error);
}

export type PasswordPolicy = {
  min_length: number;
  require_uppercase: boolean;
  require_lowercase: boolean;
  require_number: boolean;
  require_special: boolean;
};

/** Client-side policy check. The database holds the authoritative policy. */
export function validatePassword(
  password: string,
  policy: PasswordPolicy,
): string[] {
  const problems: string[] = [];
  if (password.length < policy.min_length) {
    problems.push(`At least ${policy.min_length} characters`);
  }
  if (policy.require_uppercase && !/[A-Z]/.test(password)) {
    problems.push("An uppercase letter");
  }
  if (policy.require_lowercase && !/[a-z]/.test(password)) {
    problems.push("A lowercase letter");
  }
  if (policy.require_number && !/[0-9]/.test(password)) {
    problems.push("A number");
  }
  if (policy.require_special && !/[^A-Za-z0-9]/.test(password)) {
    problems.push("A special character");
  }
  return problems;
}

export async function getPasswordPolicy(): Promise<PasswordPolicy | null> {
  const supabase = getSupabase();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("password_policies")
    .select("min_length,require_uppercase,require_lowercase,require_number,require_special")
    .limit(1)
    .maybeSingle();

  if (error) {
    log.warn("Failed to load password policy", error);
    return null;
  }
  return data as PasswordPolicy | null;
}

/**
 * Change the signed-in user's password.
 *
 * Every other session is revoked afterwards: a password change usually means
 * "I think someone else has access", and leaving their sessions live defeats
 * the point.
 */
export async function changePassword(newPassword: string): Promise<void> {
  const supabase = requireSupabase();

  const policy = await getPasswordPolicy();
  if (policy) {
    const problems = validatePassword(newPassword, policy);
    if (problems.length) {
      throw new AppError(
        "VALIDATION",
        `Password must contain: ${problems.join(", ")}.`,
      );
    }
  }

  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw toAppError(error);

  // Revocation runs with service_role inside an Edge Function; the client only
  // requests it. Failure is logged, not surfaced — the password did change.
  const { error: revokeError } = await supabase.functions.invoke(
    "revoke-other-sessions",
    { body: { keepSessionId: activeSessionId } },
  );
  if (revokeError) {
    log.warn("Could not revoke other sessions after password change", revokeError);
  }
}

// ── Future: OTP ──────────────────────────────────────────────────────────────

/**
 * Prepared, not enabled. Phase 05 asks for the architecture to support OTP
 * login later; Supabase provides it natively, so the only work is enabling the
 * provider and adding rate limiting on the `otp_request` bucket (already
 * defined in migration 0023).
 */
export async function requestOtp(email: string): Promise<void> {
  const supabase = requireSupabase();
  const normalised = email.trim().toLowerCase();

  const limit = await checkRateLimit("otp_request", normalised);
  if (!limit.allowed) {
    throw new AppError("RATE_LIMITED", "Too many OTP requests. Please wait.");
  }

  const { error } = await supabase.auth.signInWithOtp({
    email: normalised,
    options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
  });
  if (error) throw toAppError(error);
}
