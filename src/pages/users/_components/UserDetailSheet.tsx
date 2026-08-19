import { useState } from "react";
import { useManagers, useSetUserStatus, useUpdateUserDetails } from "@/data/users.ts";
import { useActiveRoles, useDepartments } from "@/data/org.ts";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription,
} from "@/components/ui/sheet.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Combobox, type ComboboxOption } from "@/components/ui/combobox.tsx";
import { toast } from "sonner";
import { toAppError } from "@/lib/errors.ts";
import { Save, Loader2, UserCog, ToggleLeft, ToggleRight, ShieldOff, Clock } from "lucide-react";
import { format } from "date-fns";

type UserRow = {
  _id: string;
  name?: string;
  email?: string;
  phone?: string;
  role?: string;
  status?: string;
  department?: string;
  departmentId?: string | null;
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
  const roles = useActiveRoles();
  const departments = useDepartments();
  const { data: managers, isLoading: managersLoading } = useManagers();
  const updateUser = useUpdateUserDetails();
  const setStatus = useSetUserStatus();

  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({
    name: user?.name ?? "",
    phone: user?.phone ?? "",
    role: user?.role ?? "customer",
    departmentId: user?.departmentId ?? "",
    managerId: user?.managerId ?? NONE_MANAGER,
  });

  if (!user) return null;

  const isStaff = !NON_STAFF_ROLES.has(user.role ?? "");
  const statusConfig = STATUS_COLORS[user.status ?? "active"] ?? STATUS_COLORS.active;

  const roleOptions: ComboboxOption[] = (roles.data ?? [])
    .filter((r) => callerRole === "super_admin" || r.code !== "super_admin")
    .map((r) => ({ value: r.code, label: r.name, hint: r.scope_level }));

  const departmentOptions: ComboboxOption[] = (departments.data ?? []).map((d) => ({
    value: d.id,
    label: d.name,
  }));

  const managerOptions: ComboboxOption[] = [
    { value: NONE_MANAGER, label: "No manager assigned" },
    ...(managers ?? []).map((m) => ({ value: m.id, label: m.name, hint: m.department ?? undefined })),
  ];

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
      <SheetContent className="w-full sm:max-w-lg overflow-y-auto">
        <SheetHeader className="mb-6">
          <div className="flex items-center gap-3">
            <div
              className="w-14 h-14 rounded-2xl flex items-center justify-center text-xl font-black text-white shrink-0"
              style={{ background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.28 0.12 250))" }}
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
              className="text-xs font-bold px-3 py-1 rounded-full capitalize"
              style={{ background: "oklch(0.38 0.12 245 / 8%)", color: "oklch(0.38 0.12 245)" }}
            >
              {user.role ?? "customer"}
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
          {user.managerName && (
            <div className="col-span-2">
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
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Role</Label>
                <Combobox
                  options={roleOptions}
                  value={form.role}
                  onChange={(v) => setForm({ ...form, role: v })}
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
                    onChange={(v) => setForm({ ...form, departmentId: v })}
                    loading={departments.isLoading}
                    placeholder="Select dept."
                    searchPlaceholder="Search departments…"
                    emptyText="No matching departments."
                  />
                </div>
              )}
            </div>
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
              </div>
            )}
            <div className="flex gap-3 pt-2">
              <Button variant="ghost" onClick={() => setEditing(false)} className="flex-1">Cancel</Button>
              <Button
                onClick={handleSave}
                disabled={loading}
                className="flex-1 gap-2 cursor-pointer"
                style={{ background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.28 0.12 250))", color: "white", border: "none" }}
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                {loading ? "Saving…" : "Save Changes"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <Button
              onClick={() => setEditing(true)}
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
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
