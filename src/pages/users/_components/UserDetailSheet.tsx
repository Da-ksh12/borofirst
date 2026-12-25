import { useEffect, useState } from "react";
import { useManagers, useSetUserStatus, useUpdateUserDetails, useDeleteUser, useResendInvite } from "@/data/users.ts";
import { useActiveRoles, useDepartments, useDesignations, useOrgUnits } from "@/data/org.ts";
import { departmentForRole, designationSlab, designationsNamedLike, managersForUnit, unitsForRole } from "@/lib/org-rules.ts";
import { scopeLabel } from "@/data/roles.ts";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription,
} from "@/components/ui/sheet.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Combobox, type ComboboxOption } from "@/components/ui/combobox.tsx";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { toast } from "sonner";
import { toAppError } from "@/lib/errors.ts";
import { useAuthContext } from "@/hooks/use-iam.ts";
import { Save, Loader2, UserCog, ToggleLeft, ToggleRight, ShieldOff, Clock, Trash2, Mail, KeyRound } from "lucide-react";
import { format } from "date-fns";

import { usePermissions } from "@/hooks/use-iam.ts";
import CredentialsDialog from "@/components/CredentialsDialog.tsx";
type UserRow = {
  _id: string;
  name?: string;
  email?: string;
  phone?: string;
  role?: string;
  /** Full role name, like "Branch Sales Manager". */
  roleName?: string;
  status?: string;
  department?: string;
  departmentId?: string | null;
  designation?: string;
  designationId?: string | null;
  orgUnitId?: string | null;
  orgUnitName?: string;
  managerId?: string | null;
  managerName?: string;
  lastLoginAt?: string;
  createdAt?: string;
};

type Props = {
  user: UserRow | null;
  onClose: () => void;
  onUpdated: () => void;
  callerRole: string;
};

/** Department and reporting manager only apply to staff — a partner/customer
 * has no `employees` row for either field to live on. */
const NON_STAFF_ROLES = new Set(["partner", "customer"]);

const STATUS_COLORS: Record<string, { bg: string; color: string; label: string }> = {
  active:    { bg: "oklch(0.54 0.15 155 / 10%)", color: "oklch(0.42 0.15 155)", label: "Active" },
  pending:   { bg: "oklch(0.55 0.18 30 / 10%)",  color: "oklch(0.45 0.18 30)",  label: "Pending" },
  inactive:  { bg: "oklch(0.60 0.04 240 / 10%)", color: "oklch(0.45 0.04 240)", label: "Inactive" },
  suspended: { bg: "oklch(0.62 0.20 25 / 10%)",  color: "oklch(0.50 0.20 25)",  label: "Suspended" },
};

/** Sentinel for "no reporting manager" — `reporting_manager_id` is nullable,
 * but a Combobox value can't itself be `null`. */
const NONE_MANAGER = "__none__";

