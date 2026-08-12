/**
 * Standard JSON response helpers for Edge Functions.
 *
 * Error codes intentionally mirror `src/lib/errors.ts` so the client can map a
 * function response onto the same `AppError` model without a translation layer.
 */
import { corsHeaders } from "./cors.ts";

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

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION: 422,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  NOT_CONFIGURED: 503,
  NETWORK: 502,
  UNKNOWN: 500,
};

function baseHeaders(req: Request): Record<string, string> {
  return {
    ...corsHeaders(req.headers.get("origin")),
    "Content-Type": "application/json",
  };
}

export function ok<T>(req: Request, data: T, status = 200): Response {
  return new Response(JSON.stringify({ data }), {
    status,
    headers: baseHeaders(req),
  });
}

export function fail(
  req: Request,
  code: ErrorCode,
  message: string,
  details?: unknown,
): Response {
  return new Response(
    JSON.stringify({ error: { code, message, details } }),
    { status: STATUS_BY_CODE[code], headers: baseHeaders(req) },
  );
}
