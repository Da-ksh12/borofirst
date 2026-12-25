/**
 * New invoice, laid out like the client's tax-invoice template: bank and month
 * first, the disbursed files fill in with their commission, then the references,
 * the GST split (CGST + SGST or IGST) and a draft is saved for approval.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, FileText, Plus, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Combobox } from "@/components/ui/combobox.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Field, FormError } from "@/components/ui/form-modal.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { useLenders } from "@/data/lenders.ts";
import { pickBillingOffice, useBillingAddresses, useLenderInvoiceSettings } from "@/data/lender-invoicing.ts";
import {
  amountInWords, computeTax, createInvoice, day, GST_STATES, inr, placeLabel, stateCodeOf,
  useBillable, useBillingSettings, useInvoices, useTemplateReady, type Billable,
} from "@/data/invoices.ts";
import { NeedsUpdate } from "@/screens/engine.tsx";
import { Panel } from "@/pages/products/_components/parts.tsx";

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const round = (n: number) => Math.round(n * 100) / 100;
const num = (v: string) => (v.trim() === "" ? 0 : Number(v));
const addDays = (isoDate: string, n: number) => { const d = new Date(isoDate + "T00:00:00"); d.setDate(d.getDate() + n); return iso(d); };

type Pick = { on: boolean; rate: string; amount: string; adj: string };
type Extra = { key: number; description: string; ref: string; amount: string; adj: string };
type TaxMode = "auto" | "cgst" | "igst";

const initialPick = (b: Billable): Pick => {
  const rate = b.rate_percent != null ? String(Number(b.rate_percent)) : "";
  const amount = rate ? String(round((b.amount * Number(rate)) / 100)) : b.fixed_amount != null ? String(Number(b.fixed_amount)) : "";
  return { on: true, rate, amount, adj: "" };
};

export default function NewInvoicePage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const lenders = useLenders();
  const invoices = useInvoices();
  const settings = useBillingSettings();
  const ready = useTemplateReady().data === true;

  const [lenderId, setLenderId] = useState("");
  const [officeId, setOfficeId] = useState("");
  const [month, setMonth] = useState(iso(new Date()).slice(0, 7));
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [extras, setExtras] = useState<Extra[]>([]);
  const [invoiceDate, setInvoiceDate] = useState(iso(new Date()));
  const [due, setDue] = useState<string | null>(null);
  const [gstRate, setGstRate] = useState("18");
  const [sac, setSac] = useState("");
  const [billGstin, setBillGstin] = useState("");
  const [billAddress, setBillAddress] = useState("");
  const [place, setPlace] = useState("");
  const [taxMode, setTaxMode] = useState<TaxMode>("auto");
  const [notes, setNotes] = useState("");
  const [unit, setUnit] = useState<string | null>(null);
  const [cycle, setCycle] = useState<string | null>(null);
  const [settlementRef, setSettlementRef] = useState("");
  const [batchRef, setBatchRef] = useState("");
  const [partnerCode, setPartnerCode] = useState("");
  const [reverseCharge, setReverseCharge] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const from = month ? `${month}-01` : "";
  const to = month ? iso(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)) : "";
  const billable = useBillable(lenderId, from, to);
  const lender = lenders.data?.find((l) => l.id === lenderId);
  // The bank's own invoicing set-up (Bank Master → Invoicing). Missing before the database update: then the old defaults apply.
  const bankOffices = useBillingAddresses(lenderId || undefined);
  const bankFormat = useLenderInvoiceSettings(lenderId || undefined).data ?? null;
  const offices = (bankOffices.data ?? []).filter((o) => o.is_active);

  const dueDate = due ?? (invoiceDate ? addDays(invoiceDate, bankFormat?.due_days ?? settings.data?.dueDays ?? 30) : "");
  const businessUnit = unit ?? lender?.name ?? "";
  const payoutCycle = cycle ?? (from ? `${day(from)} to ${day(to)}` : "");

  // Company defaults, then whatever the bank's own invoice format overrides.
  useEffect(() => {
    if (!settings.data) return;
    setGstRate(String(bankFormat?.gst_rate ?? settings.data.gstRate));
    setSac(bankFormat?.sac_code || settings.data.sac);
    setReverseCharge(bankFormat?.reverse_charge ?? false);
    setNotes(bankFormat?.invoice_note ?? "");
    setDue(null);
  }, [settings.data, bankFormat, lenderId]);

  useEffect(() => { setOfficeId(""); }, [lenderId]);

  useEffect(() => {
    if (billable.data) setPicks(Object.fromEntries(billable.data.map((b) => [b.disbursement_id, initialPick(b)])));
  }, [billable.data]);

  // The bank's billing office (Bank Master → Invoicing) fills the tax details; a bank with none set up
  // keeps the old behaviour: the details are remembered from the last invoice raised on it.
  useEffect(() => {
    const last = invoices.data?.find((i) => i.lender_id === lenderId && i.status !== "cancelled");
    const office = offices.find((o) => o.id === officeId) ?? pickBillingOffice(offices);
    if (office) {
      setBillGstin(office.gstin ?? "");
      setBillAddress(office.address);
      setPlace(placeLabel(office.state_code));
    } else {
      setBillGstin(last?.bill_to_gstin ?? "");
      setBillAddress(last?.bill_to_address ?? "");
      setPlace(last?.place_of_supply ?? "");
    }
    setPartnerCode(bankFormat?.partner_code || last?.partner_code || "");
    setUnit(bankFormat?.business_unit || null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lenderId, invoices.data, bankOffices.data, officeId, bankFormat]);

  // The place of supply follows the bank's GSTIN unless someone chose their own.
  useEffect(() => {
    const auto = placeLabel(stateCodeOf(billGstin));
    if (auto) setPlace((p) => (!p || /\(\d{2}\)$/.test(p) ? auto : p));
  }, [billGstin]);

  const ourCode = stateCodeOf(settings.data?.gstin);
  const theirCode = stateCodeOf(place) || stateCodeOf(billGstin);
  const autoInterstate = !!ourCode && !!theirCode && ourCode !== theirCode;
  const interstate = taxMode === "auto" ? autoInterstate : taxMode === "igst";

  const lines = useMemo(() => {
    const files = (billable.data ?? []).filter((b) => picks[b.disbursement_id]?.on).map((b) => {
      const p = picks[b.disbursement_id]!;
      const gross = num(p.amount);
      const adj = ready ? num(p.adj) : 0;
      return {
        description: `DSA commission / loan payout — ${b.product_name ?? "loan"}, ${inr(b.amount)} disbursed on ${day(b.disbursed_on)}`,
        loan_reference: [b.application_number, b.customer_name].filter(Boolean).join(" — "),
        gross, adj, amount: round(gross - adj), application_id: b.application_id, disbursement_id: b.disbursement_id,
      };
    });
    const manual = extras.filter((e) => e.description.trim() || e.amount.trim()).map((e) => {
      const gross = num(e.amount);
      const adj = ready ? num(e.adj) : 0;
      return { description: e.description.trim(), loan_reference: e.ref.trim(), gross, adj, amount: round(gross - adj) };
    });
    return [...files, ...manual];
  }, [billable.data, picks, extras, ready]);

  const taxable = round(lines.reduce((a, l) => a + (Number.isFinite(l.amount) ? l.amount : 0), 0));
  const rate = Number(gstRate) || 0;
  const tax = computeTax(taxable, rate, interstate);

  const save = async () => {
    setError(null);
    if (!lenderId) return setError("Pick the bank you are billing.");
    if (!lines.length) return setError("Tick at least one file, or add a line.");
    if (lines.some((l) => !(l.gross > 0))) return setError("Every line needs a commission amount above zero. Enter a rate or an amount.");
    if (lines.some((l) => l.adj < 0 || l.adj >= l.gross)) return setError("A discount / adjustment must be zero or more, and less than the commission on that line.");
    if (lines.some((l) => !l.description)) return setError("Every line needs a description.");
    if (!invoiceDate) return setError("Enter the invoice date.");
    if (dueDate && dueDate < invoiceDate) return setError("The due date can't be before the invoice date.");
    if (!Number.isFinite(rate) || rate < 0 || rate > 40) return setError("GST rate must be between 0 and 40.");
    setBusy(true);
    try {
      const id = await createInvoice({
        lenderId, invoiceDate, dueDate, from, to, placeOfSupply: place, interstate, gstRate: rate, sac, notes, billGstin, billAddress,
        lines: lines.map((l) => ({
          description: l.description, amount: l.amount, application_id: (l as { application_id?: string }).application_id, disbursement_id: (l as { disbursement_id?: string }).disbursement_id,
          ...(ready ? { gross_amount: l.gross, adjustment: l.adj, loan_reference: l.loan_reference } : {}),
        })),
        ...(ready ? { refs: { business_unit: businessUnit, payout_cycle: payoutCycle, settlement_ref: settlementRef, batch_ref: batchRef, partner_code: partnerCode, reverse_charge: reverseCharge } } : {}),
      });
      await qc.invalidateQueries({ queryKey: ["invoices"] });
      notify.success("Draft saved. Check it, then approve.");
      void navigate(`/invoices/${id}`);
    } catch (e) {
      setError((e as { needsUpdate?: boolean }).needsUpdate ? "Invoicing needs the database update in release/8-NEW-SCREENS.sql." : toAppError(e).message);
    } finally {
      setBusy(false);
    }
  };

  const needsUpdate = (billable.error as { needsUpdate?: boolean } | null)?.needsUpdate || (invoices.error as { needsUpdate?: boolean } | null)?.needsUpdate;
  const setPick = (id: string, p: Partial<Pick>) => setPicks((x) => ({ ...x, [id]: { ...x[id]!, ...p } }));
  const setExtra = (key: number, p: Partial<Extra>) => setExtras((xs) => xs.map((y) => (y.key === key ? { ...y, ...p } : y)));
  const placeOptions = useMemo(() => {
    const opts = GST_STATES.map((s) => ({ value: placeLabel(s.code), label: placeLabel(s.code) }));
    return place && !opts.some((o) => o.value === place) ? [{ value: place, label: place }, ...opts] : opts;
  }, [place]);

  const taxNote = !ourCode
    ? "Borofirst's own GSTIN is not set (Invoices → Billing details), so the state can't be compared. Pick the type yourself."
    : !theirCode
      ? "Pick the place of supply (or enter the bank's GSTIN) so the tax type can be worked out."
      : autoInterstate
        ? `Borofirst is in ${placeLabel(ourCode)} and the supply is to ${placeLabel(theirCode)}: different states, so IGST.`
        : `Both are in ${placeLabel(ourCode)}: same state, so CGST + SGST.`;
  const heads = (label: string, v: number, applies: boolean, pct: number) => ({ label: `${label} @ ${applies ? pct : 0}%`, value: applies ? inr(v) : "—" });
  const split = [
    { label: "Taxable value", value: inr(tax.taxable) },
    heads("CGST", tax.cgst, !interstate, rate / 2),
    heads("SGST / UTGST", tax.sgst, !interstate, rate / 2),
    heads("IGST", tax.igst, interstate, rate),
    { label: "Total tax amount", value: inr(tax.totalTax) },
  ];

  const th = (h: string, right = false) => <th key={h} className={`py-2 pr-3 font-medium ${right ? "text-right" : ""}`}>{h}</th>;

  return (
    <div className="content-container max-w-5xl space-y-5 p-4 sm:p-6 lg:p-8">
      <Link to="/invoices" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> All invoices</Link>
      <PageHeader title="New invoice" subtitle="Bank and month first — the rest fills in." icon={FileText} iconColor="oklch(0.52 0.13 175)" />
      {needsUpdate && <NeedsUpdate />}
      {error && <FormError>{error}</FormError>}

      <Panel title="Who and when">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Bank" required>
            <Combobox options={(lenders.data ?? []).map((l) => ({ value: l.id, label: l.name, hint: l.code }))} value={lenderId} onChange={setLenderId}
              loading={lenders.isLoading} placeholder="Select the bank" searchPlaceholder="Search banks…" emptyText="No banks yet — add them in Bank Master." />
          </Field>
          {offices.length > 0 && (
            <Field label="Bank's billing office" hint="From Bank Master → Invoicing. The state decides CGST + SGST or IGST.">
              <Select value={officeId || (pickBillingOffice(offices)?.id ?? "")} onValueChange={setOfficeId}>
                <SelectTrigger className="h-9 w-full text-sm" aria-label="Bank's billing office"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {offices.map((o) => <SelectItem key={o.id} value={o.id}>{placeLabel(o.state_code)}{o.label ? ` — ${o.label}` : ""}{o.is_default ? " (default)" : ""}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          )}
          <Field label="Month of disbursement" required><Input type="month" aria-label="Month of disbursement" value={month} onChange={(e) => setMonth(e.target.value)} className="h-9 text-sm" /></Field>
          <Field label="Bank's GSTIN" hint="Printed under Recipient / Lender">
            <Input aria-label="Bank's GSTIN" value={billGstin} onChange={(e) => setBillGstin(e.target.value.toUpperCase())} className="h-9 text-sm" placeholder="09AABCL5046R1ZX" />
          </Field>
          <Field label="Place of supply" hint="The bank's state. Decides CGST + SGST or IGST.">
            <Combobox options={placeOptions} value={place} onChange={setPlace} placeholder="Select the state" searchPlaceholder="Search states…" emptyText="No such state." />
          </Field>
          <Field label="Bank's billing address" className="sm:col-span-2"><Textarea aria-label="Bank's billing address" value={billAddress} onChange={(e) => setBillAddress(e.target.value)} className="min-h-16 text-sm" /></Field>
        </div>
      </Panel>

      <Panel title="Service and payout particulars" hint="Commission comes from the approved terms on each product. You can change any figure.">
        {!lenderId ? <p className="text-sm text-muted-foreground">Pick a bank to see its files.</p>
          : billable.isLoading ? <Skeleton className="h-24 w-full" />
          : billable.error ? <p className="text-sm text-danger">{needsUpdate ? "Not available yet." : toAppError(billable.error).message}</p>
          : !billable.data?.length ? <p className="text-sm text-muted-foreground">No unbilled disbursements for this bank in this month. You can still add lines below.</p>
          : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[44rem] text-sm">
                <thead className="text-left text-xs text-muted-foreground"><tr>
                  {th("")}{th("File")}{th("Disbursed")}{th("Loan amount")}{th("Rate %")}{th("Commission ₹")}{ready && th("Discount / adj. ₹")}{ready && th("Taxable ₹", true)}
                </tr></thead>
                <tbody>
                  {billable.data.map((b) => {
                    const p = picks[b.disbursement_id];
                    if (!p) return null;
                    return (
                      <tr key={b.disbursement_id} className="border-t border-border">
                        <td className="py-2 pr-3"><Checkbox aria-label={`Bill ${b.application_number}`} checked={p.on} onCheckedChange={(v) => setPick(b.disbursement_id, { on: v === true })} /></td>
                        <td className="py-2 pr-3"><p className="font-medium">{b.application_number}</p><p className="text-xs text-muted-foreground">{[b.customer_name, b.product_name].filter(Boolean).join(" · ")}</p></td>
                        <td className="py-2 pr-3">{day(b.disbursed_on)}</td>
                        <td className="py-2 pr-3 tabular-nums">{inr(b.amount)}</td>
                        <td className="py-2 pr-3"><Input aria-label={`Rate for ${b.application_number}`} inputMode="decimal" value={p.rate} className="h-8 w-20 text-sm"
                          onChange={(e) => { const v = e.target.value; setPick(b.disbursement_id, { rate: v, amount: v.trim() && Number.isFinite(Number(v)) ? String(round((b.amount * Number(v)) / 100)) : p.amount }); }} /></td>
                        <td className="py-2 pr-3"><Input aria-label={`Commission for ${b.application_number}`} inputMode="decimal" value={p.amount} onChange={(e) => setPick(b.disbursement_id, { amount: e.target.value })} className="h-8 w-28 text-sm" /></td>
                        {ready && <td className="py-2 pr-3"><Input aria-label={`Discount for ${b.application_number}`} inputMode="decimal" placeholder="0" value={p.adj} onChange={(e) => setPick(b.disbursement_id, { adj: e.target.value })} className="h-8 w-28 text-sm" /></td>}
                        {ready && <td className="py-2 text-right tabular-nums">{p.on ? inr(round(num(p.amount) - num(p.adj))) : "—"}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        <div className="mt-3 space-y-2">
          {extras.map((x) => (
            <div key={x.key} className="flex flex-wrap gap-2">
              <Input aria-label="Line description" placeholder="Description of service / payout" value={x.description} onChange={(e) => setExtra(x.key, { description: e.target.value })} className="h-9 min-w-48 flex-1 text-sm" />
              {ready && <Input aria-label="Customer or loan reference" placeholder="Customer name / Loan ID" value={x.ref} onChange={(e) => setExtra(x.key, { ref: e.target.value })} className="h-9 w-48 text-sm" />}
              <Input aria-label="Line amount" placeholder="Amount ₹" inputMode="decimal" value={x.amount} onChange={(e) => setExtra(x.key, { amount: e.target.value })} className="h-9 w-32 text-sm" />
              {ready && <Input aria-label="Line discount" placeholder="Discount ₹" inputMode="decimal" value={x.adj} onChange={(e) => setExtra(x.key, { adj: e.target.value })} className="h-9 w-28 text-sm" />}
              <Button type="button" size="icon" variant="ghost" aria-label="Remove line" className="cursor-pointer text-danger hover:text-danger" onClick={() => setExtras(extras.filter((y) => y.key !== x.key))}><Trash2 className="size-4" /></Button>
            </div>
          ))}
          <Button type="button" size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer" onClick={() => setExtras([...extras, { key: Math.random(), description: "", ref: "", amount: "", adj: "" }])}><Plus className="size-3.5" /> Add a line by hand</Button>
        </div>
      </Panel>

      <Panel title="Invoice and payout references" hint="Printed in the references block of the invoice.">
        {ready ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Lender / business unit"><Input aria-label="Lender or business unit" value={businessUnit} onChange={(e) => setUnit(e.target.value)} className="h-9 text-sm" /></Field>
            <Field label="Payout period / cycle"><Input aria-label="Payout period or cycle" value={payoutCycle} onChange={(e) => setCycle(e.target.value)} className="h-9 text-sm" /></Field>
            <Field label="Payout advice / settlement ref."><Input aria-label="Payout advice or settlement reference" value={settlementRef} onChange={(e) => setSettlementRef(e.target.value)} className="h-9 text-sm" /></Field>
            <Field label="Lender application / batch ref."><Input aria-label="Lender application or batch reference" value={batchRef} onChange={(e) => setBatchRef(e.target.value)} className="h-9 text-sm" /></Field>
            <Field label="DSA / channel partner code" hint="The code this bank gave Borofirst. Remembered for next time."><Input aria-label="DSA or channel partner code" value={partnerCode} onChange={(e) => setPartnerCode(e.target.value)} className="h-9 text-sm" /></Field>
            <label className="flex cursor-pointer items-center justify-between gap-3 self-start rounded-lg border border-border p-3 text-sm">
              <span className="font-medium">Reverse charge applicable</span>
              <Switch checked={reverseCharge} onCheckedChange={setReverseCharge} aria-label="Reverse charge applicable" />
            </label>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            The payout cycle, settlement reference, batch reference, partner code, reverse charge, per-line discount and customer / loan reference are switched on by the database update
            <strong className="text-foreground"> release/13-INVOICE-TEMPLATE.sql</strong>. Until then the invoice prints without them.
          </p>
        )}
      </Panel>

      <Panel title="Dates and tax">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Invoice date" required><Input type="date" aria-label="Invoice date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} className="h-9 text-sm" /></Field>
          <Field label="Payment due date" hint={`Default: ${settings.data?.dueDays ?? 30} days after the invoice date`}><Input type="date" aria-label="Due date" value={dueDate} onChange={(e) => setDue(e.target.value)} className="h-9 text-sm" /></Field>
          <Field label="HSN / SAC code" hint="Your accountant must confirm this for the service"><Input aria-label="SAC code" value={sac} onChange={(e) => setSac(e.target.value)} className="h-9 text-sm" /></Field>
          <Field label="GST rate (%)"><Input aria-label="GST rate" inputMode="decimal" value={gstRate} onChange={(e) => setGstRate(e.target.value)} className="h-9 text-sm" /></Field>
          <Field label="Tax type" hint={taxNote} className="sm:col-span-2">
            <Select value={taxMode} onValueChange={(v) => setTaxMode(v as TaxMode)}>
              <SelectTrigger className="h-9 w-full text-sm" aria-label="Tax type"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">Automatic — {autoInterstate ? "IGST" : "CGST + SGST"}</SelectItem>
                <SelectItem value="cgst">CGST + SGST (same state)</SelectItem>
                <SelectItem value="igst">IGST (another state)</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Notes on the invoice" className="sm:col-span-3"><Textarea aria-label="Notes on the invoice" value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-16 text-sm" /></Field>
        </div>
      </Panel>

      <div className="rounded-xl border border-border bg-card p-4">
        <div className="grid gap-x-10 gap-y-3 md:grid-cols-[1fr_20rem]">
          <p className="self-end text-sm text-muted-foreground"><span className="font-medium text-foreground">In words: </span>{taxable > 0 ? amountInWords(tax.total) : "—"}</p>
          <dl className="space-y-1 text-sm" aria-label="Tax summary">
            {split.map((r) => <div key={r.label} className="flex justify-between gap-4"><dt className="text-muted-foreground">{r.label}</dt><dd className="font-medium tabular-nums">{r.value}</dd></div>)}
            <div className="flex justify-between gap-4 border-t border-border pt-1.5"><dt className="font-semibold">Total invoice value</dt><dd className="text-lg font-bold tabular-nums">{inr(tax.total)}</dd></div>
          </dl>
        </div>
        <div className="mt-3 flex justify-end"><Button className="cursor-pointer" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save draft"}</Button></div>
      </div>
    </div>
  );
}
