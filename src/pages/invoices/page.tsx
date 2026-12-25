/** Invoices to banks: what was billed, what has come in, what is still due. */
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FileText, Plus, Settings2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, type Column } from "@/components/ui/data-table.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Field, FormError, FormFooter, FormModal } from "@/components/ui/form-modal.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { usePermissions, useAuthContext } from "@/hooks/use-iam.ts";
import { day, inr, saveBillingSettings, setInvoiceSeries, useBillingSettings, useInvoices, useInvoiceSeries, type BillingSettings, type Invoice } from "@/data/invoices.ts";
import { NeedsUpdate } from "@/screens/engine.tsx";

const TABS = [
  { id: "all", label: "All" }, { id: "draft", label: "Drafts" }, { id: "open", label: "Awaiting payment" },
  { id: "overdue", label: "Overdue" }, { id: "paid", label: "Paid" }, { id: "cancelled", label: "Cancelled" },
];

export default function InvoicesPage() {
  const navigate = useNavigate();
  const perms = usePermissions();
  const canWrite = perms.isSuperAdmin || perms.can("financials", "edit") || perms.can("invoices", "create");
  const canSettings = perms.isSuperAdmin || perms.can("settings", "configure");
  const q = useInvoices();
  const [tab, setTab] = useState("all");
  const [settings, setSettings] = useState(false);

  const all = q.data ?? [];
  const live = all.filter((i) => !["draft", "cancelled"].includes(i.status));
  const rows = !q.data ? undefined : all.filter((i) =>
    tab === "all" ? true : tab === "open" ? i.outstanding > 0 : tab === "overdue" ? i.overdue : i.status === tab);
  const sum = (list: Invoice[], f: (i: Invoice) => number) => inr(list.reduce((a, i) => a + f(i), 0));

  const columns: Column<Invoice>[] = [
    { id: "invoice_number", header: "Invoice", sortable: true, value: (r) => r.invoice_number,
      cell: (r) => <Link to={`/invoices/${r.id}`} onClick={(e) => e.stopPropagation()} className="font-medium hover:underline">{r.status === "draft" ? "Draft" : r.invoice_number}</Link> },
    { id: "lender_name", header: "Bank", sortable: true, value: (r) => r.lender_name, cell: (r) => r.lender_name },
    { id: "invoice_date", header: "Date", sortable: true, value: (r) => r.invoice_date, cell: (r) => day(r.invoice_date) },
    { id: "due_date", header: "Due", sortable: true, hideOnMobile: true, value: (r) => r.due_date, cell: (r) => <span className={r.overdue ? "font-medium text-danger" : ""}>{day(r.due_date)}</span> },
    { id: "total_amount", header: "Total", sortable: true, align: "right", value: (r) => r.total_amount, cell: (r) => <span className="tabular-nums">{inr(r.total_amount)}</span> },
    { id: "outstanding", header: "Still due", sortable: true, align: "right", value: (r) => r.outstanding, cell: (r) => <span className="tabular-nums">{r.outstanding ? inr(r.outstanding) : "—"}</span> },
    { id: "status", header: "Status", sortable: true, value: (r) => r.status, cell: (r) => <StatusChip status={r.overdue ? "overdue" : r.status} size="sm" /> },
  ];

  return (
    <div className="content-container space-y-5 p-4 sm:p-6 lg:p-8">
      <PageHeader title="Invoices to Banks" subtitle="Bill banks for commission, record what they pay and the TDS they keep." icon={FileText} iconColor="oklch(0.52 0.13 175)"
        actions={
          <>
            {canSettings && <Button variant="outline" size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => setSettings(true)}><Settings2 className="size-3.5" /> Billing details</Button>}
            {canWrite && <Button size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => void navigate("/invoices/new")}><Plus className="size-3.5" /> New invoice</Button>}
          </>
        }
      />
      {(q.error as { needsUpdate?: boolean } | null)?.needsUpdate ? <NeedsUpdate /> : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <StatCard label="Billed (approved)" value={q.data ? sum(live, (i) => i.total_amount - i.credited) : "—"} tone="info" />
            <StatCard label="Settled" value={q.data ? sum(live, (i) => i.received_amount) : "—"} tone="success" />
            <StatCard label="Still due" value={q.data ? sum(live, (i) => i.outstanding) : "—"} tone="warning" />
            <StatCard label="Overdue invoices" value={q.data ? all.filter((i) => i.overdue).length : "—"} tone="danger" />
          </div>
          <ScopeTabs scopes={TABS} value={tab} onChange={setTab} />
          <DataTable data={rows} columns={columns} getRowId={(r) => r.id} isLoading={q.isLoading} error={q.error as Error | null} onRetry={() => void q.refetch()}
            caption="Invoices" searchPlaceholder="Search invoices…" exportFileName="invoices" onRowClick={(r) => void navigate(`/invoices/${r.id}`)}
            emptyState={<EmptyState variant="first-run" size="sm" title="No invoices yet" description="Pick a bank and a month and the disbursed files fill in for you."
              action={canWrite ? { label: "New invoice", onClick: () => void navigate("/invoices/new"), icon: Plus } : undefined} />} />
        </>
      )}
      {settings && <SettingsDialog onClose={() => setSettings(false)} />}
    </div>
  );
}

