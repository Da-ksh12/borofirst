/**
 * Add / edit one billing office of a bank: the state (its GST state code), the GSTIN the bank
 * holds in that state and the address invoices are sent to. A bank usually has one GSTIN per
 * state, and the state decides whether an invoice carries CGST + SGST or IGST.
 */
import { useEffect, useMemo, useState } from "react";
import { Building2 } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Combobox } from "@/components/ui/combobox.tsx";
import { FormModal, FormFooter, FormError, Field } from "@/components/ui/form-modal.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { GST_STATES, placeLabel } from "@/data/invoices.ts";
import { useSaveBillingAddress, type BillingAddress } from "@/data/lender-invoicing.ts";

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$/;

type Props = { open: boolean; onClose: () => void; lenderId: string; office?: BillingAddress | null; isFirst: boolean };

export default function BillingOfficeDialog({ open, onClose, lenderId, office, isFirst }: Props) {
  const save = useSaveBillingAddress();
  const [state, setState] = useState("");
  const [label, setLabel] = useState("");
  const [gstin, setGstin] = useState("");
  const [address, setAddress] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<"state" | "gstin" | "address", string>>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrors({}); setError(null);
    setState(office?.state_code ?? ""); setLabel(office?.label ?? ""); setGstin(office?.gstin ?? "");
    setAddress(office?.address ?? ""); setIsDefault(office?.is_default ?? isFirst);
  }, [open, office, isFirst]);

  const options = useMemo(() => GST_STATES.map((s) => ({ value: s.code, label: s.name, hint: `GST code ${s.code}` })), []);

  const onGstin = (raw: string) => {
    const v = raw.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 15);
    setGstin(v);
    // The first two digits of a GSTIN ARE the state: follow them, unless a state was picked deliberately.
    if (v.length >= 2 && placeLabel(v.slice(0, 2)) && (!state || state !== v.slice(0, 2))) setState(v.slice(0, 2));
    setErrors((e) => ({ ...e, gstin: undefined, state: undefined }));
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setError(null);
    const e: typeof errors = {};
    if (!state) e.state = "Pick the state this office is in";
    const g = gstin.trim();
    if (g && !GSTIN.test(g)) e.gstin = "A GSTIN has 15 characters, like 23AAACH2702H1Z6";
    else if (g && state && g.slice(0, 2) !== state) e.gstin = `This GSTIN belongs to ${placeLabel(g.slice(0, 2)) || "another state"}, not ${placeLabel(state)}. Change the state or the GSTIN.`;
    if (address.trim().length < 5) e.address = "Enter the address invoices are sent to";
    setErrors(e);
    if (Object.keys(e).length) { setError("Please fix the highlighted fields."); return; }
    try {
      await save.mutateAsync({
        id: office?.id,
        input: {
          lender_id: lenderId, state_code: state, label: label.trim() || null, gstin: g || null, address: address.trim(),
          is_default: isDefault, is_active: office?.is_active ?? true,
        },
      });
      notify.success(office ? "Billing office updated" : "Billing office added");
      onClose();
    } catch (err) {
      setError((err as { needsUpdate?: boolean }).needsUpdate ? "Per-bank invoicing needs the database update (release/16-BANK-INVOICING-AND-SLABS.sql)." : toAppError(err).message);
    }
  };

  return (
    <FormModal open={open} onClose={onClose} busy={save.isPending} size="md" icon={Building2}
      title={office ? "Edit billing office" : "Add billing office"} subtitle="The bank's GSTIN and address in one state">
      <form onSubmit={(e) => void submit(e)} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {error && <FormError>{error}</FormError>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="State" required error={errors.state} hint="Its GST state code is used on the invoice">
            <Combobox options={options} value={state} onChange={(v) => { setState(v); setErrors((x) => ({ ...x, state: undefined })); }}
              placeholder="Select the state" searchPlaceholder="Search states…" emptyText="No such state." />
          </Field>
          <Field label="GST state code">
            <Input readOnly value={state ? `${state} — ${placeLabel(state).replace(/ \(\d+\)$/, "")}` : "—"} aria-label="GST state code" className="h-9 bg-muted/40 text-sm" />
          </Field>
          <Field label="Bank's GSTIN in this state" error={errors.gstin} hint="Optional. Typing it picks the state for you." className="sm:col-span-2">
            <Input value={gstin} onChange={(e) => onGstin(e.target.value)} placeholder="23AAACH2702H1Z6" maxLength={15} aria-label="Bank's GSTIN"
              className="h-9 font-mono text-sm uppercase" aria-invalid={!!errors.gstin} />
          </Field>
          <Field label="Office name" hint="Optional — for example 'Bhopal regional office'" className="sm:col-span-2">
            <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Regional office" className="h-9 text-sm" />
          </Field>
          <Field label="Billing address" required error={errors.address} className="sm:col-span-2">
            <Textarea value={address} onChange={(e) => { setAddress(e.target.value); setErrors((x) => ({ ...x, address: undefined })); }}
              placeholder={"Building, street, area\nCity, PIN code"} className="min-h-24 text-sm" aria-invalid={!!errors.address} aria-label="Billing address" />
          </Field>
        </div>
        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm">
          <span><span className="font-medium">Use this office on new invoices</span><span className="block text-xs text-muted-foreground">The new-invoice screen starts with the default office; you can still pick another.</span></span>
          <Switch checked={isDefault} onCheckedChange={setIsDefault} aria-label="Default office" />
        </label>
        <FormFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending} className="flex-1 cursor-pointer">Cancel</Button>
          <Button type="submit" disabled={save.isPending} className="flex-1 cursor-pointer">{save.isPending ? "Saving…" : office ? "Save changes" : "Add office"}</Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}
