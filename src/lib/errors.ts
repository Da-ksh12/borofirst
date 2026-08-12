/**
 * Application error model.
 *
 * Convex threw `ConvexError({ message, code })`. Supabase returns `PostgrestError`
 * / `AuthError` objects instead. `AppError` is the single shape the UI handles,
 * so call sites do not change again when the backend is swapped in Phase 03b.
 */

export type ErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "NOT_CONFIGURED"
  | "NETWORK"
  | "UNKNOWN";

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly cause?: unknown;

  constructor(code: ErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.cause = cause;
  }
}

// ── Postgres / PostgREST code mapping ────────────────────────────────────────

const PG_CODE_MAP: Record<string, ErrorCode> = {
  "23505": "CONFLICT", // unique_violation
  "23503": "VALIDATION", // foreign_key_violation
  "23502": "VALIDATION", // not_null_violation
  "42501": "FORBIDDEN", // insufficient_privilege (RLS denial)
  PGRST116: "NOT_FOUND", // no rows returned for .single()
};

/** True for objects shaped like a Supabase PostgrestError. */
function isPostgrestLike(e: unknown): e is { code?: string; message?: string } {
  return typeof e === "object" && e !== null && "message" in e;
}

/** Normalise any thrown value into an AppError. */
export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;

  if (e instanceof Error && e.name === "AuthApiError") {
    return new AppError("UNAUTHENTICATED", e.message, e);
  }

  if (isPostgrestLike(e)) {
    const code = e.code ? PG_CODE_MAP[e.code] : undefined;
    return new AppError(
      code ?? "UNKNOWN",
      e.message ?? "Unexpected error",
      e,
    );
  }

  if (e instanceof Error) return new AppError("UNKNOWN", e.message, e);

  return new AppError("UNKNOWN", "Unexpected error", e);
}

/** Message safe to render to an end user. */
export function userMessage(e: unknown): string {
  const err = toAppError(e);
  switch (err.code) {
    case "UNAUTHENTICATED":
      return "Your session has expired. Please sign in again.";
    case "FORBIDDEN":
      return "You do not have permission to perform this action.";
    case "NOT_FOUND":
      return "The requested item could not be found.";
    case "VALIDATION":
      return "Some of the information provided is invalid.";
    case "CONFLICT":
      return "This record already exists.";
    case "RATE_LIMITED":
      return "Too many requests. Please try again shortly.";
    case "NOT_CONFIGURED":
      return "This feature is not configured yet.";
    case "NETWORK":
      return "Network problem. Please check your connection.";
    default:
      return err.message || "Something went wrong.";
  }
}
