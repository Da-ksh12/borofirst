/**
 * health — reference Edge Function.
 *
 * Purpose: prove the Edge Function toolchain, CORS layer, response helpers and
 * auth resolution all work end to end, without containing any business logic.
 * Use it as the template for real functions in Phase 03b.
 *
 * Deploy:  supabase functions deploy health
 * Invoke:  GET /functions/v1/health
 */
import { handlePreflight } from "../_shared/cors.ts";
import { ok } from "../_shared/response.ts";
import { getCaller } from "../_shared/supabase.ts";

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;

  const caller = await getCaller(req);

  return ok(req, {
    status: "healthy",
    timestamp: new Date().toISOString(),
    authenticated: caller !== null,
    userId: caller?.id ?? null,
  });
});
