/**
 * Create User.
 *
 * Previously sent a request shape that could never have succeeded: the
 * deployed `admin-create-user` Edge Function requires camelCase
 * `roleCode`/`departmentCode`/`designationCode`/`orgUnitCode`/`employeeCode`
 * (all mandatory — confirmed by reading its source), and this dialog sent
 * `full_name`/`role_codes: string[]`/`department_code`, with no designation,
 * org unit or employee code field at all. Every real submission would have
 * 400'd on the function's own field-presence check before it ever touched
 * role/department resolution — confirmed live by calling the deployed
 * function directly with both shapes.
 *
 * The role/department/designation lists were also invented
 * (`admin, manager, employee, finance, accounts, bank` — none of which are
 * real `roles.code` values; the real catalog has ~54). Replaced with real
 * queries (`data/org.ts`) through the searchable `<Combobox>`, since a plain
 * `<Select>` with 54 roles is exactly the "100+ items sliding" problem this
 * was built to fix.
 */
import { useMemo, useState } from "react";
import { useCreateUser } from "@/data/users.ts";
import { useActiveRoles, useDepartments, useDesignations, useOrgUnits } from "@/data/org.ts";
import { useManagers } from "@/data/users.ts";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Combobox, type ComboboxOption } from "@/components/ui/combobox.tsx";
import { toast } from "sonner";
import { toAppError } from "@/lib/errors.ts";
import { UserPlus, Loader2 } from "lucide-react";

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
};

export default function CreateUserDialog({ open, onClose, onCreated }: Props) {
  const roles = useActiveRoles();
  const departments = useDepartments();
  const designations = useDesignations();
  const orgUnits = useOrgUnits();
  const { data: managers } = useManagers();
  const createUser = useCreateUser();

  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    employeeCode: "",
    roleCode: "",
    departmentCode: "",
    designationCode: "",
    orgUnitCode: "",
    managerId: "",
  });
  const [loading, setLoading] = useState(false);

  function reset() {
    setForm({
      name: "", email: "", phone: "", employeeCode: "",
      roleCode: "", departmentCode: "", designationCode: "", orgUnitCode: "", managerId: "",
    });
  }

  const roleOptions: ComboboxOption[] = useMemo(
    () =>
      (roles.data ?? []).map((r) => ({
        value: r.code,
        label: r.name,
        hint: r.scope_level,
      })),
    [roles.data],
  );

  const departmentOptions: ComboboxOption[] = useMemo(
    () => (departments.data ?? []).map((d) => ({ value: d.code, label: d.name })),
    [departments.data],
  );

  // Designations belong to a department, but a role can span departments
  // (an Accounts Executive isn't necessarily in the Accounts *department* in
  // every branch), so this filters by the selected department when one is
  // picked, and otherwise shows all of them rather than blocking selection.
  const designationOptions: ComboboxOption[] = useMemo(() => {
    const selectedDept = departments.data?.find((d) => d.code === form.departmentCode);
    const list = selectedDept
      ? (designations.data ?? []).filter((d) => d.department_id === selectedDept.id)
      : (designations.data ?? []);
    return list.map((d) => ({ value: d.code, label: d.name }));
  }, [designations.data, departments.data, form.departmentCode]);

  const orgUnitOptions: ComboboxOption[] = useMemo(
    () =>
      (orgUnits.data ?? []).map((u) => ({ value: u.code, label: u.name, hint: u.unit_type })),
    [orgUnits.data],
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (
      !form.name || !form.email || !form.roleCode || !form.departmentCode ||
      !form.designationCode || !form.orgUnitCode || !form.employeeCode
    ) {
      toast.error("All fields except phone and reporting manager are required.");
      return;
    }

    setLoading(true);
    try {
      const result = await createUser.mutateAsync({
        fullName: form.name,
        email: form.email,
        phone: form.phone || undefined,
        roleCode: form.roleCode,
        departmentCode: form.departmentCode,
        designationCode: form.designationCode,
        orgUnitCode: form.orgUnitCode,
        employeeCode: form.employeeCode,
        reportingManagerEmployeeId: form.managerId || undefined,
      });
      toast.success(`Account provisioned for ${form.name}. Invite sent to ${result.email}.`);
      reset();
      onCreated();
      onClose();
    } catch (err) {
      toast.error("Failed to create user", {
        description: toAppError(err).message,
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) { reset(); onClose(); } }}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-3 mb-1">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center"
              style={{ background: "oklch(0.38 0.12 245 / 10%)" }}
            >
              <UserPlus className="w-5 h-5" style={{ color: "oklch(0.38 0.12 245)" }} />
            </div>
            <div>
              <DialogTitle>Create Internal User</DialogTitle>
              <DialogDescription>
                Provision an account for internal operational staff.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 mt-2">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Full Name *</Label>
              <Input
                placeholder="John Smith"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Phone</Label>
              <Input
                placeholder="9876543210"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Work Email *</Label>
            <Input
              type="email"
              placeholder="john.smith@borofirst.in"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
            <p className="text-[11px] text-muted-foreground">
              An invite is sent to this address; the account activates when they accept it.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label>Employee Code *</Label>
            <Input
              placeholder="EMP-1042"
              value={form.employeeCode}
              onChange={(e) => setForm({ ...form, employeeCode: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Role *</Label>
              <Combobox
                options={roleOptions}
                value={form.roleCode}
                onChange={(v) => setForm({ ...form, roleCode: v })}
                placeholder="Select role"
                searchPlaceholder="Search roles…"
                loading={roles.isLoading}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Department *</Label>
              <Combobox
                options={departmentOptions}
                value={form.departmentCode}
                onChange={(v) => setForm({ ...form, departmentCode: v, designationCode: "" })}
                placeholder="Select department"
                searchPlaceholder="Search departments…"
                loading={departments.isLoading}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Designation *</Label>
              <Combobox
                options={designationOptions}
                value={form.designationCode}
                onChange={(v) => setForm({ ...form, designationCode: v })}
                placeholder="Select designation"
                searchPlaceholder="Search designations…"
                loading={designations.isLoading}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Org Unit *</Label>
              <Combobox
                options={orgUnitOptions}
                value={form.orgUnitCode}
                onChange={(v) => setForm({ ...form, orgUnitCode: v })}
                placeholder="Select branch/unit"
                searchPlaceholder="Search org units…"
                loading={orgUnits.isLoading}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Reporting Manager</Label>
            <Combobox
              options={(managers ?? []).map((m) => ({
                value: m.id,
                label: m.name,
                hint: m.department ?? undefined,
              }))}
              value={form.managerId}
              onChange={(v) => setForm({ ...form, managerId: v })}
              placeholder="No manager assigned"
              searchPlaceholder="Search employees…"
            />
          </div>

          {/* Info box */}
          <div
            className="rounded-xl p-4 text-sm"
            style={{
              background: "oklch(0.38 0.12 245 / 6%)",
              border: "1px solid oklch(0.38 0.12 245 / 15%)",
            }}
          >
            <p className="font-semibold text-foreground mb-1">How it works</p>
            <p className="text-muted-foreground text-xs leading-relaxed">
              An email invite is sent immediately. The account is <strong>Pending</strong> until
              they accept it and sign in for the first time, at which point it activates with the
              role and access level assigned here.
            </p>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button
              type="submit"
              disabled={loading}
              className="gap-2 cursor-pointer"
              style={{
                background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.28 0.12 250))",
                color: "white",
                border: "none",
              }}
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
              {loading ? "Creating…" : "Create User"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
