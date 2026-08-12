/**
 * Environment validation.
 *
 * Phase 03 note: Supabase variables are intentionally OPTIONAL while the
 * Supabase project does not yet exist. Validation reports what is missing but
 * never throws at import time — throwing here would break the running app and
 * violate the "UI remains identical" constraint of this phase.
 *
 * Once the Supabase project is provisioned, flip SUPABASE_REQUIRED to true and
 * the same schema becomes a hard gate.
 */
import { z } from "zod";

// ── Configuration ────────────────────────────────────────────────────────────

/**
 * Phase 09.5: the project exists (pdvsmxnznbubsbgdcdjy) and Convex is gone, so
 * Supabase is now the only backend. Missing configuration is a hard failure
 * rather than a warning — an app that boots without a backend just fails later,
 * further from the cause.
 */
const SUPABASE_REQUIRED = true;

// ── Schema ───────────────────────────────────────────────────────────────────

const schema = z.object({
  // Supabase (added Phase 03)
  VITE_SUPABASE_URL: z.string().url().optional(),
  VITE_SUPABASE_ANON_KEY: z.string().min(1).optional(),

  // Convex (legacy — removed in Phase 03b)
  VITE_CONVEX_URL: z.string().url().optional(),

  // Hercules OIDC (legacy — removed in Phase 03b)
  VITE_HERCULES_OIDC_AUTHORITY: z.string().optional(),
  VITE_HERCULES_OIDC_CLIENT_ID: z.string().optional(),
});

export type Env = z.infer<typeof schema>;

// ── Parse ────────────────────────────────────────────────────────────────────

const parsed = schema.safeParse(import.meta.env);

export const env: Env = parsed.success ? parsed.data : ({} as Env);

// ── Reporting ────────────────────────────────────────────────────────────────

/** True when both Supabase variables are present and well-formed. */
export const isSupabaseConfigured = Boolean(
  env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY,
);

/** Names of Supabase variables that are absent. */
export function missingSupabaseVars(): string[] {
  const missing: string[] = [];
  if (!env.VITE_SUPABASE_URL) missing.push("VITE_SUPABASE_URL");
  if (!env.VITE_SUPABASE_ANON_KEY) missing.push("VITE_SUPABASE_ANON_KEY");
  return missing;
}

/**
 * Reports environment problems to the console. Call once at app start.
 * Never throws unless SUPABASE_REQUIRED is enabled and values are absent.
 */
export function validateEnv(): void {
  if (!parsed.success) {
    console.warn(
      "[env] Some variables failed validation:",
      parsed.error.flatten().fieldErrors,
    );
  }

  const missing = missingSupabaseVars();
  if (missing.length === 0) return;

  const message = `[env] Supabase not configured. Missing: ${missing.join(", ")}`;

  if (SUPABASE_REQUIRED) {
    throw new Error(message);
  }
  console.info(`${message} — Supabase features are inert until these are set.`);
}
