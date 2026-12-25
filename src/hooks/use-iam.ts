/**
 * IAM hooks — the application-facing surface of the permission engine.
 *
 * Every check here is for RENDERING decisions only. Row Level Security is the
 * enforcement point; see src/permissions/engine.ts.
 */
import { useContext, useMemo } from "react";
import { IamContext, type IamState } from "@/providers/iam-context.ts";
import { useWiringReady } from "@/permissions/wiring.ts";
import {
  actionsFor,
  can,
  canAll,
  canAny,
  checkAccess,
  hasAnyRole,
  hasPermission,
  hasRole,
  hasScope,
  inAnyDepartment,
  inDepartment,
  isManager,
  isSuperAdmin,
  ownsResource,
  type AccessRequirement,
  type AccessResult,
} from "@/permissions/engine.ts";
import type {
  OwnableResource,
  PermissionCode,
  ResolvedAuthContext,
  RoleCode,
  ScopeLevel,
} from "@/permissions/types.ts";

export function useIam(): IamState {
  const ctx = useContext(IamContext);
  if (!ctx) throw new Error("useIam must be used within <IamProvider>.");
  return ctx;
}

/** The resolved context, or null when signed out / still loading. */
export function useAuthContext(): ResolvedAuthContext | null {
  return useIam().context;
}

export type PermissionApi = {
  can: (resource: string, action: string) => boolean;
  has: (code: PermissionCode) => boolean;
  canAny: (codes: PermissionCode[]) => boolean;
  canAll: (codes: PermissionCode[]) => boolean;
  actionsFor: (resource: string) => string[];
  hasRole: (code: RoleCode) => boolean;
  hasAnyRole: (codes: RoleCode[]) => boolean;
  isSuperAdmin: boolean;
  isManager: boolean;
  inDepartment: (code: string) => boolean;
  inAnyDepartment: (codes: string[]) => boolean;
  hasScope: (minimum: ScopeLevel) => boolean;
  owns: (resource: OwnableResource) => boolean;
  check: (req: AccessRequirement) => AccessResult;
  /** True once the database rules of migration 0092 are installed. */
  wired: boolean;
  /**
   * A restrictive tick (export, delete, …). Super Admin, or the person holds `code`. While the database
   * rules are not installed yet, `legacy` decides instead: `true` = allowed, or a code (or list of
   * codes) the person must hold. See src/permissions/wiring.ts.
   */
  allow: (code: PermissionCode, legacy?: boolean | PermissionCode | PermissionCode[]) => boolean;
  /** Same, for several ticks where any one is enough. */
  allowAny: (codes: PermissionCode[], legacy?: boolean | PermissionCode | PermissionCode[]) => boolean;
};

/**
 * Memoised permission API bound to the current context.
 *
 *   const p = usePermissions();
 *   {p.can("leads", "create") && <NewLeadButton />}
 */
export function usePermissions(): PermissionApi {
  const ctx = useAuthContext();
  const wired = useWiringReady(!!ctx);

  return useMemo<PermissionApi>(() => {
    const legacyOk = (legacy: boolean | PermissionCode | PermissionCode[] | undefined) =>
      legacy === true || (typeof legacy === "string" && hasPermission(ctx, legacy)) || (Array.isArray(legacy) && canAny(ctx, legacy));
    return {
      can: (resource, action) => can(ctx, resource, action),
      has: (code) => hasPermission(ctx, code),
      canAny: (codes) => canAny(ctx, codes),
      canAll: (codes) => canAll(ctx, codes),
      actionsFor: (resource) => actionsFor(ctx, resource),
      hasRole: (code) => hasRole(ctx, code),
      hasAnyRole: (codes) => hasAnyRole(ctx, codes),
      isSuperAdmin: isSuperAdmin(ctx),
      isManager: isManager(ctx),
      inDepartment: (code) => inDepartment(ctx, code),
      inAnyDepartment: (codes) => inAnyDepartment(ctx, codes),
      hasScope: (minimum) => hasScope(ctx, minimum),
      owns: (resource) => ownsResource(ctx, resource),
      check: (req) => checkAccess(ctx, req),
      wired,
      allow: (code, legacy) => isSuperAdmin(ctx) || hasPermission(ctx, code) || (!wired && legacyOk(legacy)),
      allowAny: (codes, legacy) => isSuperAdmin(ctx) || canAny(ctx, codes) || (!wired && legacyOk(legacy)),
    };
  }, [ctx, wired]);
}

/** Current user's roles. Empty when signed out. */
export function useRoles() {
  return useAuthContext()?.roles ?? [];
}

/** Current user's department, or null for partners and customers. */
export function useDepartment() {
  const employee = useAuthContext()?.employee;
  return employee
    ? {
        id: employee.department_id,
        code: employee.department_code,
        name: employee.department_name,
      }
    : null;
}
