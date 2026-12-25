/**
 * Add / edit a bank contact — the "Bank Employee Master": the relationship
 * managers, credit, operations and escalation people at a lender, with the
 * region each one covers (Phase 7 → Lender Master → Relationship Details).
 */
import { useEffect, useState } from "react";
import { UserRound } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Combobox } from "@/components/ui/combobox.tsx";
import { FormModal, FormFooter, FormError, Field } from "@/components/ui/form-modal.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { validateContact, type ContactForm } from "@/lib/lender-validation.ts";
import { useStates } from "@/data/geography.ts";
import { DistrictSelect, CitySelect } from "@/components/PlaceSelect.tsx";
import {
  CONTACT_ROLES, ESCALATION_LEVELS, useLenders, useSaveContact, type LenderContact,
} from "@/data/lenders.ts";

type Props = {
  open: boolean;
  onClose: () => void;
  contact?: LenderContact | null;
  /** Fixes the lender (profile page); omit to let the user choose (directory). */
  lenderId?: string;
};

const blank = (lenderId = ""): ContactForm => ({
  lenderId, role: "", name: "", designation: "", phone: "", email: "", stateId: "", cityId: "", escalation: "", primary: false,
});

export default function ContactFormDialog({ open, onClose, contact, lenderId }: Props) {
  const save = useSaveContact();
  const lenders = useLenders();
  const states = useStates();
  const [districtId, setDistrictId] = useState("");
  const [f, setF] = useState<ContactForm>(blank(lenderId));
  const [errors, setErrors] = useState<Partial<Record<keyof ContactForm, string>>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrors({}); setError(null); setDistrictId("");
    setF(contact ? {
      lenderId: contact.lender_id, role: contact.contact_role, name: contact.full_name, designation: contact.designation ?? "",
      phone: contact.phone ?? "", email: contact.email ?? "", stateId: contact.state_id ?? "", cityId: contact.city_id ?? "",
      escalation: contact.escalation_level?.toString() ?? "", primary: contact.is_primary,
    } : blank(lenderId));
  }, [open, contact, lenderId]);

  const set = (patch: Partial<ContactForm>) => {
    setF((x) => ({ ...x, ...patch }));
    setErrors((e) => { const n = { ...e }; for (const k of Object.keys(patch)) delete n[k as keyof ContactForm]; return n; });
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setError(null);
    const { errors: errs } = validateContact(f);
    setErrors(errs);
    if (Object.keys(errs).length) { setError("Please fix the highlighted fields."); return; }
    try {
      await save.mutateAsync({
        id: contact?.id,
        input: {
          lender_id: f.lenderId, contact_role: f.role, full_name: f.name.trim(), designation: f.designation.trim() || null,
          phone: f.phone.trim() || null, email: f.email.trim().toLowerCase() || null,
          state_id: f.stateId || null, city_id: f.cityId || null,
          escalation_level: f.escalation ? Number(f.escalation) : null, is_primary: f.primary,
        },
      });
      notify.success(contact ? "Contact updated" : `${f.name.trim()} added`);
      onClose();
    } catch (e) {
      setError(toAppError(e).message);
    }
  };

  return (
    <FormModal
      open={open} onClose={onClose} busy={save.isPending} icon={UserRound}
      title={contact ? "Edit bank contact" : "Add bank contact"}
      subtitle="Relationship managers, credit, operations and escalation people"
    >
      <form onSubmit={(e) => void submit(e)} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {error && <FormError>{error}</FormError>}

        {!lenderId && (
          <Field label="Bank / lender" required error={errors.lenderId}>
            <Combobox
              options={(lenders.data ?? []).map((l) => ({ value: l.id, label: l.name, hint: l.code }))}
              value={f.lenderId} onChange={(v) => set({ lenderId: v })} loading={lenders.isLoading}
              placeholder="Select the bank" searchPlaceholder="Search banks…" emptyText="No lenders yet — add one in the Bank Master first."
            />
          </Field>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Role" required error={errors.role}>
            <Select value={f.role} onValueChange={(v) => set({ role: v })}>
              <SelectTrigger className="h-9 w-full text-sm" aria-invalid={!!errors.role}><SelectValue placeholder="Select role" /></SelectTrigger>
              <SelectContent>{CONTACT_ROLES.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Escalation level" hint="1 = first call, 5 = top escalation">
            <Select value={f.escalation || "none"} onValueChange={(v) => set({ escalation: v === "none" ? "" : v })}>
              <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Not part of the escalation ladder</SelectItem>
                {ESCALATION_LEVELS.map((l) => <SelectItem key={l.value} value={String(l.value)}>{l.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Full name" required error={errors.name}>
            <Input value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Amit Verma" autoComplete="off" className="h-9 text-sm" aria-invalid={!!errors.name} />
          </Field>
          <Field label="Designation">
            <Input value={f.designation} onChange={(e) => set({ designation: e.target.value })} placeholder="Regional Sales Manager" autoComplete="off" className="h-9 text-sm" />
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Phone" error={errors.phone}>
            <Input value={f.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="98260 11122" inputMode="tel" className="h-9 text-sm" aria-invalid={!!errors.phone} />
          </Field>
          <Field label="Email" error={errors.email}>
            <Input type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} placeholder="amit.verma@bank.com" className="h-9 text-sm" aria-invalid={!!errors.email} />
          </Field>
        </div>

        <fieldset className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
          <legend className="px-1 text-xs font-semibold text-muted-foreground">Region this person covers (optional)</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="State">
              <Select value={f.stateId || "any"} onValueChange={(v) => { set({ stateId: v === "any" ? "" : v, cityId: "" }); setDistrictId(""); }}>
                <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
                <SelectContent className="max-h-64">
                  <SelectItem value="any">All states</SelectItem>
                  {(states.data ?? []).map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field label="District">
              <DistrictSelect stateId={f.stateId} value={districtId} allLabel="All districts" onChange={(v) => { setDistrictId(v); set({ cityId: "" }); }} />
            </Field>
            <Field label="City">
              <CitySelect stateId={f.stateId} districtId={districtId} value={f.cityId} allLabel="All cities" onChange={(v) => set({ cityId: v })} />
            </Field>
          </div>
        </fieldset>

        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm">
          <span>
            <span className="font-medium">Primary contact for this role</span>
            <span className="block text-xs text-muted-foreground">Shown first; any earlier primary for the same role is replaced.</span>
          </span>
          <Switch checked={f.primary} onCheckedChange={(v) => set({ primary: v })} />
        </label>

        <FormFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending} className="flex-1 cursor-pointer">Cancel</Button>
          <Button type="submit" disabled={save.isPending} className="flex-1 cursor-pointer">{save.isPending ? "Saving…" : contact ? "Save changes" : "Add contact"}</Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}
