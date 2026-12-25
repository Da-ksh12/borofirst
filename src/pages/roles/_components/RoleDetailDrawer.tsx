/**
 * Role detail — permissions and assigned users for one role.
 *
 * Permission checkboxes are gated on `isSuperAdmin` specifically, not on
 * `can("roles","edit")` or any broader admin flag — `role_permissions_write`
 * (0021) is `is_super_admin()` with no alternate path, stricter than every
 * other write this page offers. A non-super-admin with `settings.configure`
 * can still open this panel (RLS lets them read role_permissions — the read
 * policy is `using (true)`) and see exactly what a role can do; they just
 * cannot change it, and the checkboxes are disabled to match rather than
 * showing them a control that would 42501 on click.
 */
import { useMemo, useState } from "react";
import { useEscapeToClose } from "@/hooks/use-escape.ts";
import { motion, AnimatePresence } from "motion/react";
import { X, ShieldCheck, Users as UsersIcon, Trash2 } from "lucide-react";
import { Switch } from "@/components/ui/switch.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { notify } from "@/lib/toast.ts";
import {
  useAllPermissions,
  useRolePermissionIds,
  useRoleUsers,
  useGrantPermission,
  useRevokePermission,
  useSetRoleActive,
  useSetRoleScope,
  useDeleteRole,
  SCOPE_CHOICES,
  scopeLabel,
  type Role,
} from "@/data/roles.ts";
import { usePermissions } from "@/hooks/use-iam.ts";
import { shortHint, longHint } from "@/permissions/hints.ts";

type Props = {
  role: Role | null;
  onClose: () => void;
};

