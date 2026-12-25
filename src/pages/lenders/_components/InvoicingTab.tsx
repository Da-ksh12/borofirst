/**
 * Invoicing tab of a bank: how invoices to THIS bank are made.
 *   - Billing offices by state — the GST state code, the bank's GSTIN there and the address.
 *   - Defaults — GST rate, SAC, due days, reverse charge, the name printed as the lender /
 *     business unit, Borofirst's partner code with the bank, and a standing note.
 * The new-invoice screen fills itself from these, and the preview below shows what the
 * Recipient block and the tax type will be.
 */
import { useEffect, useState } from "react";
import { FileText, MapPin, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Field, FormError } from "@/components/ui/form-modal.tsx";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { num } from "@/lib/lender-validation.ts";
import { placeLabel, stateCodeOf, useBillingSettings, BILLING_DEFAULTS } from "@/data/invoices.ts";
import {
  pickBillingOffice, useBillingAddresses, useLenderInvoiceSettings, useRemoveBillingAddress, useSaveBillingAddress,
  useSaveInvoiceSettings, type BillingAddress,
} from "@/data/lender-invoicing.ts";
import type { Lender } from "@/data/lenders.ts";
import BillingOfficeDialog from "./BillingOfficeDialog.tsx";
import { StatChip } from "./shared.tsx";

type LenderLike = Pick<Lender, "id" | "name" | "legal_name">;
const stateName = (code: string) => placeLabel(code).replace(/ \(\d+\)$/, "") || code;

