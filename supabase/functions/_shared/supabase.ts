/**
 * Supabase clients for Edge Functions.
 *
 * Two clients, deliberately separated — this is the trust boundary that
 * replaces Convex's `internalMutation` / `internalQuery` distinction:
 *
 *   userClient(req)  — runs AS the caller. RLS applies. Default choice.
 *   serviceClient()  — bypasses RLS entirely. Use only for genuinely
 *                      privileged work, and never with unvalidated input.
 */
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";

function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

/**
 * Client scoped to the calling user, forwarding their JWT.
 * Row Level Security is enforced.
 */
export function userClient(req: Request): SupabaseClient {
  const authorization = req.headers.get("Authorization") ?? "";
  return createClient(
    requireEnv("SUPABASE_URL"),
    requireEnv("SUPABASE_ANON_KEY"),
    {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
}

/**
 * Service-role client. BYPASSES Row Level Security.
 *
 * Never derive a query filter from unvalidated request input when using this —
 * there is no second line of defence behind it.
 */
export function serviceClient(): SupabaseClient {
  return createClient(
    requireEnv("SUPABASE_URL"),
    requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

/** Resolve the authenticated caller, or null when the JWT is absent/invalid. */
export async function getCaller(req: Request) {
  const { data, error } = await userClient(req).auth.getUser();
  if (error) return null;
  return data.user;
}
