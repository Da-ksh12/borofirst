import { useState } from "react";
import { useManagers, useSetUserStatus, useUpdateUserDetails } from "@/data/users.ts";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription,
} from "@/components/ui/sheet.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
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
  managerId?: string;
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

const ALL_ROLES = [
  { value: "super_admin", label: "Super Admin" },
  { value: "admin",       label: "Admin" },
  { value: "manager",     label: "Manager" },
  { value: "employee",    label: "Employee" },
  { value: "finance",     label: "Finance" },
  { value: "accounts",    label: "Accounts" },
  { value: "bank",        label: "Bank" },
  { value: "partner",     label: "Partner" },
  { value: "customer",    label: "Customer" },
];

const DEPARTMENTS = [
  "Operations", "Finance", "Sales", "Technology", "Compliance",
  "Human Resources", "Risk & Audit", "Banking", "Customer Experience",
];

const STATUS_COLORS: Record<string, { bg: string; color: string; label: string }> = {
  active:    { bg: "oklch(0.54 0.15 155 / 10%)", color: "oklch(0.42 0.15 155)", label: "Active" },
  pending:   { bg: "oklch(0.55 0.18 30 / 10%)",  color: "oklch(0.45 0.18 30)",  label: "Pending" },
  inactive:  { bg: "oklch(0.60 0.04 240 / 10%)", color: "oklch(0.45 0.04 240)", label: "Inactive" },
  suspended: { bg: "oklch(0.62 0.20 25 / 10%)",  color: "oklch(0.50 0.20 25)",  label: "Suspended" },
};

export default function UserDetailSheet({ user, onClose, onUpdated, callerRole }: Props) {
  const { data: managers } = useManagers();
  const updateUser = useUpdateUserDetails();
  const setStatus = useSetUserStatus();

  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({
    name: user?.name ?? "",
    phone: user?.phone ?? "",
    role: user?.role ?? "customer",
    department: user?.department ?? "",
    managerId: "",
  });

  if (!user) return null;

  const statusConfig = STATUS_COLORS[user.status ?? "active"] ?? STATUS_COLORS.active;

  async function handleSave() {
    if (!user) return;
    setLoading(true);
    try {
      // Department and reporting manager live on `employees`, not `users`,
      // and moving someone between departments has org-chart consequences
      // (closure tables, queue routing) that belong in an HR flow rather than
      // this sheet. Name, phone and role only.
      await updateUser.mutateAsync({
        userId: user._id,
        full_name: form.name || undefined,
        phone: form.phone || undefined,
        roleCode: form.role || undefined,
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
                <Select value={form.role} onValueChange={(v) => setForm({ ...form, role: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {ALL_ROLES.filter((r) => callerRole === "super_admin" || r.value !== "super_admin").map((r) => (
                      <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Department</Label>
                <Select value={form.department} onValueChange={(v) => setForm({ ...form, department: v })}>
                  <SelectTrigger><SelectValue placeholder="Select dept." /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {DEPARTMENTS.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Reporting Manager</Label>
              <Select
                value={form.managerId}
                onValueChange={(v) => setForm({ ...form, managerId: v === "none" ? "" : v })}
              >
                <SelectTrigger><SelectValue placeholder="No manager" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No manager assigned</SelectItem>
                  {managers?.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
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
