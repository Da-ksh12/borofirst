/**
 * The partner application fee as a tax invoice: fee, GST (CGST + SGST within the state, IGST across states)
 * and total, ready to print or save as PDF. It is built from what the application recorded, so it always
 * matches the amount the applicant was shown.
 */
import { useMemo, useRef } from "react";
import { Printer } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { amountInWords, computeTax, GST_STATES, useBillingSettings } from "@/data/invoices.ts";
import { PARTNER_TYPE_LABEL, feeBreakdown, useFeeConfigs, type OnboardingApp } from "@/data/onboarding.ts";

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const money = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function FeeInvoiceDialog({ app, open, onClose }: { app: OnboardingApp; open: boolean; onClose: () => void }) {
  const billing = useBillingSettings();
  const configs = useFeeConfigs();
  const frame = useRef<HTMLIFrameElement>(null);

  const html = useMemo(() => {
    const b = billing.data;
    if (!b) return "";
    const fee = feeBreakdown(app);
    const cfg = configs.data?.find((c) => c.partner_type === app.partner_type);
    const sac = cfg?.sac_code ?? "9971";
    const supplierCode = b.gstin.slice(0, 2);
    const buyerCode = GST_STATES.find((s) => s.name.toLowerCase() === (app.state ?? "").trim().toLowerCase())?.code ?? "";
    const interstate = !!buyerCode && !!supplierCode && buyerCode !== supplierCode;
    const tax = computeTax(fee.base, fee.rate, interstate);
    const number = app.receipt_number || `FEE-${app.registration_id}`;
    const date = new Date(app.fee_paid_on ?? Date.now()).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
    const type = PARTNER_TYPE_LABEL[app.partner_type] ?? app.partner_type;
    const row = (label: string, value: string, strong = false) =>
      `<tr><td class="l">${label}</td><td class="r${strong ? " s" : ""}">${value}</td></tr>`;
    return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(number)}</title><style>
      *{box-sizing:border-box} body{font:13px/1.5 Arial,Helvetica,sans-serif;color:#1c2430;margin:0;padding:26px}
      h1{font-size:20px;margin:0;color:#14305c} .top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #14305c;padding-bottom:12px}
      .top img{height:46px} .meta{text-align:right;font-size:12px} .grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:16px 0}
      .box{border:1px solid #cfd6e2;border-radius:8px;padding:10px 12px} .box b{display:block;font-size:11px;letter-spacing:.05em;text-transform:uppercase;color:#5d6978;margin-bottom:4px}
      table.items{width:100%;border-collapse:collapse;margin-top:6px} table.items th,table.items td{border:1px solid #cfd6e2;padding:8px 10px;text-align:left}
      table.items th{background:#eef2f9;font-size:12px} .num{text-align:right} table.sum{margin-left:auto;margin-top:12px;min-width:320px;border-collapse:collapse}
      table.sum td{padding:5px 10px} .l{color:#5d6978} .r{text-align:right} .s{font-weight:700;font-size:15px;border-top:2px solid #14305c}
      .words{margin-top:12px;font-size:12px} .foot{margin-top:26px;font-size:11px;color:#5d6978;border-top:1px solid #cfd6e2;padding-top:8px}
      @media print{body{padding:0}}
    </style></head><body>
      <div class="top"><div><img src="${location.origin}/borofirst-logo.png" alt="Borofirst"><h1>TAX INVOICE</h1><div>Partner application fee</div></div>
        <div class="meta"><div><b>Invoice no.</b> ${esc(number)}</div><div><b>Date</b> ${esc(date)}</div><div><b>Application</b> ${esc(app.registration_id)}</div>
        <div><b>Payment</b> ${esc(app.fee_status.replace(/_/g, " "))}${app.fee_reference ? " · ref " + esc(app.fee_reference) : ""}</div></div></div>
      <div class="grid">
        <div class="box"><b>From</b>${esc(b.legalName)}<br>${esc(b.address)}<br>GSTIN ${esc(b.gstin)} · PAN ${esc(b.pan)}<br>${esc(b.email)}</div>
        <div class="box"><b>Billed to</b>${esc(app.full_name)}<br>${esc([app.city, app.state].filter(Boolean).join(", "))}<br>${esc(app.email ?? "")}${app.phone ? " · " + esc(app.phone) : ""}<br>Place of supply: ${esc(app.state ?? "—")}</div>
      </div>
      <table class="items"><thead><tr><th>#</th><th>Description</th><th>SAC</th><th class="num">Taxable value (₹)</th></tr></thead>
        <tbody><tr><td>1</td><td>Application and onboarding fee — ${esc(type)}</td><td>${esc(sac)}</td><td class="num">${money(fee.base)}</td></tr></tbody></table>
      <table class="sum"><tbody>
        ${row("Taxable value", "₹ " + money(tax.taxable))}
        ${fee.hasGst ? (interstate ? row(`IGST @ ${fee.rate}%`, "₹ " + money(tax.igst)) : row(`CGST @ ${fee.rate / 2}%`, "₹ " + money(tax.cgst)) + row(`SGST / UTGST @ ${fee.rate / 2}%`, "₹ " + money(tax.sgst))) : row("GST", "Not charged")}
        ${row("Total", "₹ " + money(fee.total), true)}
      </tbody></table>
      <p class="words"><b>Amount in words:</b> ${esc(amountInWords(fee.total))}</p>
      <div class="foot">This fee is a processing charge and is not a guarantee of selection. Refund and waiver terms are as notified by Head Office. This is a computer-generated invoice.</div>
    </body></html>`;
  }, [app, billing.data, configs.data]);

  const print = () => frame.current?.contentWindow?.print();

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[92vh] sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Fee invoice</DialogTitle>
          <DialogDescription>{app.full_name} · {app.registration_id}</DialogDescription>
        </DialogHeader>
        {html ? <iframe ref={frame} title="Fee invoice" srcDoc={html} className="h-[62vh] w-full rounded-lg border bg-white" /> : <p className="text-sm text-muted-foreground">Preparing the invoice…</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Close</Button>
          <Button onClick={print} disabled={!html} className="gap-1.5"><Printer className="size-4" aria-hidden="true" /> Print / Save as PDF</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
