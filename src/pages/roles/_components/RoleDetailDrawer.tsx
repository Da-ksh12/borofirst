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
import { motion, AnimatePresence } from "motion/react";
import { X, ShieldCheck, Users as UsersIcon, Trash2 } from "lucide-react";
import { Switch } from "@/components/ui/switch.tsx";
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
  useDeleteRole,
  type Role,
} from "@/data/roles.ts";
import { usePermissions } from "@/hooks/use-iam.ts";

type Props = {
  role: Role | null;
  onClose: () => void;
};

export default function RoleDetailDrawer({ role, onClose }: Props) {
  const perms = usePermissions();
  const canWriteRole = perms.isSuperAdmin || perms.can("settings", "configure");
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
    action.mutate(
      { roleId: role.id, permissionId },
      { onError: (e) => notify.error(e, "Could not update permission") },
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
            initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] as const }}
            className="fixed right-0 top-0 bottom-0 z-50 w-full max-w-md bg-white shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="flex-shrink-0 px-5 py-4 border-b border-slate-100"
              style={{ background: "linear-gradient(135deg, oklch(0.97 0.01 245), white)" }}>
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-base font-bold text-slate-800">{role.name}</h2>
                  <p className="text-xs text-slate-500 font-mono">{role.code}</p>
                </div>
                <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
                  <X className="w-4 h-4 text-slate-400" />
                </button>
              </div>

              <div className="flex items-center justify-between mt-3 px-3 py-2 rounded-lg bg-slate-50">
                <span className="text-xs font-medium text-slate-600">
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

              {canWriteRole && !role.is_system && (
                <div className="mt-2">
                  {role.user_count > 0 ? (
                    <p className="text-[11px] text-slate-400 px-1">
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
                  className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer ${tab === "permissions" ? "bg-slate-800 text-white" : "text-slate-500 hover:bg-slate-100"}`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" /> Permissions ({granted.data?.size ?? 0})
                </button>
                <button
                  onClick={() => setTab("users")}
                  className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer ${tab === "users" ? "bg-slate-800 text-white" : "text-slate-500 hover:bg-slate-100"}`}
                >
                  <UsersIcon className="w-3.5 h-3.5" /> Users ({users.data?.length ?? 0})
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {tab === "permissions" ? (
                allPermissions.isLoading || granted.isLoading ? (
                  <p className="text-xs text-slate-400">Loading…</p>
                ) : (
                  grouped.map(([resource, list]) => (
                    <div key={resource}>
                      <p className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">{resource}</p>
                      <div className="space-y-1.5">
                        {(list ?? []).map((p) => {
                          const isGranted = granted.data?.has(p.id) ?? false;
                          return (
                            <label
                              key={p.id}
                              className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg hover:bg-slate-50"
                            >
                              <span className="text-xs text-slate-700">{p.action}</span>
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
                <p className="text-xs text-slate-400">Loading…</p>
              ) : (users.data ?? []).length === 0 ? (
                <p className="text-xs text-slate-400">No users currently hold this role.</p>
              ) : (
                <div className="space-y-2">
                  {(users.data ?? []).map((u) => (
                    <div key={u.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50">
                      <div>
                        <p className="text-xs font-medium text-slate-700">{u.full_name}</p>
                        <p className="text-[11px] text-slate-400">{u.email}</p>
                      </div>
                      <span className="text-[10px] uppercase font-semibold text-slate-400">{u.status}</span>
                    </div>
                  ))}
                </div>
              )}

              {!canWritePermissions && tab === "permissions" && (
                <p className="text-xs text-slate-400 italic">
                  Only Super Admin may change permission grants.
                </p>
              )}
            </div>
          </motion.div>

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
