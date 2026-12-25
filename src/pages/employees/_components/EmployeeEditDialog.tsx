/**
 * Edit one section of an employee's record — personal & contact, employment, or
 * statutory identifiers. One section at a time keeps each form short and keeps
 * the audit trail meaningful ("HR changed employment details").
 */
import { useEffect, useMemo, useState } from "react";
import { UserPen, Briefcase, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Combobox } from "@/components/ui/combobox.tsx";
import { FormModal, FormFooter, FormError, Field } from "@/components/ui/form-modal.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import {
  validatePersonal, validateEmployment, validateStatutory,
  type PersonalForm, type EmploymentForm, type StatutoryForm,
} from "@/lib/employee-validation.ts";
import { useDepartments, useDesignations, useOrgUnits } from "@/data/org.ts";
import { useManagers } from "@/data/users.ts";
import {
  EMPLOYEE_STATUSES, EMPLOYMENT_TYPES, GENDERS, MARITAL, useUpdateEmployee, useReportingLine,
  type EmployeeDetail, type EmployeeStatus,
} from "@/data/employees.ts";

export type Section = "personal" | "employment" | "statutory";
type Props = { open: boolean; onClose: () => void; employee: EmployeeDetail; section: Section };

const META: Record<Section, { title: string; subtitle: string; icon: typeof UserPen }> = {
  personal: { title: "Personal & contact", subtitle: "Date of birth, emergency contact and addresses", icon: UserPen },
  employment: { title: "Employment details", subtitle: "Department, designation, branch, manager, dates and status", icon: Briefcase },
  statutory: { title: "Statutory identifiers", subtitle: "PAN, Aadhaar (last 4), UAN and ESIC", icon: ShieldCheck },
};

const SENTINEL = "__none";

