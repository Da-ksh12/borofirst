/**
 * New Branch — writes a real `org_units` row (`unit_type = 'branch'`).
 * Mirrors `CreateRoleDialog.tsx`'s structure for a consistent admin-master
 * creation pattern across the app.
 *
 * District/city cascade from the selected state, same real, database-backed
 * pickers used everywhere else — but districts/cities are only seeded for
 * Madhya Pradesh today, so any other state shows an honest "not available
 * yet" note instead of a dropdown that looks populated but silently has
 * nothing in it.
 */
import { useEffect, useState } from "react";
import { Building2 } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import { Combobox } from "@/components/ui/combobox.tsx";
import { FormModal, FormFooter, FormError, Field } from "@/components/ui/form-modal.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { useCreateBranch, useBranchParentOptions } from "@/data/branches.ts";
import { useStates } from "@/data/geography.ts";
import { DistrictSelect, CitySelect } from "@/components/PlaceSelect.tsx";
import { useManagers } from "@/data/users.ts";
import { validateBranchFields, type BranchFieldErrors } from "@/lib/branch-validation.ts";

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated?: (id: string) => void;
};

const EMPTY_FORM = {
  code: "", name: "", parentId: "", address: "",
  stateId: "", districtId: "", cityId: "", pincode: "",
  phone: "", email: "", headEmployeeId: "",
};


export default function CreateBranchDialog({ open, onClose, onCreated }: Props) {
  const create = useCreateBranch();
  const parents = useBranchParentOptions();
  const states = useStates();
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<BranchFieldErrors>({});

  const { data: managers } = useManagers();

  // A district/city only makes sense under the state it was picked for —
  // changing the state (or clearing it) invalidates whatever was chosen
  // below it rather than silently keeping a mismatched selection.
  useEffect(() => {
    setForm((f) => (f.districtId || f.cityId ? { ...f, districtId: "", cityId: "" } : f));
  }, [form.stateId]);
  useEffect(() => {
    setForm((f) => (f.cityId ? { ...f, cityId: "" } : f));
  }, [form.districtId]);

  const set = (patch: Partial<typeof EMPTY_FORM>) => {
    setForm((f) => ({ ...f, ...patch }));
    // Clear the message for any field being edited so it doesn't linger.
    setFieldErrors((e) => {
      const next = { ...e };
      for (const k of Object.keys(patch)) delete next[k as keyof BranchFieldErrors];
      return next;
    });
  };

  const handleClose = () => { setForm(EMPTY_FORM); setError(null); setFieldErrors({}); onClose(); };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const { clean, errors } = validateBranchFields(form);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setError("Please fix the highlighted fields.");
      return;
    }
    try {
      const id = await create.mutateAsync({
        code: clean.code,
        name: clean.name,
        parent_id: form.parentId,
        address: clean.address,
        state_id: form.stateId || null,
        district_id: form.districtId || null,
        city_id: form.cityId || null,
        pincode: clean.pincode,
        phone: clean.phone,
        email: clean.email,
        head_employee_id: form.headEmployeeId || null,
      });
      notify.success(`Branch "${clean.name}" created`);
      onCreated?.(id);
      handleClose();
    } catch (err) {
      setError(toAppError(err).message);
    }
  };

  return (
    <FormModal open={open} onClose={handleClose} busy={create.isPending} title="New Branch" subtitle="Add a branch under a zone, region or area" icon={Building2}>
      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {error && <FormError>{error}</FormError>}

        <div className="grid grid-cols-2 gap-3">
          <Field label="Code" required error={fieldErrors.code} hint="Letters, numbers, - or _. Saved in capitals.">
            <Input value={form.code} onChange={(e) => set({ code: e.target.value })} placeholder="INDR01" autoComplete="off" className="h-9 font-mono text-sm uppercase" aria-invalid={!!fieldErrors.code} />
          </Field>
          <Field label="Name" required error={fieldErrors.name}>
            <Input value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="Indore Main Branch" autoComplete="off" className="h-9 text-sm" aria-invalid={!!fieldErrors.name} />
          </Field>
        </div>

        <Field label="Reports to" required error={fieldErrors.parentId}>
          <Select value={form.parentId} onValueChange={(v) => set({ parentId: v })}>
            <SelectTrigger className="h-9 w-full text-sm" aria-invalid={!!fieldErrors.parentId}>
              <SelectValue placeholder={parents.isLoading ? "Loading…" : "Zone / region / area"} />
            </SelectTrigger>
            <SelectContent>
              {(parents.data ?? []).map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name} <span className="text-muted-foreground">({p.unit_type})</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field label="Branch head" hint={managers && managers.length === 0 ? "No employees to choose from yet." : undefined}>
          <Combobox
            options={(managers ?? []).map((m) => ({ value: m.id, label: m.name, hint: m.department ?? undefined }))}
            value={form.headEmployeeId}
            onChange={(v) => set({ headEmployeeId: v })}
            placeholder="No head assigned yet"
            searchPlaceholder="Search employees…"
          />
        </Field>

        <Field label="Address">
          <Input value={form.address} onChange={(e) => set({ address: e.target.value })} placeholder="Street, area" className="h-9 text-sm" />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="State">
            <Select value={form.stateId} onValueChange={(v) => set({ stateId: v })}>
              <SelectTrigger className="h-9 w-full text-sm"><SelectValue placeholder={states.isLoading ? "Loading…" : "Select state"} /></SelectTrigger>
              <SelectContent className="max-h-64">
                {(states.data ?? []).map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <Field label="PIN code" error={fieldErrors.pincode}>
            <Input value={form.pincode} onChange={(e) => set({ pincode: e.target.value.replace(/\D/g, "").slice(0, 6) })} placeholder="452001" inputMode="numeric" className="h-9 font-mono text-sm" maxLength={6} aria-invalid={!!fieldErrors.pincode} />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="District">
            <DistrictSelect stateId={form.stateId} value={form.districtId} onChange={(v) => set({ districtId: v })} />
          </Field>
          <Field label="City">
            <CitySelect stateId={form.stateId} districtId={form.districtId} value={form.cityId} onChange={(v) => set({ cityId: v })} />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Phone" error={fieldErrors.phone}>
            <Input data-phone-free value={form.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="9876543210 or 0731 2345678" inputMode="tel" className="h-9 text-sm" aria-invalid={!!fieldErrors.phone} />
          </Field>
          <Field label="Email" error={fieldErrors.email}>
            <Input value={form.email} onChange={(e) => set({ email: e.target.value })} type="email" placeholder="branch@borofirst.com" className="h-9 text-sm" aria-invalid={!!fieldErrors.email} />
          </Field>
        </div>

        <FormFooter>
          <Button type="button" variant="outline" onClick={handleClose} className="flex-1 cursor-pointer" disabled={create.isPending}>Cancel</Button>
          <Button type="submit" disabled={create.isPending} className="flex-1 cursor-pointer">
            {create.isPending ? "Creating…" : "Create Branch"}
          </Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}