export default function InvoicingTab({ lender, canWrite }: { lender: LenderLike; canWrite: boolean }) {
  const settings = useLenderInvoiceSettings(lender.id);
  const offices = useBillingAddresses(lender.id);
  const company = useBillingSettings();
  const saveSettings = useSaveInvoiceSettings();
  const saveOffice = useSaveBillingAddress();
  const removeOffice = useRemoveBillingAddress();

  const [gstRate, setGstRate] = useState("");
  const [sac, setSac] = useState("");
  const [dueDays, setDueDays] = useState("");
  const [reverse, setReverse] = useState(false);
  const [unit, setUnit] = useState("");
  const [partnerCode, setPartnerCode] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Partial<Record<"gstRate" | "sac" | "dueDays", string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<BillingAddress | null>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<BillingAddress | null>(null);

  const s = settings.data;
  useEffect(() => {
    setGstRate(s?.gst_rate == null ? "" : String(s.gst_rate)); setSac(s?.sac_code ?? ""); setDueDays(s?.due_days == null ? "" : String(s.due_days));
    setReverse(s?.reverse_charge ?? false); setUnit(s?.business_unit ?? ""); setPartnerCode(s?.partner_code ?? ""); setNote(s?.invoice_note ?? "");
    setErrors({}); setError(null);
  }, [s, lender.id]);

  const needsUpdate = (settings.error as { needsUpdate?: boolean } | null)?.needsUpdate || (offices.error as { needsUpdate?: boolean } | null)?.needsUpdate;
  const defaultOffice = pickBillingOffice(offices.data);
  const list = offices.data ?? [];

  const save = async () => {
    setError(null);
    const e: typeof errors = {};
    const rate = num(gstRate), days = num(dueDays);
    if (Number.isNaN(rate) || (rate !== null && (rate < 0 || rate > 40))) e.gstRate = "GST rate must be between 0 and 40";
    if (sac.trim() && !/^\d{4,8}$/.test(sac.trim())) e.sac = "A SAC / HSN code is 4 to 8 digits";
    if (Number.isNaN(days) || (days !== null && (!Number.isInteger(days) || days < 0 || days > 365))) e.dueDays = "Whole days between 0 and 365";
    setErrors(e);
    if (Object.keys(e).length) { setError("Please fix the highlighted fields."); return; }
    try {
      await saveSettings.mutateAsync({
        lender_id: lender.id, gst_rate: rate, sac_code: sac.trim() || null, due_days: days, reverse_charge: reverse,
        business_unit: unit.trim() || null, partner_code: partnerCode.trim() || null, invoice_note: note.trim() || null,
      });
      notify.success("Invoice format saved");
    } catch (err) {
      setError(toAppError(err).message);
    }
  };

  const makeDefault = (o: BillingAddress) => saveOffice.mutate(
    { id: o.id, input: { lender_id: o.lender_id, state_code: o.state_code, label: o.label, gstin: o.gstin, address: o.address, is_default: true, is_active: true } },
    { onSuccess: () => notify.success(`${stateName(o.state_code)} is now the default office`), onError: (err) => notify.error(err, "Could not change the default") },
  );

  if (needsUpdate) {
    return (
      <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
        Invoicing for each bank is switched on by the database update <strong className="text-foreground">release/16-BANK-INVOICING-AND-SLABS.sql</strong>.
        Run it once in Supabase and this tab will open.
      </p>
    );
  }

  // What the invoice will look like, from what is set here.
  const ourCode = stateCodeOf(company.data?.gstin);
  const theirCode = defaultOffice?.state_code ?? "";
  const tax = !ourCode || !theirCode ? null : ourCode !== theirCode ? "IGST" : "CGST + SGST";
  const pan = defaultOffice?.gstin && /^\d{2}[A-Z]{5}\d{4}[A-Z]/.test(defaultOffice.gstin) ? defaultOffice.gstin.slice(2, 12) : "";
  const rateShown = num(gstRate) ?? company.data?.gstRate ?? BILLING_DEFAULTS.gstRate;

  return (
    <div className="space-y-5">
      <section aria-label="Billing offices" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold"><MapPin className="size-4 text-primary" /> Billing offices by state</h3>
            <p className="text-xs text-muted-foreground">A bank has a GSTIN and an address in each state. The state decides CGST + SGST or IGST on the invoice.</p>
          </div>
          {canWrite && <Button size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => setAdding(true)}><Plus className="size-3.5" /> Add billing office</Button>}
        </div>
        {offices.isLoading ? <Skeleton className="h-24 w-full" /> : list.length === 0 ? (
          <EmptyState variant="first-run" size="sm" title="No billing office yet"
            description="Add the state, GSTIN and address of the bank's office that receives invoices. New invoices to this bank then fill these in by themselves."
            action={canWrite ? { label: "Add the first office", onClick: () => setAdding(true), icon: Plus } : undefined} />
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {list.map((o) => (
              <li key={o.id} className="rounded-xl border border-border bg-card p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{stateName(o.state_code)} <span className="font-mono text-xs font-normal text-muted-foreground">GST code {o.state_code}</span></p>
                    {o.label && <p className="text-xs text-muted-foreground">{o.label}</p>}
                  </div>
                  {o.is_default && <StatChip tone="success">Default</StatChip>}
                </div>
                <p className="mt-2 text-xs"><span className="text-muted-foreground">GSTIN </span><span className="font-mono">{o.gstin ?? "not recorded"}</span></p>
                <p className="mt-1 whitespace-pre-line text-xs text-muted-foreground">{o.address}</p>
                {canWrite && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <Button size="sm" variant="outline" className="h-7 gap-1 text-xs cursor-pointer" onClick={() => setEditing(o)}><Pencil className="size-3" /> Edit</Button>
                    {!o.is_default && <Button size="sm" variant="outline" className="h-7 gap-1 text-xs cursor-pointer" disabled={saveOffice.isPending} onClick={() => makeDefault(o)}><Star className="size-3" /> Make default</Button>}
                    <Button size="sm" variant="outline" className="h-7 gap-1 text-xs cursor-pointer text-danger hover:text-danger" onClick={() => setRemoving(o)}><Trash2 className="size-3" /> Remove</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Invoice format" className="space-y-3 rounded-xl border border-border bg-card p-4">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold"><FileText className="size-4 text-primary" /> Invoice format for {lender.name}</h3>
          <p className="text-xs text-muted-foreground">Leave a box empty to use the company default from Invoices → Billing details.</p>
        </div>
        {error && <FormError>{error}</FormError>}
        {settings.isLoading ? <Skeleton className="h-32 w-full" /> : (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Name printed as lender / business unit" hint={`Default: ${lender.name}`} className="sm:col-span-2">
              <Input value={unit} onChange={(e) => setUnit(e.target.value)} disabled={!canWrite} placeholder={lender.name} className="h-9 text-sm" aria-label="Name printed as lender or business unit" />
            </Field>
            <Field label="Our partner code with this bank" hint="The code this bank gave Borofirst">
              <Input value={partnerCode} onChange={(e) => setPartnerCode(e.target.value)} disabled={!canWrite} className="h-9 text-sm" aria-label="Our partner code with this bank" />
            </Field>
            <Field label="GST rate (%)" error={errors.gstRate} hint={`Default: ${company.data?.gstRate ?? BILLING_DEFAULTS.gstRate}%`}>
              <Input value={gstRate} onChange={(e) => setGstRate(e.target.value)} disabled={!canWrite} inputMode="decimal" className="h-9 text-sm" aria-label="GST rate" aria-invalid={!!errors.gstRate} />
            </Field>
            <Field label="HSN / SAC code" error={errors.sac} hint={`Default: ${company.data?.sac ?? BILLING_DEFAULTS.sac}`}>
              <Input value={sac} onChange={(e) => setSac(e.target.value.replace(/\D/g, "").slice(0, 8))} disabled={!canWrite} inputMode="numeric" className="h-9 text-sm" aria-label="HSN or SAC code" aria-invalid={!!errors.sac} />
            </Field>
            <Field label="Payment due (days)" error={errors.dueDays} hint={`Default: ${company.data?.dueDays ?? BILLING_DEFAULTS.dueDays} days`}>
              <Input value={dueDays} onChange={(e) => setDueDays(e.target.value.replace(/\D/g, "").slice(0, 3))} disabled={!canWrite} inputMode="numeric" className="h-9 text-sm" aria-label="Payment due days" aria-invalid={!!errors.dueDays} />
            </Field>
            <label className="flex cursor-pointer items-center justify-between gap-3 self-start rounded-lg border border-border p-3 text-sm sm:col-span-3">
              <span><span className="font-medium">Reverse charge applicable</span><span className="block text-xs text-muted-foreground">Ticked on new invoices to this bank unless changed on the invoice.</span></span>
              <Switch checked={reverse} onCheckedChange={setReverse} disabled={!canWrite} aria-label="Reverse charge applicable" />
            </label>
            <Field label="Standing note on every invoice" hint="Printed under Payment terms & notes" className="sm:col-span-3">
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} disabled={!canWrite} className="min-h-16 text-sm" aria-label="Standing note on every invoice" />
            </Field>
          </div>
        )}
        {canWrite && <div className="flex justify-end"><Button size="sm" className="cursor-pointer" disabled={saveSettings.isPending || settings.isLoading} onClick={() => void save()}>{saveSettings.isPending ? "Saving…" : "Save invoice format"}</Button></div>}
      </section>

      <section aria-label="Preview" className="rounded-xl border border-border bg-muted/30 p-4">
        <h3 className="mb-2 text-sm font-semibold">How a new invoice to this bank will start</h3>
        {!defaultOffice ? <p className="text-xs text-muted-foreground">Add a billing office to see the recipient details.</p> : (
          <dl className="grid gap-x-8 gap-y-1.5 text-xs sm:grid-cols-2">
            <Row k="Recipient / lender" v={lender.legal_name || lender.name} />
            <Row k="Lender / business unit" v={unit.trim() || lender.name} />
            <Row k="GSTIN" v={defaultOffice.gstin ?? "not recorded"} />
            <Row k="PAN (from the GSTIN)" v={pan || "—"} />
            <Row k="Place of supply" v={placeLabel(defaultOffice.state_code) || "—"} />
            <Row k="Tax type" v={tax ? `${tax} at ${rateShown}%${tax === "IGST" ? ` (Borofirst is in ${stateName(ourCode)}; the bank's office is in ${stateName(theirCode)})` : ` (both in ${stateName(ourCode)})`}` : "Set Borofirst's GSTIN in Invoices → Billing details to see this"} />
            <Row k="Partner code" v={partnerCode.trim() || "—"} />
            <Row k="Payment due" v={`${num(dueDays) ?? company.data?.dueDays ?? BILLING_DEFAULTS.dueDays} days`} />
            <div className="sm:col-span-2"><dt className="inline text-muted-foreground">Address: </dt><dd className="inline whitespace-pre-line">{defaultOffice.address}</dd></div>
          </dl>
        )}
      </section>

      <BillingOfficeDialog open={adding || !!editing} onClose={() => { setAdding(false); setEditing(null); }} lenderId={lender.id} office={editing} isFirst={list.length === 0} />

      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove the {removing ? stateName(removing.state_code) : ""} office?</AlertDialogTitle>
            <AlertDialogDescription>Invoices already made keep the GSTIN and address they were made with. New invoices will no longer offer this office.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer">Cancel</AlertDialogCancel>
            <AlertDialogAction className="cursor-pointer bg-danger text-white hover:bg-danger/90"
              onClick={() => removing && removeOffice.mutate(removing.id, { onSuccess: () => { notify.success("Billing office removed"); setRemoving(null); }, onError: (e) => notify.error(e, "Could not remove the office") })}>
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

const Row = ({ k, v }: { k: string; v: string }) => <div><dt className="inline text-muted-foreground">{k}: </dt><dd className="inline font-medium">{v}</dd></div>;
