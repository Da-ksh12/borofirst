/**
 * Declarative auth gates.
 *
 * Drop-in replacements for the components the app imports from `convex/react`:
 *   <Authenticated>   <Unauthenticated>   <AuthLoading>
 *
 * Same semantics, backed by Supabase instead of Convex, so the Phase 03b
 * cutover for these ~10 call sites is an import-path change only.
 *
 * STATUS: not yet imported anywhere — Convex's versions are still live.
 */
import { useSupabaseAuth } from "@/hooks/use-supabase-auth.ts";

/** Renders children only when a session exists. */
export function Authenticated({ children }: { children: React.ReactNode }) {
  const { status } = useSupabaseAuth();
  return status === "authenticated" ? <>{children}</> : null;
}

/** Renders children only when there is definitively no session. */
export function Unauthenticated({ children }: { children: React.ReactNode }) {
  const { status } = useSupabaseAuth();
  return status === "unauthenticated" ? <>{children}</> : null;
}

/** Renders children only while the session is still being resolved. */
export function AuthLoading({ children }: { children: React.ReactNode }) {
  const { status } = useSupabaseAuth();
  return status === "loading" ? <>{children}</> : null;
}
