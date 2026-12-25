/**
 * The month's GST for the accountant: tax charged on invoices (less credit
 * notes), input credit on vendor bills, the difference payable, downloads in the
 * shape of GSTR-1 / purchase register, and a record of challans and filings.
 *
 * It prepares figures for review. It does not file a return.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { FormError } from "@/components/ui/form-modal.tsx";
import { Panel } from "@/pages/products/_components/parts.tsx";
import { usePermissions, useAuthContext } from "@/hooks/use-iam.ts";
import { useMyCompanyId } from "@/data/org.ts";
import { toAppError } from "@/lib/errors.ts";
import { db, must, rupee, nice, csvDownload, useRunner, Text, Pick } from "./shared.tsx";

import { useCanExport } from "@/permissions/exports.ts";
const add = (rows: any[], k: string) => rows.reduce((a, r) => a + Number(r[k] ?? 0), 0);

export default function GstCentre() {
  const canExport = useCanExport();
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const perms = usePermissions();
  const auth = useAuthContext();
  const company = useMyCompanyId();
  const qc = useQueryClient();
  const canWrite = perms.isSuperAdmin || perms.can("financials", "edit");
  const from = `${month}-01`;
  const to = month ? new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10) : "";

  const q = useQuery({
    queryKey: ["screen", "gst", month],
    enabled: !!month,
    queryFn: async () => {
      const [sales, notes, bills, records] = await Promise.all([
        must<any[]>(db().from("invoices").select("invoice_number,invoice_date,taxable_amount,cgst_amount,sgst_amount,igst_amount,total_amount,bill_to_gstin,place_of_supply,lenders(name)").is("deleted_at", null).not("status", "in", "(draft,cancelled)").gte("invoice_date", from).lte("invoice_date", to).order("invoice_date")),
        must<any[]>(db().from("credit_notes").select("credit_note_number,note_date,taxable_amount,cgst_amount,sgst_amount,igst_amount,total_amount,reason,invoices(invoice_number,bill_to_gstin)").gte("note_date", from).lte("note_date", to)),
        must<any[]>(db().from("purchase_bills").select("*").gte("bill_date", from).lte("bill_date", to).order("bill_date")),
        must<any[]>(db().from("tax_registers").select("*").eq("period", month).order("created_at")),
      ]);
      return { sales, notes, bills, records };
    },
  });

  const t = useMemo(() => {
    if (!q.data) return null;
    const { sales, notes, bills } = q.data;
    const itc = bills.filter((b) => b.itc_eligible);
    const head = (k: string) => ({ out: add(sales, k) - add(notes, k), in: add(itc, k) });
    const cgst = head("cgst_amount"), sgst = head("sgst_amount"), igst = head("igst_amount");
    const out = cgst.out + sgst.out + igst.out, input = cgst.in + sgst.in + igst.in;
    return { cgst, sgst, igst, out, input, payable: Math.max(0, out - input), carry: Math.max(0, input - out), taxable: add(sales, "taxable_amount") - add(notes, "taxable_amount"), tds: add(bills, "tds_amount") };
  }, [q.data]);

  const [entry, setEntry] = useState({ type: "gst_output", amount: "", challan: "", filed: "" });
  const { busy, run } = useRunner(() => { void qc.invalidateQueries({ queryKey: ["screen", "gst", month] }); setEntry((e) => ({ ...e, amount: "", challan: "", filed: "" })); });
  const record = () => run(() => must(db().from("tax_registers").insert({
    company_id: company.data, register_type: entry.type, period: month, tax_amount: Number(entry.amount), taxable_amount: t?.taxable ?? 0,
    challan_reference: entry.challan || null, is_filed: !!entry.filed, filed_on: entry.filed || null, created_by: auth?.user.id,
  })), "Recorded");

  const salesCsv = () => q.data && csvDownload(`gstr1-${month}.csv`, [
    ["Type", "Number", "Date", "Party", "Party GSTIN", "Place of supply", "Taxable", "CGST", "SGST", "IGST", "Total"],
    ...q.data.sales.map((s) => ["Invoice", s.invoice_number, s.invoice_date, s.lenders?.name, s.bill_to_gstin, s.place_of_supply, s.taxable_amount, s.cgst_amount, s.sgst_amount, s.igst_amount, s.total_amount]),
    ...q.data.notes.map((n) => ["Credit note", n.credit_note_number, n.note_date, n.invoices?.invoice_number, n.invoices?.bill_to_gstin, "", -n.taxable_amount, -n.cgst_amount, -n.sgst_amount, -n.igst_amount, -n.total_amount]),
  ]);
  const billsCsv = () => q.data && csvDownload(`purchase-register-${month}.csv`, [
    ["Bill", "Date", "Vendor", "Vendor GSTIN", "Taxable", "CGST", "SGST", "IGST", "Total", "Input credit", "TDS", "Status"],
    ...q.data.bills.map((b) => [b.bill_number, b.bill_date, b.vendor_name, b.vendor_gstin, b.taxable_amount, b.cgst_amount, b.sgst_amount, b.igst_amount, b.total_amount, b.itc_eligible ? "Yes" : "No", b.tds_amount, b.status]),
  ]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Text label="Month" type="month" value={month} onChange={setMonth} />
        <div className="flex gap-2">
          {canExport && (<Button size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer" disabled={!q.data} onClick={() => void salesCsv()}><Download className="size-3.5" /> Sales (GSTR-1)</Button>)}
          {canExport && (<Button size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer" disabled={!q.data} onClick={() => void billsCsv()}><Download className="size-3.5" /> Purchases</Button>)}
        </div>
      </div>
      {q.error ? <FormError>{toAppError(q.error).message}</FormError> : !t ? <Skeleton className="h-48 w-full" /> : (
        <>
          <Panel title="Summary for review" hint={`Taxable sales ${rupee(t.taxable)} · TDS to deposit on vendor bills ${rupee(t.tds)}`}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1.5">Tax</th><th className="text-right">On sales</th><th className="text-right">Input credit</th><th className="text-right">Difference</th></tr></thead>
                <tbody>
                  {([["CGST", t.cgst], ["SGST", t.sgst], ["IGST", t.igst]] as const).map(([k, v]) => (
                    <tr key={k} className="border-t border-border"><td className="py-1.5">{k}</td><td className="text-right tabular-nums">{rupee(v.out)}</td><td className="text-right tabular-nums">{rupee(v.in)}</td><td className="text-right tabular-nums">{rupee(v.out - v.in)}</td></tr>
                  ))}
                  <tr className="border-t-2 border-border font-semibold"><td className="py-1.5">{t.carry ? "Credit carried forward" : "Payable"}</td><td className="text-right tabular-nums">{rupee(t.out)}</td><td className="text-right tabular-nums">{rupee(t.input)}</td><td className="text-right tabular-nums">{rupee(t.carry || t.payable)}</td></tr>
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">Set-off rules between CGST, SGST and IGST must be applied by your accountant before payment.</p>
          </Panel>
          <Panel title="Challans and filings">
            {q.data!.records.length === 0 ? <p className="text-sm text-muted-foreground">Nothing recorded for this month.</p> : (
              <ul className="divide-y divide-border text-sm">
                {q.data!.records.map((r) => <li key={r.id} className="flex flex-wrap justify-between gap-2 py-1.5"><span>{nice(r.register_type)}{r.challan_reference ? ` · challan ${r.challan_reference}` : ""}{r.filed_on ? ` · filed ${r.filed_on}` : " · not filed"}</span><span className="font-semibold tabular-nums">{rupee(r.tax_amount)}</span></li>)}
              </ul>
            )}
            {canWrite && (
              <div className="mt-3 grid items-end gap-3 sm:grid-cols-5">
                <Pick label="Kind" value={entry.type} onChange={(type) => setEntry({ ...entry, type: type || "gst_output" })} options={[["gst_output", "GST payment"], ["gst_input", "Input credit claimed"], ["tds_deducted", "TDS deposited"]]} />
                <Text label="Amount (₹)" type="number" value={entry.amount} onChange={(amount) => setEntry({ ...entry, amount })} />
                <Text label="Challan number" value={entry.challan} onChange={(challan) => setEntry({ ...entry, challan })} />
                <Text label="Return filed on" type="date" value={entry.filed} onChange={(filed) => setEntry({ ...entry, filed })} />
                <Button size="sm" className="h-9 cursor-pointer" disabled={busy || !(Number(entry.amount) > 0) || !company.data} onClick={() => void record()}>Record</Button>
              </div>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
