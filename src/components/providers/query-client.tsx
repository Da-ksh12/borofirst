/**
 * React Query configuration.
 *
 * The defaults are tuned for an app whose freshness comes from Realtime rather
 * than from polling. Because `realtime/manager.ts` invalidates the exact query
 * keys affected by each Postgres change, the usual defensive refetching is not
 * only unnecessary but actively harmful — it doubles request volume for data
 * that was already pushed.
 */
import {
  QueryClient,
  QueryClientProvider as ReactQueryClientProvider,
} from "@tanstack/react-query";
import { AppError } from "@/lib/errors.ts";

/**
 * Never retry a request the server has definitively refused.
 *
 * A permission denial or a validation failure does not become a success on the
 * third attempt; retrying only delays the error the user needs to see, and on
 * an auth failure it hammers an endpoint that will keep refusing until the
 * session is repaired.
 */
const TERMINAL_CODES: ReadonlySet<string> = new Set([
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "VALIDATION",
  "CONFLICT",
  "NOT_CONFIGURED",
]);

function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= 2) return false;

  // `toAppError` has already classified anything thrown by the data layer.
  if (error instanceof AppError) return !TERMINAL_CODES.has(error.code);

  // Raw PostgREST/Postgres codes, for anything that bypassed the mapper.
  // 42501 = RLS denial, PGRST301 = JWT rejected, 23xxx = constraint violation.
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code: unknown }).code)
      : "";
  if (code === "42501" || code === "PGRST301" || code.startsWith("23")) return false;

  const status =
    typeof error === "object" && error !== null && "status" in error
      ? Number((error as { status: unknown }).status)
      : undefined;
  // 408 and 429 are the two 4xx that genuinely do succeed on retry.
  if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
    return false;
  }

  return true;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Realtime pushes changes, so cached data is trusted for a minute
      // rather than re-fetched on every mount.
      staleTime: 60_000,
      gcTime: 5 * 60_000,

      // Both off for the same reason: the socket already told us. Leaving
      // them on made every tab-focus re-request every visible query.
      refetchOnWindowFocus: false,
      refetchOnMount: false,

      // This one stays ON. A reconnecting browser may have missed realtime
      // events entirely while offline, so the cache genuinely is suspect.
      refetchOnReconnect: true,

      retry: shouldRetry,
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
    },
    mutations: {
      // A mutation is not idempotent. Retrying a failed "approve" risks
      // approving twice, so the user decides whether to retry.
      retry: false,
    },
  },
});

export function QueryClientProvider({ children }: { children: React.ReactNode }) {
  return (
    <ReactQueryClientProvider client={queryClient}>
      {children}
    </ReactQueryClientProvider>
  );
}
