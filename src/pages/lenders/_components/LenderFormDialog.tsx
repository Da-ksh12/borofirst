/**
 * New / edit bank or lender. One dialog for both, so the rules cannot drift.
 * Fields follow Phase 7 → Lender Master → Basic Details, plus the empanelment
 * and agreement dates the database already stores.
 */
import { useEffect, useState } from "react";
import { Landmark } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { FormModal, FormFooter, FormError, Field } from "@/components/ui/form-modal.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { validateLender, type LenderForm } from "@/lib/lender-validation.ts";
import { LENDER_TYPES, useCreateLender, useUpdateLender, type Lender, type LenderType } from "@/data/lenders.ts";

type Props = {
  open: boolean;
  onClose: () => void;
  /** Set to edit; omit to create. */
  lender?: Pick<Lender, "id" | "code" | "name" | "legal_name" | "lender_type" | "website" | "login_portal_url" |
    "is_empanelled" | "empanelled_on" | "agreement_valid_till" | "default_payout_cycle_days"> | null;
  onSaved?: (id: string) => void;
};

const blank: LenderForm = {
  code: "", name: "", legalName: "", type: "bank", website: "", portal: "",
  empanelled: false, empanelledOn: "", agreementTill: "", payoutDays: "",
};

const today = () => new Date().toISOString().slice(0, 10);

export default function LenderFormDialog({ open, onClose, lender, onSaved }: Props) {
  const create = useCreateLender();
  const update = useUpdateLender();
  const [f, setF] = useState<LenderForm>(blank);
  const [errors, setErrors] = useState<Partial<Record<keyof LenderForm, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const busy = create.isPending || update.isPending;

  useEffect(() => {
    if (!open) return;
    setErrors({}); setError(null);
    setF(lender ? {
      code: lender.code, name: lender.name, legalName: lender.legal_name ?? "", type: lender.lender_type,
      website: lender.website ?? "", portal: lender.login_portal_url ?? "",
      empanelled: lender.is_empanelled, empanelledOn: lender.empanelled_on ?? "", agreementTill: lender.agreement_valid_till ?? "",
      payoutDays: lender.default_payout_cycle_days?.toString() ?? "",
    } : blank);
  }, [open, lender]);

  const set = (patch: Partial<LenderForm>) => {
    setF((x) => ({ ...x, ...patch }));
    setErrors((e) => { const n = { ...e }; for (const k of Object.keys(patch)) delete n[k as keyof LenderForm]; return n; });
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setError(null);
    const { errors: errs, clean } = validateLender(f);
    setErrors(errs);
    if (Object.keys(errs).length) { setError("Please fix the highlighted fields."); return; }
    const input = {
      ...clean,
      lender_type: f.type as LenderType,
      is_empanelled: f.empanelled,
      empanelled_on: f.empanelled ? f.empanelledOn || today() : f.empanelledOn || null,
      agreement_valid_till: f.agreementTill || null,
    };
    try {
      if (lender) {
        await update.mutateAsync({ id: lender.id, patch: input });
        notify.success(`${clean.name} updated`);
        onSaved?.(lender.id);
      } else {
        const id = await create.mutateAsync(input);
        notify.success(`${clean.name} added to the Bank Master`, "Now add its contacts, products and cities it serves.");
        onSaved?.(id);
      }
      onClose();
    } catch (e) {
      setError(toAppError(e).message);
    }
  };

  return (
    <FormModal
      open={open} onClose={onClose} busy={busy} size="lg" icon={Landmark}
      title={lender ? "Edit bank / lender" : "New bank / lender"}
      subtitle={lender ? lender.code : "Add a bank, HFC, NBFC or insurer Borofirst works with"}
    >
      <form onSubmit={(e) => void submit(e)} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {error && <FormError>{error}</FormError>}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Lender code" required error={errors.code} hint="Short and unique. Saved in capitals.">
            <Input value={f.code} onChange={(e) => set({ code: e.target.value })} placeholder="HDFC" autoComplete="off"
              className="h-9 font-mono text-sm uppercase" aria-invalid={!!errors.code} />
          </Field>
          <Field label="Type" required>
            <Select value={f.type} onValueChange={(v) => set({ type: v })}>
              <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>{LENDER_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Display name" required error={errors.name}>
            <Input value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="HDFC Bank" autoComplete="off"
              className="h-9 text-sm" aria-invalid={!!errors.name} />
          </Field>
          <Field label="Legal name" hint="As written on the DSA agreement">
            <Input value={f.legalName} onChange={(e) => set({ legalName: e.target.value })} placeholder="HDFC Bank Limited" autoComplete="off" className="h-9 text-sm" />
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Website" error={errors.website}>
            <Input value={f.website} onChange={(e) => set({ website: e.target.value })} placeholder="www.hdfc.com" inputMode="url" className="h-9 text-sm" aria-invalid={!!errors.website} />
          </Field>
          <Field label="Login portal" error={errors.portal} hint="Where the banking team logs applications in">
            <Input value={f.portal} onChange={(e) => set({ portal: e.target.value })} placeholder="https://partner.hdfc.com" inputMode="url" className="h-9 text-sm" aria-invalid={!!errors.portal} />
          </Field>
        </div>

        <fieldset className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
          <legend className="px-1 text-xs font-semibold text-muted-foreground">DSA agreement &amp; payout</legend>
          <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">
            <span>
              <span className="font-medium">Empanelled with Borofirst</span>
              <span className="block text-xs text-muted-foreground">Turn on once the DSA agreement is signed and portal access is live.</span>
            </span>
            <Switch checked={f.empanelled} onCheckedChange={(v) => set({ empanelled: v, empanelledOn: v && !f.empanelledOn ? today() : f.empanelledOn })} />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Empanelled on" required={f.empanelled} error={errors.empanelledOn}>
              <Input type="date" value={f.empanelledOn} onChange={(e) => set({ empanelledOn: e.target.value })} className="h-9 text-sm" aria-invalid={!!errors.empanelledOn} />
            </Field>
            <Field label="Agreement valid till" error={errors.agreementTill}>
              <Input type="date" value={f.agreementTill} onChange={(e) => set({ agreementTill: e.target.value })} className="h-9 text-sm" aria-invalid={!!errors.agreementTill} />
            </Field>
            <Field label="Payout cycle (days)" error={errors.payoutDays} hint="Days the lender takes to pay">
              <Input value={f.payoutDays} onChange={(e) => set({ payoutDays: e.target.value })} placeholder="30" inputMode="numeric" className="h-9 text-sm" aria-invalid={!!errors.payoutDays} />
            </Field>
          </div>
        </fieldset>

        <FormFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy} className="flex-1 cursor-pointer">Cancel</Button>
          <Button type="submit" disabled={busy} className="flex-1 cursor-pointer">
            {busy ? "Saving…" : lender ? "Save changes" : "Add to Bank Master"}
          </Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}
