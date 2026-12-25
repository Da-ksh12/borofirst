/**
 * Shared CORS handling for Edge Functions.
 *
 * Runtime: Deno (Supabase Edge Functions). This file is NOT part of the Vite
 * app and is excluded from `tsconfig.app.json` (which includes only ./src).
 */

/**
 * Origins permitted to call Edge Functions. Local dev is always allowed;
 * the deployed origin(s) come from the PUBLIC_APP_ORIGINS secret (comma-
 * separated, e.g. "https://app.borofirst.com,https://borofirst.com") so
 * adding or changing a domain is a Dashboard edit, not a redeploy.
 */
const ALLOWED_ORIGINS: string[] = [
  "http://localhost:5173",
  ...(Deno.env.get("PUBLIC_APP_ORIGINS") ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean),
];

export function corsHeaders(origin: string | null): Record<string, string> {
  const allowed =
    origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];

  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

/** Returns a preflight response for OPTIONS requests, else null. */
export function handlePreflight(req: Request): Response | null {
  if (req.method !== "OPTIONS") return null;
  return new Response(null, {
    status: 204,
    headers: corsHeaders(req.headers.get("origin")),
  });
}
