/**
 * Authorization guards — Phase 05 Steps 8 & 9.
 *
 *   <RequireAuth>        authenticated session
 *   <RequirePermission>  holds resource.action
 *   <RequireRole>        holds one of the role codes
 *   <RequireDepartment>  belongs to one of the departments
 *   <RequireManager>     manages at least one report
 *   <RequireOwnership>   owns the specific resource
 *   <Can>                inline conditional rendering (no redirect)
 *
 * ── WHAT THESE ACTUALLY DO ───────────────────────────────────────────────────
 * They stop a page from RENDERING. They are not a security boundary — anyone
 * can edit the bundle. The boundary is Row Level Security plus permission
 * checks inside Edge Functions. These guards exist so an unauthorised user sees
 * a clean "access denied" instead of an empty screen full of failed queries,
 * and so the attempt is recorded.
 *
 * Every denial is written to `audit.authorization_denials` (Phase 05 Step 12,
 * "Unauthorized Access"), which is the real value: a spike for one user is the
 * clearest available signal of credential compromise.
 */
import { useEffect } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useIam, usePermissions } from "@/hooks/use-iam.ts";
import { getSupabase } from "@/supabase/client.ts";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Button } from "@/components/ui/button.tsx";
import { createLogger } from "@/lib/logger.ts";
import type {
  AccessRequirement,
  AccessResult,
} from "@/permissions/engine.ts";
import type { OwnableResource, RoleCode } from "@/permissions/types.ts";

const log = createLogger("guard");

// ── Denial reporting ─────────────────────────────────────────────────────────

/**
 * Fire-and-forget denial record. Never blocks rendering and never throws — an
 * audit failure must not turn a 403 into a crash.
 */
function reportDenial(
  path: string,
  result: AccessResult,
  requiredPermission?: string,
  requiredRole?: string,
): void {
  const supabase = getSupabase();
  if (!supabase) return;

  void supabase
    .rpc("log_authorization_denial", {
      p_surface: "route",
      p_denial_reason: result.reason ?? "unknown",
      p_attempted_path: path,
      p_required_permission: requiredPermission ?? null,
      p_required_role: requiredRole ?? null,
    })
    .then(({ error }) => {
      if (error) log.warn("Failed to record authorization denial", error);
    });
}

// ── Shared UI ────────────────────────────────────────────────────────────────

function GuardLoading() {
  return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <Spinner className="size-8" />
    </div>
  );
}

function AccessDenied({ detail }: { detail?: string }) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 p-8 text-center">
      <p className="text-destructive font-medium">Access denied</p>
      <p className="text-sm text-muted-foreground max-w-md">
        You do not have permission to view this page.
        {detail ? ` Required: ${detail}.` : ""}
      </p>
      <Button variant="secondary" onClick={() => window.history.back()}>
        Go back
      </Button>
    </div>
  );
}

// ── Core guard ───────────────────────────────────────────────────────────────

type GuardProps = {
  children: React.ReactNode;
  /** Rendered instead of the access-denied page. */
  fallback?: React.ReactNode;
  /** Redirect instead of rendering a denial page. */
  redirectTo?: string;
};

function useGuard(req: AccessRequirement) {
  const { context, isLoading } = useIam();
  const permissions = usePermissions();
  const location = useLocation();

  const result: AccessResult = isLoading
    ? { allowed: false, reason: "inactive_user" }
    : permissions.check(req);

  useEffect(() => {
    if (isLoading || result.allowed || !context) return;
    reportDenial(
      location.pathname,
      result,
      req.permissions?.[0] ?? req.anyPermission?.[0],
      req.roles?.[0],
    );
    // Only re-report when the outcome or route actually changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, result.allowed, result.reason, location.pathname]);

  return { context, isLoading, result };
}

function Guard({
  req,
  children,
  fallback,
  redirectTo,
}: GuardProps & { req: AccessRequirement }) {
  const { context, isLoading, result } = useGuard(req);
  const location = useLocation();

  if (isLoading) return <GuardLoading />;

  // Not signed in at all → always redirect, never a denial page.
  if (!context) {
    return <Navigate to="/" state={{ from: location }} replace />;
  }

  if (!result.allowed) {
    if (redirectTo) return <Navigate to={redirectTo} replace />;
    if (fallback) return <>{fallback}</>;
    return <AccessDenied detail={result.detail} />;
  }

  return <>{children}</>;
}

// ── Public guards ────────────────────────────────────────────────────────────

/** Authenticated session required; no further constraint. */
export function RequireAuth({ children, redirectTo = "/" }: GuardProps) {
  const { context, isLoading } = useIam();
  const location = useLocation();

  if (isLoading) return <GuardLoading />;
  if (!context) {
    return <Navigate to={redirectTo} state={{ from: location }} replace />;
  }
  return <>{children}</>;
}

export function RequirePermission({
  resource,
  action,
  children,
  ...rest
}: GuardProps & { resource: string; action: string }) {
  return (
    <Guard req={{ permissions: [`${resource}.${action}`] }} {...rest}>
      {children}
    </Guard>
  );
}

/** Any one of the listed permission codes is sufficient. */
export function RequireAnyPermission({
  codes,
  children,
  ...rest
}: GuardProps & { codes: string[] }) {
  return (
    <Guard req={{ anyPermission: codes }} {...rest}>
      {children}
    </Guard>
  );
}

export function RequireRole({
  roles,
  children,
  ...rest
}: GuardProps & { roles: RoleCode[] }) {
  return (
    <Guard req={{ roles }} {...rest}>
      {children}
    </Guard>
  );
}

export function RequireDepartment({
  departments,
  children,
  ...rest
}: GuardProps & { departments: string[] }) {
  return (
    <Guard req={{ departments }} {...rest}>
      {children}
    </Guard>
  );
}

/** Requires a scope of `team` or wider — i.e. the user manages someone. */
export function RequireManager({ children, ...rest }: GuardProps) {
  return (
    <Guard req={{ minScope: "team" }} {...rest}>
      {children}
    </Guard>
  );
}

/**
 * Ownership guard.
 *
 * Note the deliberate asymmetry described in engine.ts: the client cannot
 * evaluate branch or team ownership (it holds no closure sets), so this may
 * deny where the database would allow. Pair it with a permission guard for
 * staff routes rather than using it alone.
 */
export function RequireOwnership({
  resource,
  children,
  ...rest
}: GuardProps & { resource: OwnableResource }) {
  return (
    <Guard req={{ resource }} {...rest}>
      {children}
    </Guard>
  );
}

// ── Inline conditional rendering ─────────────────────────────────────────────

/**
 * Renders children only when the requirement is met. No redirect, no denial
 * page, no audit record — this is for hiding buttons, not protecting routes.
 *
 *   <Can permission="payouts.approve"><ApproveButton /></Can>
 */
export function Can({
  permission,
  anyPermission,
  role,
  department,
  minScope,
  resource,
  children,
  fallback = null,
}: {
  permission?: string;
  anyPermission?: string[];
  role?: RoleCode[];
  department?: string[];
  minScope?: AccessRequirement["minScope"];
  resource?: OwnableResource;
  children: React.ReactNode;
  fallback?: React.ReactNode;
}) {
  const permissions = usePermissions();

  const result = permissions.check({
    permissions: permission ? [permission] : undefined,
    anyPermission,
    roles: role,
    departments: department,
    minScope,
    resource,
  });

  return result.allowed ? <>{children}</> : <>{fallback}</>;
}
