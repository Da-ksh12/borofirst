/**
 * Declarative auth gates — the live implementation (Convex is fully gone).
 *   <Authenticated>   <Unauthenticated>   <AuthLoading>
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