function SettingsDialog({ onClose }: { onClose: () => void }) {
  const auth = useAuthContext();
  const qc = useQueryClient();
  const q = useBillingSettings();
  const [s, setS] = useState<BillingSettings | null>(null);
  const info = useInvoiceSeries().data;
  const [series, setSeries] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (q.data) setS((x) => x ?? q.data); }, [q.data]);
  useEffect(() => { if (info) setSeries((x) => x ?? info.series); }, [info]);
  const seriesValue = (series ?? info?.series ?? "").toUpperCase();
  const seriesOk = /^[A-Z0-9-]{1,6}$/.test(seriesValue);
  const countPart = info?.next_number.split("/").pop() ?? "0001";

  const set = (p: Partial<BillingSettings>) => setS((x) => ({ ...x!, ...p }));
  const bank = (p: Partial<BillingSettings["bank"]>) => setS((x) => ({ ...x!, bank: { ...x!.bank, ...p } }));
  const text = (label: string, value: string, onChange: (v: string) => void, extra: { required?: boolean; hint?: string; placeholder?: string } = {}) => (
    <Field label={label} required={extra.required} hint={extra.hint}>
      <Input aria-label={label} value={value} placeholder={extra.placeholder} onChange={(e) => onChange(e.target.value)} className="h-9 text-sm" />
    </Field>
  );

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!s) return;
    setError(null);
    if (!s.legalName.trim()) return setError("Enter the company's legal name.");
    if (s.gstin.trim() && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$/.test(s.gstin.trim().toUpperCase())) return setError("GSTIN must be 15 characters, like 23ABCDE1234F1Z5.");
    if (s.pan.trim() && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(s.pan.trim().toUpperCase())) return setError("PAN must look like ABCDE1234F.");
    if (!Number.isFinite(s.gstRate) || s.gstRate < 0 || s.gstRate > 40) return setError("GST rate must be between 0 and 40.");
    if (info && !seriesOk) return setError("The invoice series can be 1 to 6 letters, digits or hyphens, like BFS.");
    const b = s.bank;
    if (b.number.trim() && (!b.accountName.trim() || !b.bankName.trim() || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(b.ifsc.trim().toUpperCase()))) {
      return setError("For the bank account give the account name, bank name and a valid IFSC (like HDFC0001234).");
    }
    setBusy(true);
    try {
      await saveBillingSettings(s, auth!.user.id);
      if (info && seriesValue !== info.series) await setInvoiceSeries(seriesValue);
      await qc.invalidateQueries({ queryKey: ["invoices", "settings"] });
      await qc.invalidateQueries({ queryKey: ["invoices", "series"] });
      notify.success("Billing details saved");
      onClose();
    } catch (err) {
      setError(toAppError(err).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormModal open onClose={onClose} busy={busy} size="lg" title="Billing details" subtitle="Printed on every invoice. Ask your accountant to confirm GSTIN, SAC and rate." icon={Settings2}>
      <form onSubmit={(e) => void save(e)} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {error && <FormError>{error}</FormError>}
        {!s ? <p className="text-sm text-muted-foreground">Loading…</p> : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {text("Legal name", s.legalName, (v) => set({ legalName: v }), { required: true })}
              {text("GSTIN", s.gstin, (v) => set({ gstin: v }), { placeholder: "23ABCDE1234F1Z5" })}
              {text("PAN", s.pan, (v) => set({ pan: v }))}
              {text("Phone", s.phone, (v) => set({ phone: v }))}
              {text("Email", s.email, (v) => set({ email: v }))}
              <Field label="Registered address (include city, state and PIN)" className="sm:col-span-2"><Textarea aria-label="Address" value={s.address} onChange={(e) => set({ address: e.target.value })} className="min-h-16 text-sm" /></Field>
              {text("GST rate (%)", String(s.gstRate), (v) => set({ gstRate: Number(v) }))}
              {text("SAC code", s.sac, (v) => set({ sac: v }))}
              {text("Payment due (days after invoice date)", String(s.dueDays), (v) => set({ dueDays: Number(v) || 0 }))}
              <Field label="Invoice series" error={info && !seriesOk ? "1 to 6 letters, digits or hyphens" : undefined}
                hint={info ? `Numbers look like ${seriesValue || "BFS"}/${info.financial_year}/${countPart}: series / financial year / count. The financial year (April to March) changes by itself on 1 April and the count starts again at 0001.` : "Switched on by the database update release/13-INVOICE-TEMPLATE.sql. Until then numbers keep the old style."}>
                <Input aria-label="Invoice series" value={seriesValue} maxLength={6} disabled={!info} placeholder="BFS" className="h-9 text-sm uppercase"
                  onChange={(e) => setSeries(e.target.value.replace(/[^A-Za-z0-9-]/g, "").toUpperCase())} />
              </Field>
              {info && <Field label="Next invoice number"><p className="flex h-9 items-center rounded-md border border-border bg-muted/40 px-3 text-sm font-medium tabular-nums" aria-label="Next invoice number">{seriesValue && seriesOk ? `${seriesValue}/${info.financial_year}/${countPart}` : "—"}</p></Field>}
              {text("Signatory label", s.signatory, (v) => set({ signatory: v }))}
              <Field label="Extra note under the payment terms (optional)" className="sm:col-span-2"><Textarea aria-label="Footer note" value={s.footer} onChange={(e) => set({ footer: e.target.value })} className="min-h-16 text-sm" /></Field>
            </div>
            <p className="text-xs font-semibold text-muted-foreground">Bank account banks should pay into</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {text("Account name", s.bank.accountName, (v) => bank({ accountName: v }))}
              {text("Bank name", s.bank.bankName, (v) => bank({ bankName: v }))}
              {text("Account number", s.bank.number, (v) => bank({ number: v }))}
              {text("IFSC", s.bank.ifsc, (v) => bank({ ifsc: v }))}
              {text("Branch", s.bank.branch, (v) => bank({ branch: v }))}
            </div>
          </>
        )}
        <FormFooter>
          <Button type="button" variant="outline" className="flex-1 cursor-pointer" onClick={onClose}>Cancel</Button>
          <Button type="submit" className="flex-1 cursor-pointer" disabled={busy || !s || !auth}>{busy ? "Saving…" : "Save"}</Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}
