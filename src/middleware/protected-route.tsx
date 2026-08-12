/**
 * Route protection middleware (client-side).
 *
 * Guards a route on *authentication* only. Role/permission checks stay in
 * `src/components/RoleGuard.tsx`, which needs the `users` table and therefore
 * cannot be ported until Phase 03b.
 *
 * Security note: this is a UX guard, not a security boundary. The real
 * enforcement is Row Level Security in Postgres. Anything relying on this
 * component alone is not protected.
 *
 * STATUS: built, not yet wired into the router.
 */
import { Navigate, useLocation } from "react-router-dom";
import { useSupabaseAuth } from "@/hooks/use-supabase-auth.ts";
import { Spinner } from "@/components/ui/spinner.tsx";

export type ProtectedRouteProps = {
  children: React.ReactNode;
  /** Where to send unauthenticated visitors. */
  redirectTo?: string;
  /** Rendered while the session is resolving. */
  fallback?: React.ReactNode;
};

export function ProtectedRoute({
  children,
  redirectTo = "/",
  fallback,
}: ProtectedRouteProps) {
  const { status } = useSupabaseAuth();
  const location = useLocation();

  if (status === "loading") {
    return (
      <>
        {fallback ?? (
          <div className="flex items-center justify-center h-svh">
            <Spinner className="size-8" />
          </div>
        )}
      </>
    );
  }

  if (status === "unauthenticated") {
    // Preserve the attempted destination so the user lands there after signing in.
    return <Navigate to={redirectTo} state={{ from: location }} replace />;
  }

  return <>{children}</>;
}
