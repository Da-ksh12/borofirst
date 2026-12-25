/**
 * One invoice: the printable sheet, approval, payments with TDS, credit notes
 * and cancellation.
 */
import { useState } from "react";
import { createPortal } from "react-dom";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Ban, CheckCircle2, FileText, IndianRupee, Printer, Undo2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Field, FormError, FormFooter, FormModal } from "@/components/ui/form-modal.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { usePermissions } from "@/hooks/use-iam.ts";
import {
  cancelInvoice, day, inr, issueCreditNote, raiseInvoice, recordPayment, useBillingSettings, useInvoice, useInvoiceSeries,
  type InvoiceDetail,
} from "@/data/invoices.ts";
import { NeedsUpdate } from "@/screens/engine.tsx";
import { InvoiceSheet } from "./InvoiceSheet.tsx";
import { Panel } from "@/pages/products/_components/parts.tsx";

const today = () => new Date().toISOString().slice(0, 10);
type Dialog = "approve" | "pay" | "credit" | "cancel" | null;

export default function InvoicePage() {
  const { id = "" } = useParams();
  const q = useInvoice(id);
  const settings = useBillingSettings();
  const perms = usePermissions();
  const fin = perms.isSuperAdmin || perms.can("financials", "edit");
  const canApprove = fin || perms.can("invoices", "approve");
  const canPay = fin || perms.can("invoices", "edit");
  const canCredit = fin || perms.can("invoices", "create");
  const [dialog, setDialog] = useState<Dialog>(null);

  const shell = (children: React.ReactNode) => <div className="content-container space-y-5 p-4 sm:p-6 lg:p-8">{children}</div>;
  if ((q.error as { needsUpdate?: boolean } | null)?.needsUpdate) return shell(<NeedsUpdate />);
  if (q.error) return shell(<FormError>{toAppError(q.error).message}</FormError>);
  if (q.isLoading || settings.isLoading) return shell(<><Skeleton className="h-16 w-full" /><Skeleton className="h-96 w-full" /></>);
  const inv = q.data;
  if (!inv) return shell(<><EmptyState variant="first-run" title="Invoice not found" description="It may have been removed." /><Link to="/invoices" className="text-sm text-primary underline">Back to invoices</Link></>);

  const draft = inv.status === "draft";
  const open = inv.outstanding > 0;
  const creditable = !["draft", "cancelled"].includes(inv.status) && inv.taxable_amount > inv.notesList.reduce((a, n) => a + n.taxable_amount, 0);
  const cancellable = inv.status !== "cancelled" && inv.received_amount === 0 && inv.notesList.length === 0;
  const sheet = <InvoiceSheet inv={inv} s={settings.data!} />;

  return shell(
    <>
      <Link to="/invoices" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> All invoices</Link>
      <PageHeader title={draft ? "Draft invoice" : inv.invoice_number} subtitle={`${inv.lender_name} · ${day(inv.invoice_date)}`} icon={FileText} iconColor="oklch(0.52 0.13 175)"
        actions={
          <>
            <StatusChip status={inv.overdue ? "overdue" : inv.status} />
            <Button size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer" onClick={() => window.print()}><Printer className="size-3.5" /> Print / Save PDF</Button>
            {canApprove && draft && <Button size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => setDialog("approve")}><CheckCircle2 className="size-3.5" /> Approve</Button>}
            {canPay && open && <Button size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => setDialog("pay")}><IndianRupee className="size-3.5" /> Record payment</Button>}
            {canCredit && creditable && <Button size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer" onClick={() => setDialog("credit")}><Undo2 className="size-3.5" /> Credit note</Button>}
            {canApprove && cancellable && <Button size="sm" variant="ghost" className="gap-1.5 text-xs text-danger hover:text-danger cursor-pointer" onClick={() => setDialog("cancel")}><Ban className="size-3.5" /> Cancel invoice</Button>}
          </>
        }
      />

      {!draft && inv.status !== "cancelled" && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {([["Invoice total", inv.total_amount], ["Settled (incl. TDS)", inv.received_amount], ["Credit notes", inv.credited], ["Still due", inv.outstanding]] as const).map(([k, v]) => (
            <div key={k} className="rounded-xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">{k}</p><p className="mt-1 text-lg font-semibold tabular-nums">{inr(v)}</p></div>
          ))}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-border bg-white shadow-sm">{sheet}</div>
      {createPortal(<div className="print-only">{sheet}</div>, document.body)}

      {(inv.payments.length > 0 || inv.tds.length > 0 || inv.notesList.length > 0) && (
        <Panel title="History">
          <ul className="divide-y divide-border text-sm">
            {inv.payments.map((p) => <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2"><span>Payment received · {day(p.received_on)} · {p.reference} · {p.method.toUpperCase()}</span><span className="font-semibold tabular-nums">{inr(p.amount)}</span></li>)}
            {inv.tds.map((t) => <li key={t.id} className="flex flex-wrap justify-between gap-2 py-2"><span>TDS deducted by the bank · {day(t.date)}</span><span className="font-semibold tabular-nums">{inr(t.amount)}</span></li>)}
            {inv.notesList.map((n) => <li key={n.id} className="flex flex-wrap justify-between gap-2 py-2"><span>Credit note {n.credit_note_number} · {day(n.note_date)} · {n.reason}</span><span className="font-semibold tabular-nums">−{inr(n.total_amount)}</span></li>)}
          </ul>
        </Panel>
      )}

      {dialog && <ActionDialog kind={dialog} inv={inv} onClose={() => setDialog(null)} />}
    </>,
  );
}

function ActionDialog({ kind, inv, onClose }: { kind: Exclude<Dialog, null>; inv: InvoiceDetail; onClose: () => void }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [tds, setTds] = useState("");
  const [date, setDate] = useState(today());
  const [reference, setReference] = useState("");
  const [method, setMethod] = useState("neft");
  const [reason, setReason] = useState("");
  const nextNumber = useInvoiceSeries(inv.invoice_date).data?.next_number;

  const title = { approve: "Approve this invoice?", pay: "Record payment", credit: "Issue a credit note", cancel: "Cancel this invoice?" }[kind];
  const cta = { approve: "Approve", pay: "Record", credit: "Issue credit note", cancel: "Cancel invoice" }[kind];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const a = Number(amount || 0);
    const t = Number(tds || 0);
    if (kind === "pay") {
      if (!Number.isFinite(a) || !Number.isFinite(t) || a < 0 || t < 0 || a + t <= 0) return setError("Enter the amount received, the TDS deducted, or both.");
      if (a + t > inv.outstanding + 0.001) return setError(`That is more than the ${inr(inv.outstanding)} still due.`);
      if (!reference.trim()) return setError("Enter the bank reference (UTR).");
    }
    if (kind === "credit" && !(a > 0)) return setError("Enter the amount to reverse, before GST.");
    if ((kind === "credit" || kind === "cancel") && !reason.trim()) return setError("Give the reason.");
    setBusy(true);
    try {
      if (kind === "approve") notify.success(`Approved as ${await raiseInvoice(inv.id)}`);
      if (kind === "pay") { await recordPayment({ id: inv.id, amount: a, tds: t, on: date, reference: reference.trim(), method }); notify.success("Payment recorded"); }
      if (kind === "credit") notify.success(`Credit note ${await issueCreditNote(inv.id, a, reason.trim(), date)} issued`);
      if (kind === "cancel") { await cancelInvoice(inv.id, reason.trim()); notify.success("Invoice cancelled"); }
      await qc.invalidateQueries({ queryKey: ["invoices"] });
      onClose();
    } catch (err) {
      setError((err as { needsUpdate?: boolean }).needsUpdate ? "Invoicing needs the database update in release/8-NEW-SCREENS.sql." : toAppError(err).message);
    } finally {
      setBusy(false);
    }
  };

  const input = (label: string, value: string, set: (v: string) => void, props: React.ComponentProps<typeof Input> = {}, hint?: string, required?: boolean) => (
    <Field label={label} hint={hint} required={required}><Input aria-label={label} value={value} onChange={(e) => set(e.target.value)} className="h-9 text-sm" {...props} /></Field>
  );

  return (
    <FormModal open onClose={onClose} busy={busy} title={title} icon={FileText}>
      <form onSubmit={(e) => void submit(e)} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {error && <FormError>{error}</FormError>}
        {kind === "approve" && <p className="text-sm text-muted-foreground">It gets its permanent invoice number{nextNumber ? <> (<strong className="text-foreground">{nextNumber}</strong>)</> : ""} and is booked as {inr(inv.total_amount)} receivable from {inv.lender_name}. After this it can't be edited, only cancelled or credited.</p>}
        {kind === "pay" && (
          <>
            <p className="text-sm text-muted-foreground">Still due: <strong className="text-foreground">{inr(inv.outstanding)}</strong></p>
            <div className="grid grid-cols-2 gap-3">
              {input("Amount received (₹)", amount, setAmount, { inputMode: "decimal" })}
              {input("TDS deducted (₹)", tds, setTds, { inputMode: "decimal" }, "Tax the bank kept back")}
              {input("Received on", date, setDate, { type: "date" }, undefined, true)}
              {input("Bank reference (UTR)", reference, setReference, {}, undefined, true)}
            </div>
            <Field label="Method">
              <Select value={method} onValueChange={setMethod}>
                <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>{[["neft", "NEFT"], ["rtgs", "RTGS"], ["imps", "IMPS"], ["upi", "UPI"], ["cheque", "Cheque"], ["bank_transfer", "Bank transfer"], ["adjustment", "Adjustment"]].map(([v, l]) => <SelectItem key={v} value={v!}>{l}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
          </>
        )}
        {kind === "credit" && (
          <div className="grid grid-cols-2 gap-3">
            {input("Amount to reverse, before GST (₹)", amount, setAmount, { inputMode: "decimal" }, `Up to ${inr(inv.taxable_amount - inv.notesList.reduce((x, n) => x + n.taxable_amount, 0))}; GST is added for you`, true)}
            {input("Date", date, setDate, { type: "date" }, undefined, true)}
          </div>
        )}
        {kind === "cancel" && <p className="text-sm text-muted-foreground">The files on it become billable again.</p>}
        {(kind === "credit" || kind === "cancel") && (
          <Field label="Reason" required><Textarea aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-20 text-sm" /></Field>
        )}
        <FormFooter>
          <Button type="button" variant="outline" className="flex-1 cursor-pointer" onClick={onClose} disabled={busy}>Close</Button>
          <Button type="submit" className="flex-1 cursor-pointer" disabled={busy}>{busy ? "Saving…" : cta}</Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}