export default function RoleDetailDrawer({ role, onClose }: Props) {
  useEscapeToClose(Boolean(role), onClose);
  const perms = usePermissions();
  const canWriteRole = perms.isSuperAdmin || perms.can("settings", "configure");
  const canDeleteRole = perms.allow("roles.delete", "settings.configure");
  const canWritePermissions = perms.isSuperAdmin;

  const allPermissions = useAllPermissions();
  const granted = useRolePermissionIds(role?.id);
  const users = useRoleUsers(role?.id);
  const grant = useGrantPermission();
  const revoke = useRevokePermission();
  const setActive = useSetRoleActive();
  const del = useDeleteRole();
  const [tab, setTab] = useState<"permissions" | "users">("permissions");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const setScope = useSetRoleScope();
  // The role handed to this window is a snapshot from the list, so the scope just chosen is kept here.
  const [scopeNow, setScopeNow] = useState<{ id: string; value: string } | null>(null);
  const [scopeAsk, setScopeAsk] = useState<string | null>(null);
  const currentScope = role && scopeNow?.id === role.id ? scopeNow.value : role?.scope_level ?? "self";

  const grouped = useMemo(() => {
    const byResource = new Map<string, typeof allPermissions.data>();
    for (const p of allPermissions.data ?? []) {
      const list = byResource.get(p.resource) ?? [];
      list.push(p);
      byResource.set(p.resource, list);
    }
    return [...byResource.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [allPermissions.data]);

  const toggle = (permissionId: string, isGranted: boolean) => {
    if (!role) return;
    const action = isGranted ? revoke : grant;
    const ticked = (allPermissions.data ?? []).find((x) => x.id === permissionId);
    action.mutate(
      { roleId: role.id, permissionId },
      {
        onError: (e) => notify.error(e, "Could not update permission"),
        onSuccess: () => {
          if (isGranted || !ticked || ticked.action === "view") return;
          const view = (allPermissions.data ?? []).find((x) => x.resource === ticked.resource && x.action === "view");
          if (!view || granted.data?.has(view.id)) return;
          // For leads "view" only opens the screen (which records show is still decided by the scope), so it is
          // ticked for them. For other areas "view" can widen whose records are seen, so it is only pointed out.
          if (ticked.resource === "leads") {
            grant.mutate({ roleId: role.id, permissionId: view.id }, {
              onSuccess: () => notify.success('"view" leads was ticked too, so the Leads screen appears'),
              onError: (e) => notify.error(e, "Could not tick view"),
            });
          } else {
            notify.success(`Also check "view" under ${ticked.resource}: without it that screen may stay hidden`);
          }
        },
      },
    );
  };

  return (
    <AnimatePresence>
      {role && (
        <>
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-40 bg-black/25 backdrop-blur-sm"
            onClick={onClose}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] as const }}
            className="fixed inset-0 z-50 m-auto flex h-fit max-h-[92vh] w-[94vw] max-w-2xl flex-col overflow-hidden rounded-2xl bg-card shadow-2xl"
          >
            <div className="flex-shrink-0 px-5 py-4 border-b border-border"
              style={{ background: "linear-gradient(135deg, color-mix(in oklch, var(--brand-blue) 9%, var(--card)), var(--card))" }}>
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-base font-bold text-foreground">{role.name}</h2>
                  <p className="text-xs text-muted-foreground font-mono">{role.code}</p>
                </div>
                <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-muted cursor-pointer">
                  <X className="w-4 h-4 text-muted-foreground" />
                </button>
              </div>

              <div className="flex items-center justify-between mt-3 px-3 py-2 rounded-lg bg-muted/50">
                <span className="text-xs font-medium text-muted-foreground">
                  {role.is_active ? "Active" : "Inactive"}
                  {role.is_system && " · System role"}
                </span>
                <Switch
                  checked={role.is_active}
                  disabled={!canWriteRole || role.is_system || setActive.isPending}
                  onCheckedChange={(v) =>
                    setActive.mutate(
                      { id: role.id, isActive: v },
                      {
                        onSuccess: () => notify.success(v ? "Role activated" : "Role deactivated"),
                        onError: (e) => notify.error(e, "Could not update role"),
                      },
                    )
                  }
                />
              </div>

              <div className="mt-2 rounded-lg bg-muted/50 px-3 py-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-muted-foreground">Whose work this role sees</span>
                  <Select value={currentScope} onValueChange={(v) => v !== currentScope && setScopeAsk(v)}
                    disabled={!canWriteRole || role.is_system || setScope.isPending}>
                    <SelectTrigger className="h-8 w-56 text-xs" aria-label="Data scope"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {SCOPE_CHOICES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  The ticks below decide what people can <b>do</b>; this decides which <b>records</b> they see. {SCOPE_CHOICES.find((s) => s.value === currentScope)?.hint}
                </p>
              </div>

              {canDeleteRole && !role.is_system && (
                <div className="mt-2">
                  {role.user_count > 0 ? (
                    <p className="text-[11px] text-muted-foreground px-1">
                      Held by {role.user_count} user{role.user_count === 1 ? "" : "s"} — reassign them before this role can be deleted.
                    </p>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="w-full gap-1.5 text-danger hover:text-danger cursor-pointer"
                      onClick={() => setConfirmDelete(true)}
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete Role
                    </Button>
                  )}
                </div>
              )}

              <div className="flex gap-1 mt-3">
                <button
                  onClick={() => setTab("permissions")}
                  className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer ${tab === "permissions" ? "bg-slate-800 text-white" : "text-muted-foreground hover:bg-muted"}`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" /> Permissions ({granted.data?.size ?? 0})
                </button>
                <button
                  onClick={() => setTab("users")}
                  className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer ${tab === "users" ? "bg-slate-800 text-white" : "text-muted-foreground hover:bg-muted"}`}
                >
                  <UsersIcon className="w-3.5 h-3.5" /> Users ({users.data?.length ?? 0})
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {tab === "permissions" ? (
                allPermissions.isLoading || granted.isLoading ? (
                  <p className="text-xs text-muted-foreground">Loading…</p>
                ) : (
                  grouped.map(([resource, list]) => (
                    <div key={resource}>
                      <p className="text-xs font-bold text-muted-foreground uppercase tracking-wide mb-2">{resource}</p>
                      <div className="space-y-1.5">
                        {(list ?? []).map((p) => {
                          const isGranted = granted.data?.has(p.id) ?? false;
                          return (
                            <label
                              key={p.id}
                              className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg hover:bg-muted/50"
                            >
                              <span className="min-w-0 text-xs text-foreground" title={longHint(p.code)}>
                                <span className="font-semibold">{p.action}</span>
                                {shortHint(p.code) && <span className="text-muted-foreground"> — {shortHint(p.code)}</span>}
                              </span>
                              <input
                                type="checkbox"
                                checked={isGranted}
                                disabled={!canWritePermissions || grant.isPending || revoke.isPending}
                                onChange={() => toggle(p.id, isGranted)}
                                className="cursor-pointer disabled:cursor-not-allowed"
                              />
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )
              ) : users.isLoading ? (
                <p className="text-xs text-muted-foreground">Loading…</p>
              ) : (users.data ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground">No users currently hold this role.</p>
              ) : (
                <div className="space-y-2">
                  {(users.data ?? []).map((u) => (
                    <div key={u.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-muted/50">
                      <div>
                        <p className="text-xs font-medium text-foreground">{u.full_name}</p>
                        <p className="text-[11px] text-muted-foreground">{u.email}</p>
                      </div>
                      <span className="text-[10px] uppercase font-semibold text-muted-foreground">{u.status}</span>
                    </div>
                  ))}
                </div>
              )}

              {!canWritePermissions && tab === "permissions" && (
                <p className="text-xs text-muted-foreground italic">
                  Only Super Admin may change permission grants. Hover a line to read its full meaning.
                </p>
              )}
            </div>
          </motion.div>

          <AlertDialog open={scopeAsk !== null} onOpenChange={(o) => !o && setScopeAsk(null)}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Change what "{role.name}" can see?</AlertDialogTitle>
                <AlertDialogDescription>
                  From <b>{scopeLabel(currentScope)}</b> to <b>{scopeAsk ? scopeLabel(scopeAsk) : ""}</b>.{" "}
                  {role.user_count > 0
                    ? `This changes which records ${role.user_count} ${role.user_count === 1 ? "person" : "people"} holding this role can see, the next time they open or refresh the page.`
                    : "Nobody holds this role yet, so nobody is affected."}{" "}
                  Their buttons and menus do not change — only the rows they see.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel className="cursor-pointer">Cancel</AlertDialogCancel>
                <AlertDialogAction
                  className="cursor-pointer"
                  onClick={() => {
                    const next = scopeAsk;
                    if (!next) return;
                    setScope.mutate({ id: role.id, scope: next }, {
                      onSuccess: () => { setScopeNow({ id: role.id, value: next }); notify.success(`Now sees: ${scopeLabel(next)}`); setScopeAsk(null); },
                      onError: (e) => { notify.error(e, "Could not change the scope"); setScopeAsk(null); },
                    });
                  }}
                >
                  Change scope
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete "{role.name}"?</AlertDialogTitle>
                <AlertDialogDescription>
                  This removes the role and its permission grants. It currently has no holders, so nothing
                  loses access. This cannot be undone from the UI.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel className="cursor-pointer">Cancel</AlertDialogCancel>
                <AlertDialogAction
                  className="cursor-pointer bg-danger text-white hover:bg-danger/90"
                  onClick={() =>
                    del.mutate(role.id, {
                      onSuccess: () => {
                        notify.success("Role deleted");
                        setConfirmDelete(false);
                        onClose();
                      },
                      onError: (e) => notify.error(e, "Could not delete role"),
                    })
                  }
                >
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </AnimatePresence>
  );
}
