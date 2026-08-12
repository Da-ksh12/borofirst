/**
 * Supabase browser client (singleton).
 *
 * Phase 03 contract: this module must be importable even when Supabase is not
 * configured. It therefore returns `null` rather than throwing at import time —
 * a throw here would take down the whole app while Convex is still serving the
 * UI. Use `requireSupabase()` at the point of use to get a hard failure with a
 * clear message.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env, isSupabaseConfigured } from "@/lib/env.ts";
import { AppError } from "@/lib/errors.ts";
import { createLogger } from "@/lib/logger.ts";
import type { Database } from "./types.ts";

const log = createLogger("supabase");

export type TypedSupabaseClient = SupabaseClient<Database>;

// ── Singleton ────────────────────────────────────────────────────────────────

let client: TypedSupabaseClient | null = null;

function create(): TypedSupabaseClient | null {
  if (!isSupabaseConfigured) {
    log.info("Client not created — environment not configured.");
    return null;
  }

  return createClient<Database>(
    env.VITE_SUPABASE_URL!,
    env.VITE_SUPABASE_ANON_KEY!,
    {
      auth: {
        // Persist the session in localStorage and refresh it in the background.
        persistSession: true,
        autoRefreshToken: true,
        // Required for the OAuth/magic-link redirect flow to complete.
        detectSessionInUrl: true,
        flowType: "pkce",
        storageKey: "borofirst.auth",
      },
      global: {
        headers: { "x-application-name": "borofirst" },
      },
    },
  );
}

/** The shared browser client, or `null` when Supabase is not configured. */
export function getSupabase(): TypedSupabaseClient | null {
  if (client === null && isSupabaseConfigured) {
    client = create();
    log.info("Client initialised.");
  }
  return client;
}

/** The shared browser client, throwing a clear error when unconfigured. */
export function requireSupabase(): TypedSupabaseClient {
  const c = getSupabase();
  if (!c) {
    throw new AppError(
      "NOT_CONFIGURED",
      "Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.",
    );
  }
  return c;
}
