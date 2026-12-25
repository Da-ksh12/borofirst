/**
 * RoleGuard — route-level authorisation.
 *
 * Phase 09.5: reads the IAM context instead of `useQuery(api.users.…)`.
 * Convex is gone, and the IAM context already holds every role the user carries
 * from the single `get_my_auth_context()` call the session makes.
 *
 * ── This is a RENDERING decision, not enforcement ────────────────────────────
 * Row Level Security is the enforcement point. Hiding a route stops an honest
 * user wandering somewhere confusing; it does not stop a determined one, and it
 * was never meant to. Every query behind this guard is independently
 * constrained by RLS under the caller's own JWT.
 *
 * ── Multiple roles ───────────────────────────────────────────────────────────
 * The Convex version read a single `user.role` string and defaulted to
 * `"customer"` when absent. Borofirst users hold MANY roles (Phase 05 seeded 54
 * across 818 mappings), so access is granted when ANY held role is allowed —
 * and an absent context grants nothing rather than silently becoming a
 * customer.
 */
import { Link, Navigate, useLocation } from "react-router-dom";
import { LayoutDashboard } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useIam } from "@/hooks/use-iam.ts";
import { isOutsider, outsiderMayOpen, requirementForPath } from "@/permissions/navigation.ts";
import { checkAccess } from "@/permissions/engine.ts";

type Props = {
  allowedRoles: string[];
  children: React.ReactNode;
};

export default function RoleGuard({ allowedRoles, children }: Props) {
  const { context, isLoading, error, refresh } = useIam();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="space-y-4 p-6" role="status" aria-busy="true">
        <span className="sr-only">Checking permissions</span>
        <Skeleton className="h-8 w-48 rounded-xl" />
        <Skeleton className="h-40 w-full rounded-2xl" />
      </div>
    );
  }

  // Permissions could not be read (network): say so and offer to try again, instead of sending them elsewhere.
  if (!context && error) {
    return (
      <div role="alert" className="flex min-h-[60vh] flex-col items-center justify-center p-8 text-center">
        <h2 className="mb-2 text-xl font-bold">Could not load your access</h2>
        <p className="mb-6 max-w-sm text-sm text-muted-foreground">Check your internet connection and try again.</p>
        <Button onClick={() => void refresh()}>Try again</Button>
      </div>
    );
  }

  // BUG-05: the PERMISSION registry is authoritative where it covers the path,
  // so the guard and the menu read the same declaration and cannot disagree.
  // The role list is the fallback for routes not yet in the registry — and it
  // is a fallback, not a second opinion: whichever applies, it fails closed.
  const held = context?.roles.map((r) => r.code) ?? [];
  const requirement = requirementForPath(location.pathname);

  const permitted = requirement
    ? checkAccess(context, requirement).allowed
    : held.some((code) => allowedRoles.includes(code));
  const allowed = permitted && !(context && isOutsider(context) && !outsiderMayOpen(location.pathname));

  if (!allowed) {
    // Nobody should land on a wall: a page this role cannot open (a remembered address, a link, the previous
    // person's screen after signing in) simply goes to their own dashboard.
    if (location.pathname !== "/dashboard") return <Navigate to="/dashboard" replace />;
    // ...unless the role cannot open even the dashboard: then say what to do, without an error wall.
    return (
      <div role="status" className="flex min-h-[60vh] flex-col items-center justify-center p-8 text-center">
        <LayoutDashboard className="mb-4 size-10 text-muted-foreground" aria-hidden="true" />
        <h2 className="mb-2 text-xl font-bold">Your dashboard is not set up yet</h2>
        <p className="mb-6 max-w-sm text-sm leading-relaxed text-muted-foreground">
          Your role has no screens switched on. Ask your administrator to tick them for your role.
        </p>
        <Button asChild><Link to="/profile">Open my profile</Link></Button>
      </div>
    );
  }

  return <>{children}</>;
}
