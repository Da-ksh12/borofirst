/**
 * PersonalPortal — keeps one person's own pages away from everyone else.
 *
 * Customer pages, the partner's own portal and the partner-applicant page are
 * personal: they only make sense for the person they belong to. A Super Admin
 * who wanders into one gets "No partner profile is linked to your account" —
 * true, and useless. The menu already hides these (navigation.ts); this guard
 * closes the other door, a typed or bookmarked URL.
 *
 * It checks the roles a user HOLDS, literally. `checkAccess` waves a super
 * admin through every requirement on purpose (that bypass is for access, not
 * for relevance), so it cannot be used here.
 */
import { Navigate } from "react-router-dom";
import { useIam } from "@/hooks/use-iam.ts";
import { hasAnyRole } from "@/permissions/engine.ts";
import { PageSkeleton } from "@/components/ui/skeleton.tsx";

export function PersonalPortal({
  roles,
  fallback = "/dashboard",
  children,
}: {
  /** Roles this page is FOR. Anyone else is sent to `fallback`. */
  roles: string[];
  fallback?: string;
  children: React.ReactNode;
}) {
  const { context, isLoading } = useIam();
  if (isLoading) return <PageSkeleton />;
  return hasAnyRole(context, roles) ? <>{children}</> : <Navigate to={fallback} replace />;
}