export default function UserDetailSheet({ user, onClose, onUpdated, callerRole }: Props) {
  const auth = useAuthContext();
  const roles = useActiveRoles();
  const departments = useDepartments();
  const orgUnits = useOrgUnits();
  const { data: managers, isLoading: managersLoading } = useManagers();
  const updateUser = useUpdateUserDetails();
  const setStatus = useSetUserStatus();
  const deleteUser = useDeleteUser();
  const perms = usePermissions();
  const resendInvite = useResendInvite();

  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [credsOpen, setCredsOpen] = useState(false);
  const [form, setForm] = useState({
    name: user?.name ?? "",
    phone: user?.phone ?? "",
    role: user?.role ?? "customer",
    departmentId: user?.departmentId ?? "",
    designationId: user?.designationId ?? "",
    orgUnitId: user?.orgUnitId ?? "",
    managerId: user?.managerId ?? NONE_MANAGER,
  });
  const designations = useDesignations();
  const [showAll, setShowAll] = useState({ department: false, designation: false, manager: false });

  const formFrom = (u: NonNullable<typeof user>) => ({
    name: u.name ?? "",
    phone: u.phone ?? "",
    role: u.role ?? "customer",
    departmentId: u.departmentId ?? "",
    designationId: u.designationId ?? "",
    orgUnitId: u.orgUnitId ?? "",
    managerId: u.managerId ?? NONE_MANAGER,
  });
  // This window stays mounted while people are picked one after another, so its fields must be filled again for each
  // person. They were only filled once (when no one was chosen yet), which is why every box opened empty.
  useEffect(() => {
    if (user) setForm(formFrom(user));
    setEditing(false);
    setShowAll({ department: false, designation: false, manager: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?._id]);

  if (!user) return null;

  const isStaff = !NON_STAFF_ROLES.has(user.role ?? "");
  const isSelf = Boolean(auth?.user.id) && auth?.user.id === user._id;
  const statusConfig = STATUS_COLORS[user.status ?? "active"] ?? STATUS_COLORS.active;

  const roleOptions: ComboboxOption[] = (roles.data ?? [])
    .filter((r) => callerRole === "super_admin" || r.code !== "super_admin")
    .map((r) => ({ value: r.code, label: r.name, hint: `Sees: ${scopeLabel(r.scope_level)}` }));

  // Each list shows what fits the chosen role; what the person already has always stays in the list.
  const allDepartments = departments.data ?? [];
  const allDesignations = designations.data ?? [];
  const allUnits = orgUnits.data ?? [];
  const role = roles.data?.find((r) => r.code === form.role) ?? null;
  const fitDepartment = role ? departmentForRole(role, allDesignations, allDepartments) : null;
  const department = allDepartments.find((d) => d.id === form.departmentId) ?? null;
  const keep = <T extends { id: string }>(list: T[], all: T[], id: string) =>
    id && !list.some((x) => x.id === id) ? [...list, ...all.filter((x) => x.id === id)] : list;

  const departmentList = keep(fitDepartment && !showAll.department ? [fitDepartment] : allDepartments, allDepartments, form.departmentId);
  const departmentOptions: ComboboxOption[] = departmentList.map((d) => ({ value: d.id, label: d.name }));

  const ownDesignations = department ? allDesignations.filter((d) => d.department_id === department.id) : [];
  const departmentHasNone = !!department && ownDesignations.length === 0;
  const designationsInDepartment = departmentHasNone ? allDesignations : ownDesignations;
  const designationsForRole = role ? designationsNamedLike(role, designationsInDepartment) : [];
  const designationList = keep(showAll.designation || designationsForRole.length === 0 ? designationsInDepartment : designationsForRole, designationsInDepartment, form.designationId);
  const designationOptions: ComboboxOption[] = designationList.map((d) => ({ value: d.id, label: d.name, hint: designationSlab(d) || undefined }));

  const unitList = keep(unitsForRole(role, allUnits), allUnits, form.orgUnitId);
  const orgUnitOptions: ComboboxOption[] = unitList.map((u) => ({ value: u.id, label: u.name, hint: u.unit_type }));

  const managerList = showAll.manager ? managers ?? [] : keep(managersForUnit(managers ?? [], form.orgUnitId, allUnits), managers ?? [], form.managerId);
  const managerOptions: ComboboxOption[] = [
    { value: NONE_MANAGER, label: "No manager assigned" },
    ...managerList.map((m) => ({ value: m.id, label: m.name, hint: [m.designation, m.unitName].filter(Boolean).join(" · ") || undefined })),
  ];

  /** A new role brings its department and designation with it; choices that no longer fit are cleared. */
  function chooseRole(code: string) {
    const next = roles.data?.find((r) => r.code === code) ?? null;
    const dept = next ? departmentForRole(next, allDesignations, allDepartments) : null;
    const own = dept ? allDesignations.filter((d) => d.department_id === dept.id) : [];
    const desig = next && dept ? designationsNamedLike(next, own.length ? own : allDesignations)[0] : undefined;
    setShowAll({ department: false, designation: false, manager: false });
    setForm((f) => ({
      ...f,
      role: code,
      departmentId: dept?.id ?? f.departmentId,
      designationId: desig?.id ?? (dept && dept.id !== f.departmentId ? "" : f.designationId),
    }));
  }

  async function handleSave() {
    if (!user) return;
    setLoading(true);
    try {
      // Department and reporting manager live on `employees`, not `users` —
      // only sent for staff; a partner/customer has no employee row for
      // either to land on. The reporting-manager closure table is rebuilt
      // by a DB trigger, not replicated here.
      await updateUser.mutateAsync({
        userId: user._id,
        full_name: form.name || undefined,
        phone: form.phone || undefined,
        roleCode: form.role || undefined,
        departmentId: isStaff && form.departmentId ? form.departmentId : undefined,
        designationId: isStaff && form.designationId ? form.designationId : undefined,
        orgUnitId: isStaff && form.orgUnitId ? form.orgUnitId : undefined,
        reportingManagerEmployeeId: isStaff
          ? (form.managerId === NONE_MANAGER ? null : form.managerId)
          : undefined,
      });
      toast.success("User updated successfully.");
      setEditing(false);
      onUpdated();
    } catch (err) {
      toast.error("Update failed", { description: toAppError(err).message });
    } finally {
      setLoading(false);
    }
  }

  async function handleStatusChange(newStatus: "active" | "inactive" | "suspended" | "pending") {
    if (!user) return;
    try {
      await setStatus.mutateAsync({ id: user._id, status: newStatus });
      toast.success(`User ${newStatus === "active" ? "activated" : newStatus}.`);
      onUpdated();
    } catch {
      toast.error("Status update failed.");
    }
  }

  function fmt(iso?: string) {
    if (!iso) return "—";
    try { return format(new Date(iso), "dd MMM yyyy, HH:mm"); } catch { return "—"; }
  }

  return (
    <Sheet open={!!user} onOpenChange={(v) => { if (!v) onClose(); }}>
      <SheetContent side="center" className="sm:max-w-2xl">
        <SheetHeader className="mb-6">
          <div className="flex items-center gap-3">
            <div
              className="w-14 h-14 rounded-2xl flex items-center justify-center text-xl font-black text-white shrink-0"
              style={{ background: "linear-gradient(135deg, var(--brand-blue), var(--brand-navy))" }}
            >
              {(user.name ?? user.email ?? "?").charAt(0).toUpperCase()}
            </div>
            <div>
              <SheetTitle className="text-lg">{user.name ?? "Unnamed User"}</SheetTitle>
              <SheetDescription className="text-sm">{user.email ?? "No email"}</SheetDescription>
            </div>
          </div>
          {/* Status badge */}
          <div className="flex items-center gap-2 mt-3 flex-wrap">
            <span
              className="text-xs font-bold px-3 py-1 rounded-full"
              style={{ background: statusConfig.bg, color: statusConfig.color }}
            >
              {statusConfig.label}
            </span>
            <span
              className="text-xs font-bold px-3 py-1 rounded-full"
              style={{ background: "oklch(0.38 0.12 245 / 8%)", color: "oklch(0.38 0.12 245)" }}
            >
              {user.roleName ?? user.role ?? "customer"}
            </span>
            {user.department && (
              <Badge variant="secondary" className="text-xs">{user.department}</Badge>
            )}
          </div>
        </SheetHeader>

        {/* Timeline info */}
        <div
          className="rounded-2xl p-4 grid grid-cols-2 gap-4 mb-6"
          style={{ background: "oklch(0.975 0.005 220)", border: "1px solid oklch(0.89 0.015 230)" }}
        >
          <div>
            <p className="text-[11px] text-muted-foreground font-medium flex items-center gap-1 mb-1">
              <Clock className="w-3 h-3" /> Created
            </p>
            <p className="text-xs font-semibold text-foreground">{fmt(user.createdAt)}</p>
          </div>
          <div>
            <p className="text-[11px] text-muted-foreground font-medium flex items-center gap-1 mb-1">
              <UserCog className="w-3 h-3" /> Last Login
            </p>
            <p className="text-xs font-semibold text-foreground">{fmt(user.lastLoginAt)}</p>
          </div>
          {user.designation && (
            <div>
              <p className="text-[11px] text-muted-foreground font-medium mb-1">Designation</p>
              <p className="text-xs font-semibold text-foreground">{user.designation}</p>
            </div>
          )}
          {user.orgUnitName && (
            <div>
              <p className="text-[11px] text-muted-foreground font-medium mb-1">Branch</p>
              <p className="text-xs font-semibold text-foreground">{user.orgUnitName}</p>
            </div>
          )}
          {user.managerName && (
            <div>
              <p className="text-[11px] text-muted-foreground font-medium mb-1">Reporting Manager</p>
              <p className="text-xs font-semibold text-foreground">{user.managerName}</p>
            </div>
          )}
          {user.phone && (
            <div>
              <p className="text-[11px] text-muted-foreground font-medium mb-1">Phone</p>
              <p className="text-xs font-semibold text-foreground">{user.phone}</p>
            </div>
          )}
        </div>

        {/* Edit form */}
        {editing ? (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Full Name</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>Phone</Label>
              <Input inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Role</Label>
                <Combobox
                  options={roleOptions}
                  value={form.role}
                  onChange={chooseRole}
                  loading={roles.isLoading}
                  searchPlaceholder="Search roles…"
                  emptyText="No matching roles."
                />
              </div>
              {isStaff && (
                <div className="space-y-1.5">
                  <Label>Department</Label>
                  <Combobox
                    options={departmentOptions}
                    value={form.departmentId}
                    onChange={(v) => v !== form.departmentId && setForm({ ...form, departmentId: v, designationId: "" })}
                    loading={departments.isLoading}
                    placeholder="Select dept."
                    searchPlaceholder="Search departments…"
                    emptyText="No matching departments."
                  />
                  {fitDepartment && !showAll.department && (
                    <button type="button" className="text-[11px] text-muted-foreground underline cursor-pointer" onClick={() => setShowAll((s) => ({ ...s, department: true }))}>Show all departments</button>
                  )}
                </div>
              )}
            </div>
            {isStaff && (
              <div className="space-y-1.5">
                <Label>Designation</Label>
                <Combobox
                  options={designationOptions}
                  value={form.designationId}
                  onChange={(v) => setForm({ ...form, designationId: v })}
                  loading={designations.isLoading}
                  placeholder={department ? "Select designation" : "Choose department first"}
                  searchPlaceholder="Search designations…"
                  emptyText={department ? "No designations in this department yet." : "Choose the department first."}
                />
                {departmentHasNone && (
                  <p className="text-[11px] text-muted-foreground">{department?.name} has no designations of its own yet, so designations from every department are used.</p>
                )}
                {designationsForRole.length > 0 && designationsForRole.length < designationsInDepartment.length && !showAll.designation && (
                  <button type="button" className="text-[11px] text-muted-foreground underline cursor-pointer" onClick={() => setShowAll((s) => ({ ...s, designation: true }))}>{departmentHasNone ? "Show all designations" : `Show all in ${department?.name}`}</button>
                )}
              </div>
            )}
            {isStaff && (
              <div className="space-y-1.5">
                <Label>Branch</Label>
                <Combobox
                  options={orgUnitOptions}
                  value={form.orgUnitId}
                  onChange={(v) => setForm({ ...form, orgUnitId: v })}
                  loading={orgUnits.isLoading}
                  placeholder="Select branch"
                  searchPlaceholder="Search branches…"
                  emptyText="No matching branches."
                />
              </div>
            )}
            {isStaff && (
              <div className="space-y-1.5">
                <Label>Reporting Manager</Label>
                <Combobox
                  options={managerOptions}
                  value={form.managerId}
                  onChange={(v) => setForm({ ...form, managerId: v })}
                  loading={managersLoading}
                  placeholder="No manager"
                  searchPlaceholder="Search employees…"
                  emptyText="No matching employees."
                />
                {form.orgUnitId && !showAll.manager && managerList.length < (managers?.length ?? 0) && (
                  <button type="button" className="text-[11px] text-muted-foreground underline cursor-pointer" onClick={() => setShowAll((s) => ({ ...s, manager: true }))}>Showing this branch and head office — show everyone</button>
                )}
              </div>
            )}
            <div className="flex gap-3 pt-2">
              <Button variant="ghost" onClick={() => setEditing(false)} className="flex-1">Cancel</Button>
              <Button
                onClick={handleSave}
                disabled={loading}
                className="flex-1 gap-2 cursor-pointer"
                style={{ background: "linear-gradient(135deg, var(--brand-blue), var(--brand-navy))", color: "white", border: "none" }}
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                {loading ? "Saving…" : "Save Changes"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <Button
              onClick={() => { setForm(formFrom(user)); setEditing(true); }}
              variant="ghost"
              className="w-full justify-start gap-2 cursor-pointer"
              style={{ border: "1px solid oklch(0.89 0.015 230)" }}
            >
              <UserCog className="w-4 h-4" style={{ color: "oklch(0.38 0.12 245)" }} />
              Edit User Details
            </Button>

            {/* Status actions */}
            <div
              className="rounded-2xl p-4 space-y-2"
              style={{ border: "1px solid oklch(0.89 0.015 230)" }}
            >
              <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">Account Actions</p>
              {perms.can("users", "edit") && user.status !== "pending" && (
                <button
                  onClick={() => setCredsOpen(true)}
                  className="w-full flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium cursor-pointer transition-all hover:opacity-90"
                  style={{ background: "oklch(0.55 0.15 60 / 10%)", color: "oklch(0.40 0.15 60)", border: "1px solid oklch(0.55 0.15 60 / 22%)" }}
                >
                  <KeyRound className="w-4 h-4" />
                  Change Login ID &amp; Password
                </button>
              )}
              {user.status === "pending" && (
                <button
                  onClick={() =>
                    resendInvite.mutate(user._id, {
                      onSuccess: (result) => toast.success(`Invite re-sent to ${result.email}`),
                      onError: (e) => toast.error("Could not resend invite", { description: toAppError(e).message }),
                    })
                  }
                  disabled={resendInvite.isPending}
                  className="w-full flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium cursor-pointer transition-all hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed"
                  style={{ background: "oklch(0.38 0.12 245 / 10%)", color: "oklch(0.30 0.12 245)", border: "1px solid oklch(0.38 0.12 245 / 20%)" }}
                >
                  <Mail className="w-4 h-4" />
                  {resendInvite.isPending ? "Sending…" : "Resend Invite"}
                </button>
              )}
              {user.status !== "active" && (
                <button
                  onClick={() => handleStatusChange("active")}
                  className="w-full flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium cursor-pointer transition-all hover:opacity-90"
                  style={{ background: "oklch(0.54 0.15 155 / 10%)", color: "oklch(0.42 0.15 155)", border: "1px solid oklch(0.54 0.15 155 / 20%)" }}
                >
                  <ToggleRight className="w-4 h-4" />
                  Activate Account
                </button>
              )}
              {user.status === "active" && (
                <button
                  onClick={() => handleStatusChange("inactive")}
                  className="w-full flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium cursor-pointer transition-all hover:opacity-90"
                  style={{ background: "oklch(0.60 0.04 240 / 10%)", color: "oklch(0.45 0.04 240)", border: "1px solid oklch(0.60 0.04 240 / 20%)" }}
                >
                  <ToggleLeft className="w-4 h-4" />
                  Deactivate Account
                </button>
              )}
              {user.status !== "suspended" && (
                <button
                  onClick={() => handleStatusChange("suspended")}
                  className="w-full flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium cursor-pointer transition-all hover:opacity-90"
                  style={{ background: "oklch(0.62 0.20 25 / 8%)", color: "oklch(0.50 0.20 25)", border: "1px solid oklch(0.62 0.20 25 / 20%)" }}
                >
                  <ShieldOff className="w-4 h-4" />
                  Suspend Account
                </button>
              )}
            </div>

            {!isSelf && perms.allow("users.delete", "users.edit") && (
              <button
                onClick={() => setConfirmDelete(true)}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium cursor-pointer transition-all hover:opacity-90"
                style={{ background: "oklch(0.62 0.20 25 / 8%)", color: "oklch(0.50 0.20 25)", border: "1px solid oklch(0.62 0.20 25 / 20%)" }}
              >
                <Trash2 className="w-4 h-4" />
                Delete User
              </button>
            )}
          </div>
        )}
        {credsOpen && <CredentialsDialog open onClose={() => setCredsOpen(false)} userId={user._id} name={user.name ?? user.email ?? "this user"} currentEmail={user.email ?? null} />}
      </SheetContent>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {user.name ?? "this user"}?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes their account from every list and picker. Their past activity (leads worked,
              tasks completed, audit history) is kept, not erased — this cannot be undone from the UI.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="cursor-pointer bg-danger text-white hover:bg-danger/90"
              onClick={() =>
                deleteUser.mutate(user._id, {
                  onSuccess: () => {
                    toast.success("User deleted");
                    setConfirmDelete(false);
                    onUpdated();
                    onClose();
                  },
                  onError: (e) => toast.error("Could not delete user", { description: toAppError(e).message }),
                })
              }
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Sheet>
  );
}
