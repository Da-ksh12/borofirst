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
import { useNavigate, useLocation } from "react-router-dom";
import { ShieldX, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useIam } from "@/hooks/use-iam.ts";
import { requirementForPath } from "@/permissions/navigation.ts";
import { checkAccess } from "@/permissions/engine.ts";

type Props = {
  allowedRoles: string[];
  children: React.ReactNode;
};

export default function RoleGuard({ allowedRoles, children }: Props) {
  const { context, isLoading } = useIam();
  const navigate = useNavigate();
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

  // BUG-05: the PERMISSION registry is authoritative where it covers the path,
  // so the guard and the menu read the same declaration and cannot disagree.
  // The role list is the fallback for routes not yet in the registry — and it
  // is a fallback, not a second opinion: whichever applies, it fails closed.
  const held = context?.roles.map((r) => r.code) ?? [];
  const requirement = requirementForPath(location.pathname);

  const allowed = requirement
    ? checkAccess(context, requirement).allowed
    : held.some((code) => allowedRoles.includes(code));

  if (!allowed) {
    return (
      <div
        role="alert"
        className="flex min-h-[60vh] flex-col items-center justify-center p-8 text-center"
      >
        <div className="mb-5 flex size-16 items-center justify-center rounded-2xl border border-danger-border bg-danger-bg">
          <ShieldX className="size-8 text-danger" aria-hidden="true" />
        </div>

        <h2 className="mb-2 text-xl font-bold">Access restricted</h2>
        <p className="mb-6 max-w-sm text-sm leading-relaxed text-muted-foreground">
          You do not have permission to view this page. It is restricted to the{" "}
          <span className="font-semibold text-foreground">
            {allowedRoles.join(", ")}
          </span>{" "}
          {allowedRoles.length === 1 ? "role" : "roles"}.
        </p>

        <Button onClick={() => navigate("/dashboard")}>
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to dashboard
        </Button>
      </div>
    );
  }

  return <>{children}</>;
}
