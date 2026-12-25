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
import { useState } from "react";
import { useCreateUser } from "@/data/users.ts";
import { useActiveRoles, useDepartments, useDesignations, useOrgUnits } from "@/data/org.ts";
import { scopeLabel } from "@/data/roles.ts";
import { departmentForRole, designationSlab, designationsNamedLike, managersForUnit, unitsForRole } from "@/lib/org-rules.ts";
import { usePermissions } from "@/hooks/use-iam.ts";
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
import { UserPlus, Loader2, Dices, Copy, Check, CheckCircle2, Eye, EyeOff } from "lucide-react";
import { generateStrongPassword } from "@/lib/password.ts";
import { requireSupabase } from "@/supabase/client.ts";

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
    password: generateStrongPassword(),
    employeeCode: "",
    roleCode: "",
    departmentCode: "",
    designationCode: "",
    orgUnitCode: "",
    managerId: "",
  });
  // Each pick list is narrowed to what fits; these switch a list back to everything.
  const [showAll, setShowAll] = useState({ department: false, designation: false, manager: false });
  const perms = usePermissions();
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [copied, setCopied] = useState(false);
  const [created, setCreated] = useState<{ name: string; email: string; password: string } | null>(null);

  function reset() {
    setForm({
      name: "", email: "", phone: "", password: generateStrongPassword(), employeeCode: "",
      roleCode: "", departmentCode: "", designationCode: "", orgUnitCode: "", managerId: "",
    });
    setShowAll({ department: false, designation: false, manager: false });
    setCreated(null);
    setCopied(false);
  }

  const allDepartments = departments.data ?? [];
  const allDesignations = designations.data ?? [];
  const allUnits = orgUnits.data ?? [];
  const role = roles.data?.find((r) => r.code === form.roleCode) ?? null;
  const fitDepartment = role ? departmentForRole(role, allDesignations, allDepartments) : null;
  const department = allDepartments.find((d) => d.code === form.departmentCode) ?? null;

  const roleOptions: ComboboxOption[] = (roles.data ?? [])
    .filter((r) => perms.isSuperAdmin || r.code !== "super_admin")
    .map((r) => ({
      value: r.code,
      label: r.name,
      hint: `Sees: ${scopeLabel(r.scope_level)}${r.role_permissions?.[0]?.count === 0 ? " · no permissions ticked yet" : ""}`,
    }));

  const departmentList = fitDepartment && !showAll.department ? [fitDepartment] : allDepartments;
  const departmentOptions: ComboboxOption[] = departmentList.map((d) => ({ value: d.code, label: d.name }));

  const ownDesignations = department ? allDesignations.filter((d) => d.department_id === department.id) : [];
  // A department with no designations of its own yet (for instance a newly made one) offers all of them, so a person
  // can still be created; they can be moved into the department later in Master Data.
  const departmentHasNone = !!department && ownDesignations.length === 0;
  const designationsInDepartment = departmentHasNone ? allDesignations : ownDesignations;
  const designationsForRole = role ? designationsNamedLike(role, designationsInDepartment) : [];
  const designationList = showAll.designation || designationsForRole.length === 0 ? designationsInDepartment : designationsForRole;
  const designationOptions: ComboboxOption[] = designationList.map((d) => ({ value: d.code, label: d.name, hint: designationSlab(d) || undefined }));

  const unitList = unitsForRole(role, allUnits);
  const orgUnitOptions: ComboboxOption[] = unitList.map((u) => ({ value: u.code, label: u.name, hint: u.unit_type }));

  const unit = allUnits.find((u) => u.code === form.orgUnitCode) ?? null;
  const managerList = showAll.manager ? managers ?? [] : managersForUnit(managers ?? [], unit?.id, allUnits);
  const managerOptions: ComboboxOption[] = managerList.map((m) => ({
    value: m.id,
    label: m.name,
    hint: [m.designation, m.unitName].filter(Boolean).join(" · ") || undefined,
  }));

  /** Choosing a role fills the department and designation that go with it, and drops choices that no longer fit. */
  function chooseRole(code: string) {
    const next = roles.data?.find((r) => r.code === code) ?? null;
    const dept = next ? departmentForRole(next, allDesignations, allDepartments) : null;
    const own = dept ? allDesignations.filter((d) => d.department_id === dept.id) : [];
    const desig = next && dept ? designationsNamedLike(next, own.length ? own : allDesignations)[0] : undefined;
    setShowAll({ department: false, designation: false, manager: false });
    setForm((f) => ({
      ...f,
      roleCode: code,
      departmentCode: dept?.code ?? "",
      designationCode: desig?.code ?? "",
      orgUnitCode: unitsForRole(next, allUnits).some((u) => u.code === f.orgUnitCode) ? f.orgUnitCode : "",
    }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (
      !form.name || !form.email || !form.roleCode || !form.departmentCode || !form.designationCode ||
      !form.orgUnitCode || !form.employeeCode
    ) {
      toast.error("All fields except phone and reporting manager are required.");
      return;
    }
    if (form.password.length < 8) {
      toast.error("Password must be at least 8 characters.");
      return;
    }

    setLoading(true);
    try {
      const result = await createUser.mutateAsync({
        fullName: form.name,
        email: form.email,
        phone: form.phone || undefined,
        password: form.password,
        roleCode: form.roleCode,
        departmentCode: form.departmentCode,
        designationCode: form.designationCode,
        orgUnitCode: form.orgUnitCode,
        employeeCode: form.employeeCode,
        reportingManagerEmployeeId: form.managerId || undefined,
      });
      // Supabase never shows this password again after this response — the
      // dialog stays open on a credentials screen instead of a toast, which
      // disappears long before an admin can actually copy anything from it.
      setCreated({ name: form.name, email: result.email, password: form.password });
      onCreated();
    } catch (err) {
      const e = toAppError(err);
      toast.error("Failed to create user", {
        description: e.message,
        // A sign-in the server has ended cannot be repaired from here: offer the one thing that fixes it.
        ...(e.code === "UNAUTHENTICATED"
          ? { duration: 15000, action: { label: "Sign in again", onClick: () => void requireSupabase().auth.signOut() } }
          : {}),
      });
    } finally {
      setLoading(false);
    }
  }

  async function copyCredentials() {
    if (!created) return;
    await navigator.clipboard.writeText(`Email: ${created.email}\nPassword: ${created.password}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (created) {
    return (
      <Dialog open={open} onOpenChange={(v) => { if (!v) { reset(); onClose(); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-3 mb-1">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: "oklch(0.54 0.15 155 / 10%)" }}>
                <CheckCircle2 className="w-5 h-5" style={{ color: "oklch(0.42 0.15 155)" }} />
              </div>
              <div>
                <DialogTitle>Account created</DialogTitle>
                <DialogDescription>Share these credentials with {created.name} directly.</DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-3">
            <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-2 font-mono text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground text-xs font-sans">Email</span>
                <span>{created.email}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground text-xs font-sans">Password</span>
                <span>{created.password}</span>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Supabase will not show this password again after you close this dialog. Copy it now — they can sign in immediately and change it themselves from Settings whenever they like.
            </p>
            <Button type="button" variant="outline" className="w-full gap-2 cursor-pointer" onClick={copyCredentials}>
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? "Copied" : "Copy email & password"}
            </Button>
          </div>

          <div className="flex justify-end pt-2">
            <Button type="button" onClick={() => { reset(); onClose(); }} className="cursor-pointer">
              Done
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    );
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
                inputMode="tel" value={form.phone}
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
          </div>

          <div className="space-y-1.5">
            <Label>Password *</Label>
            <div className="flex gap-2">
              <Input
                type={showPassword ? "text" : "password"}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="font-mono"
              />
              <Button type="button" variant="outline" size="icon" title={showPassword ? "Hide" : "Show"} onClick={() => setShowPassword((v) => !v)} className="cursor-pointer shrink-0">
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </Button>
              <Button type="button" variant="outline" size="icon" title="Generate a new password" onClick={() => setForm({ ...form, password: generateStrongPassword() })} className="cursor-pointer shrink-0">
                <Dices className="w-4 h-4" />
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              The account activates immediately with this password — give it to them directly. They can change it themselves afterwards.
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

          <div className="space-y-1.5">
            <Label>Role *</Label>
            <Combobox
              options={roleOptions}
              value={form.roleCode}
              onChange={chooseRole}
              placeholder="Select role first"
              searchPlaceholder="Search roles…"
              loading={roles.isLoading}
            />
            <p className="text-[11px] text-muted-foreground">Choose the role first: department, designation and branch then show only what fits it.</p>
            {role && (
              <p className="rounded-md border border-border bg-muted/40 px-2.5 py-1.5 text-[11px] leading-snug text-muted-foreground" data-testid="onboarding-form-hint">
                <strong className="text-foreground">Form for this role: </strong>
                {["nsm", "zsm", "rsm"].includes(role.code)
                  ? "partners joining as this role fill the NSM / RSM Partner Application Form (My Application), reviewed under Partner Verification & Approval."
                  : role.code === "bsm"
                    ? "partners joining as this role fill the Branch Sales Manager Partner Application Form (My Application), reviewed under Partner Verification & Approval."
                    : "new staff fill the Employee Application & Personal Information form in Recruitment & Hiring before this account is created."}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Department *</Label>
              <Combobox
                options={departmentOptions}
                value={form.departmentCode}
                onChange={(v) => v !== form.departmentCode && setForm({ ...form, departmentCode: v, designationCode: "" })}
                placeholder="Select department"
                searchPlaceholder="Search departments…"
                loading={departments.isLoading}
              />
              {fitDepartment && !showAll.department && (
                <button type="button" className="text-[11px] text-muted-foreground underline cursor-pointer" onClick={() => setShowAll((s) => ({ ...s, department: true }))}>Show all departments</button>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Designation *</Label>
              <Combobox
                options={designationOptions}
                value={form.designationCode}
                onChange={(v) => setForm({ ...form, designationCode: v })}
                placeholder={department ? "Select designation" : "Choose department first"}
                searchPlaceholder="Search designations…"
                emptyText={department ? "No designations in this department yet — add them in Master Data." : "Choose the department first."}
                loading={designations.isLoading}
              />
              {!designations.isLoading && allDesignations.length === 0 ? (
                <p role="alert" className="text-[11px] text-danger">There are no designations yet. Add them first in Department &amp; Reporting Structure → Designations (with their salary slab), then create the user.</p>
              ) : departmentHasNone && (
                <p className="text-[11px] text-muted-foreground">{department?.name} has no designations of its own yet, so designations from every department are used.</p>
              )}
              {designationsForRole.length > 0 && designationsForRole.length < designationsInDepartment.length && !showAll.designation && (
                <button type="button" className="text-[11px] text-muted-foreground underline cursor-pointer" onClick={() => setShowAll((s) => ({ ...s, designation: true }))}>{departmentHasNone ? "Show all designations" : `Show all in ${department?.name}`}</button>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Branch *</Label>
            <Combobox
              options={orgUnitOptions}
              value={form.orgUnitCode}
              onChange={(v) => setForm({ ...form, orgUnitCode: v, managerId: "" })}
              placeholder="Select branch"
              searchPlaceholder="Search branches…"
              loading={orgUnits.isLoading}
            />
          </div>

          <div className="space-y-1.5">
            <Label>Reporting Manager</Label>
            <Combobox
              options={managerOptions}
              value={form.managerId}
              onChange={(v) => setForm({ ...form, managerId: v })}
              placeholder="No manager assigned"
              searchPlaceholder="Search employees…"
              emptyText="Nobody from this branch or head office."
            />
            {unit && !showAll.manager && managerList.length < (managers?.length ?? 0) && (
              <button type="button" className="text-[11px] text-muted-foreground underline cursor-pointer" onClick={() => setShowAll((s) => ({ ...s, manager: true }))}>Showing this branch and head office — show everyone</button>
            )}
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
              The account is created and <strong>active</strong> immediately with the password set
              above and the role and access level assigned here — no email or invite link needed.
              You'll get a screen to copy the credentials right after this.
            </p>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button
              type="submit"
              disabled={loading}
              className="gap-2 cursor-pointer"
              style={{
                background: "linear-gradient(135deg, var(--brand-blue), var(--brand-navy))",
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