export default function EmployeeEditDialog({ open, onClose, employee: e, section }: Props) {
  const update = useUpdateEmployee();
  const departments = useDepartments();
  const designations = useDesignations();
  const orgUnits = useOrgUnits();
  const managers = useManagers();
  const line = useReportingLine(e.id);

  const [p, setP] = useState<PersonalForm>({ dob: "", gender: "", marital: "", personalEmail: "", emergencyName: "", emergencyPhone: "", currentAddress: "", permanentAddress: "" });
  const [m, setM] = useState<EmploymentForm>({ departmentId: "", designationId: "", orgUnitId: "", managerId: "", type: "permanent", status: "joined", joinedOn: "", probationEnd: "", confirmedOn: "", exitDate: "" });
  const [s, setS] = useState<StatutoryForm>({ pan: "", aadhaar4: "", uan: "", esic: "" });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrors({}); setError(null);
    setP({
      dob: e.date_of_birth ?? "", gender: e.gender ?? "", marital: e.marital_status ?? "", personalEmail: e.personal_email ?? "",
      emergencyName: e.emergency_contact_name ?? "", emergencyPhone: e.emergency_contact_phone ?? "",
      currentAddress: e.current_address ?? "", permanentAddress: e.permanent_address ?? "",
    });
    setM({
      departmentId: e.department_id ?? "", designationId: e.designation_id ?? "", orgUnitId: e.org_unit_id ?? "",
      managerId: e.reporting_manager_id ?? "", type: e.employment_type ?? "permanent", status: e.status,
      joinedOn: e.joined_on ?? "", probationEnd: e.probation_end_date ?? "", confirmedOn: e.confirmed_on ?? "", exitDate: e.exit_date ?? "",
    });
    setS({ pan: e.pan ?? "", aadhaar4: e.aadhaar_last4 ?? "", uan: e.uan ?? "", esic: e.esic_number ?? "" });
  }, [open, e]);

  const clear = (k: string) => setErrors((x) => ({ ...x, [k]: undefined }));
  const sp = (patch: Partial<PersonalForm>) => { setP((x) => ({ ...x, ...patch })); Object.keys(patch).forEach(clear); };
  const sm = (patch: Partial<EmploymentForm>) => { setM((x) => ({ ...x, ...patch })); Object.keys(patch).forEach(clear); };
  const ss = (patch: Partial<StatutoryForm>) => { setS((x) => ({ ...x, ...patch })); Object.keys(patch).forEach(clear); };

  const subordinates = useMemo(() => new Set((line.data?.below ?? []).map((x) => x.employee_id)), [line.data]);
  const managerOptions = useMemo(
    () => (managers.data ?? []).filter((x) => x.id !== e.id && !subordinates.has(x.id)).map((x) => ({ value: x.id, label: x.name, hint: x.department ?? undefined })),
    [managers.data, e.id, subordinates],
  );
  const designationOptions = useMemo(
    () => (designations.data ?? []).filter((d) => !m.departmentId || d.department_id === m.departmentId),
    [designations.data, m.departmentId],
  );

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setError(null);
    let patch: Parameters<typeof update.mutateAsync>[0]["patch"] = {};
    let errs: Record<string, string | undefined> = {};
    if (section === "personal") {
      errs = validatePersonal(p).errors;
      patch = {
        date_of_birth: p.dob || null, gender: p.gender || null, marital_status: p.marital || null,
        personal_email: p.personalEmail.trim().toLowerCase() || null,
        emergency_contact_name: p.emergencyName.trim() || null,
        emergency_contact_phone: p.emergencyPhone.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "") || null,
        current_address: p.currentAddress.trim() || null, permanent_address: p.permanentAddress.trim() || null,
      };
    } else if (section === "employment") {
      errs = validateEmployment(m, e.status).errors;
      patch = {
        department_id: m.departmentId || null, designation_id: m.designationId || null, org_unit_id: m.orgUnitId || null,
        reporting_manager_id: m.managerId || null, employment_type: m.type, status: m.status as EmployeeStatus,
        joined_on: m.joinedOn || null, probation_end_date: m.probationEnd || null, confirmed_on: m.confirmedOn || null, exit_date: m.exitDate || null,
      };
    } else {
      const v = validateStatutory(s);
      errs = v.errors;
      patch = { pan: v.clean.pan, aadhaar_last4: s.aadhaar4.trim() || null, uan: s.uan.trim() || null, esic_number: s.esic.trim() || null };
    }
    setErrors(errs);
    if (Object.values(errs).some(Boolean)) { setError("Please fix the highlighted fields."); return; }
    try {
      await update.mutateAsync({ id: e.id, patch });
      notify.success(`${META[section].title} saved`);
      onClose();
    } catch (err) {
      setError(toAppError(err).message);
    }
  };

  const { title, subtitle, icon } = META[section];

  return (
    <FormModal open={open} onClose={onClose} busy={update.isPending} size="lg" icon={icon} title={title} subtitle={`${e.full_name} · ${subtitle}`}>
      <form onSubmit={(ev) => void submit(ev)} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {error && <FormError>{error}</FormError>}

        {section === "personal" && (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Date of birth" error={errors.dob}>
                <Input type="date" value={p.dob} onChange={(x) => sp({ dob: x.target.value })} className="h-9 text-sm" aria-invalid={!!errors.dob} />
              </Field>
              <Field label="Gender">
                <Select value={p.gender || SENTINEL} onValueChange={(v) => sp({ gender: v === SENTINEL ? "" : v })}>
                  <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value={SENTINEL}>Not recorded</SelectItem>{GENDERS.map((g) => <SelectItem key={g.value} value={g.value}>{g.label}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field label="Marital status">
                <Select value={p.marital || SENTINEL} onValueChange={(v) => sp({ marital: v === SENTINEL ? "" : v })}>
                  <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value={SENTINEL}>Not recorded</SelectItem>{MARITAL.map((g) => <SelectItem key={g.value} value={g.value}>{g.label}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
            </div>
            <Field label="Personal email" error={errors.personalEmail} hint="Used for letters and the final settlement, not for sign-in">
              <Input type="email" value={p.personalEmail} onChange={(x) => sp({ personalEmail: x.target.value })} placeholder="name@gmail.com" className="h-9 text-sm" aria-invalid={!!errors.personalEmail} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Emergency contact — name & relationship" error={errors.emergencyName}>
                <Input value={p.emergencyName} onChange={(x) => sp({ emergencyName: x.target.value })} placeholder="Suresh Rao (father)" className="h-9 text-sm" aria-invalid={!!errors.emergencyName} />
              </Field>
              <Field label="Emergency contact — phone" error={errors.emergencyPhone}>
                <Input value={p.emergencyPhone} onChange={(x) => sp({ emergencyPhone: x.target.value })} placeholder="98110 00002" inputMode="tel" className="h-9 text-sm" aria-invalid={!!errors.emergencyPhone} />
              </Field>
            </div>
            <Field label="Current address">
              <Textarea value={p.currentAddress} onChange={(x) => sp({ currentAddress: x.target.value })} className="min-h-16 text-sm" placeholder="House / street, area, city, PIN" />
            </Field>
            <Field label="Permanent address" hint="Leave empty if it is the same as the current address">
              <Textarea value={p.permanentAddress} onChange={(x) => sp({ permanentAddress: x.target.value })} className="min-h-16 text-sm" />
            </Field>
          </>
        )}

        {section === "employment" && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Department" required error={errors.departmentId}>
                <Select value={m.departmentId || SENTINEL} onValueChange={(v) => sm({ departmentId: v === SENTINEL ? "" : v, designationId: "" })}>
                  <SelectTrigger className="h-9 w-full text-sm" aria-invalid={!!errors.departmentId}><SelectValue /></SelectTrigger>
                  <SelectContent className="max-h-64"><SelectItem value={SENTINEL}>Select department</SelectItem>{(departments.data ?? []).map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field label="Designation" hint={m.departmentId && designationOptions.length === 0 ? "No designations in this department yet" : undefined}>
                <Select value={m.designationId || SENTINEL} onValueChange={(v) => sm({ designationId: v === SENTINEL ? "" : v })}>
                  <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent className="max-h-64"><SelectItem value={SENTINEL}>Not set</SelectItem>{designationOptions.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field label="Branch">
                <Select value={m.orgUnitId || SENTINEL} onValueChange={(v) => sm({ orgUnitId: v === SENTINEL ? "" : v })}>
                  <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent className="max-h-64"><SelectItem value={SENTINEL}>Not set</SelectItem>{(orgUnits.data ?? []).map((o) => <SelectItem key={o.id} value={o.id}>{o.name} ({o.unit_type})</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field label="Reporting manager" hint="People who already report to this employee are not offered">
                <Combobox options={managerOptions} value={m.managerId} onChange={(v) => sm({ managerId: v })} loading={managers.isLoading} placeholder="No manager" searchPlaceholder="Search employees…" />
              </Field>
              <Field label="Employment type">
                <Select value={m.type} onValueChange={(v) => sm({ type: v })}>
                  <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>{EMPLOYMENT_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field label="Status">
                <Select value={m.status} onValueChange={(v) => sm({ status: v })}>
                  <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>{EMPLOYEE_STATUSES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
            </div>
            <fieldset className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
              <legend className="px-1 text-xs font-semibold text-muted-foreground">Dates</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Date of joining"><Input type="date" value={m.joinedOn} onChange={(x) => sm({ joinedOn: x.target.value })} className="h-9 text-sm" /></Field>
                <Field label="Probation ends" error={errors.probationEnd}><Input type="date" value={m.probationEnd} onChange={(x) => sm({ probationEnd: x.target.value })} className="h-9 text-sm" aria-invalid={!!errors.probationEnd} /></Field>
                <Field label="Confirmed on" error={errors.confirmedOn}><Input type="date" value={m.confirmedOn} onChange={(x) => sm({ confirmedOn: x.target.value })} className="h-9 text-sm" aria-invalid={!!errors.confirmedOn} /></Field>
                <Field label="Last working day" error={errors.exitDate} hint="Only for people who have left or are serving notice"><Input type="date" value={m.exitDate} onChange={(x) => sm({ exitDate: x.target.value })} className="h-9 text-sm" aria-invalid={!!errors.exitDate} /></Field>
              </div>
            </fieldset>
            <p className="text-xs text-muted-foreground">Changing the reporting manager rebuilds this person's reporting line automatically, and everything they can see in the app follows it.</p>
          </>
        )}

        {section === "statutory" && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="PAN" error={errors.pan} hint="Saved in capitals">
                <Input value={s.pan} onChange={(x) => ss({ pan: x.target.value })} maxLength={10} placeholder="ABCDE1234F" autoComplete="off" className="h-9 font-mono text-sm uppercase" aria-invalid={!!errors.pan} />
              </Field>
              <Field label="Aadhaar — last 4 digits" error={errors.aadhaar4} hint="Only the last four digits are stored">
                <Input value={s.aadhaar4} onChange={(x) => ss({ aadhaar4: x.target.value.replace(/\D/g, "").slice(0, 4) })} inputMode="numeric" maxLength={4} placeholder="1234" autoComplete="off" className="h-9 font-mono text-sm" aria-invalid={!!errors.aadhaar4} />
              </Field>
              <Field label="UAN (PF)" error={errors.uan}>
                <Input value={s.uan} onChange={(x) => ss({ uan: x.target.value.replace(/\D/g, "").slice(0, 12) })} inputMode="numeric" placeholder="12 digits" autoComplete="off" className="h-9 font-mono text-sm" aria-invalid={!!errors.uan} />
              </Field>
              <Field label="ESIC number" error={errors.esic} hint="Where applicable">
                <Input value={s.esic} onChange={(x) => ss({ esic: x.target.value.replace(/\D/g, "").slice(0, 17) })} inputMode="numeric" autoComplete="off" className="h-9 font-mono text-sm" aria-invalid={!!errors.esic} />
              </Field>
            </div>
            <p className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
              Never store a full Aadhaar number here. The scanned Aadhaar and PAN go in the employee's documents, which have their own access controls.
            </p>
          </>
        )}

        <FormFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={update.isPending} className="flex-1 cursor-pointer">Cancel</Button>
          <Button type="submit" disabled={update.isPending} className="flex-1 cursor-pointer">{update.isPending ? "Saving…" : "Save changes"}</Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}
