/**
 * The invoice paper, laid out like the client's "Tax Invoice" template
 * (Borofirst invoice.pdf): logo, the four-cell header strip, billing parties,
 * references, particulars, CGST / SGST / IGST split, amount in words, bank and
 * terms. Always black on white, on screen and in print.
 */
import { amountInWords, day, type BillingSettings, type InvoiceDetail } from "@/data/invoices.ts";

const NAVY = "#1b3a8f";
const GREEN = "#2e8b1e";
const TINT_GREEN = "#eef6ec";
const TINT_BLUE = "#edf1f9";
const LINE = "#cfd6e3";

const money = (n: number) => Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const round1 = (n: number) => Math.round(n * 10) / 10;
const keepColours = { WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" } as React.CSSProperties;

const Heading = ({ children }: { children: React.ReactNode }) => (
  <h3 className="mb-1 mt-3 text-[10px] font-bold tracking-wide" style={{ color: NAVY }}>{children}</h3>
);
const Label = ({ children }: { children: React.ReactNode }) => <p className="text-[8.5px] font-bold uppercase tracking-wide text-neutral-500">{children}</p>;
const Tick = ({ on, children }: { on: boolean; children: React.ReactNode }) => (
  <span className="mr-3 inline-flex items-center gap-1">
    <span className="inline-block size-2.5 border border-neutral-700" style={{ background: on ? "#262626" : "transparent", ...keepColours }} />{children}
  </span>
);
const Pair = ({ k, v }: { k: string; v?: React.ReactNode }) => <p><strong>{k}:</strong> {v || "—"}</p>;

/** Lines made before the template existed hold the loan reference inside the description. */
function lineView(l: InvoiceDetail["lines"][number]) {
  const m = /^Commission on (.+?): (.*)$/.exec(l.description);
  return {
    description: m ? `DSA commission / loan payout — ${m[2]}` : l.description,
    reference: l.loan_reference || (m ? m[1]! : ""),
    gross: l.gross_amount ?? l.amount,
    adjustment: l.adjustment ?? 0,
    taxable: l.amount,
  };
}

export function InvoiceSheet({ inv, s }: { inv: InvoiceDetail; s: BillingSettings }) {
  const draft = inv.status === "draft";
  const cancelled = inv.status === "cancelled";
  const totalTax = inv.cgst_amount + inv.sgst_amount + inv.igst_amount;
  const rate = inv.taxable_amount ? round1((totalTax / inv.taxable_amount) * 100) : 0;
  const igst = inv.igst_amount > 0;
  const gstin = inv.bill_to_gstin || "";
  const lenderPan = /^\d{2}[A-Z]{5}\d{4}[A-Z]/.test(gstin) ? gstin.slice(2, 12) : "";
  const rows = inv.lines.map(lineView);
  const days = inv.due_date ? Math.max(0, Math.round((Date.parse(inv.due_date) - Date.parse(inv.invoice_date)) / 86_400_000)) : s.dueDays;
  const cycle = inv.payout_cycle || (inv.period_from ? `${day(inv.period_from)} to ${day(inv.period_to)}` : "");
  const legal = (s.legalName || "BOROFIRST SERVICES PRIVATE LIMITED").toUpperCase();

  const tax: { k: string; v: string; on: boolean }[] = [
    { k: `CGST @ ${igst ? 0 : round1(rate / 2)}%`, v: money(inv.cgst_amount), on: !igst },
    { k: `SGST / UTGST @ ${igst ? 0 : round1(rate / 2)}%`, v: money(inv.sgst_amount), on: !igst },
    { k: `IGST @ ${igst ? rate : 0}%`, v: money(inv.igst_amount), on: igst },
  ];

  const th = "px-2 py-1.5 text-center text-[9px] font-bold text-white";
  const td = "border border-neutral-300 px-2 py-1.5 align-top";

  return (
    <article className="relative mx-auto min-w-[44rem] max-w-[56rem] overflow-hidden bg-white p-7 text-[11px] leading-snug text-neutral-900" style={keepColours}>
      {cancelled && (
        <p aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-[25deg] select-none text-8xl font-black tracking-widest text-red-600/15">CANCELLED</p>
      )}

      <header className="flex items-start justify-between gap-6">
        <img src="/borofirst-logo.png" alt="Borofirst — Financial Freedom Starts Here" className="h-14 w-auto select-none" draggable={false} />
        <p className="pt-1 text-[8.5px] font-bold tracking-wide text-neutral-500">ORIGINAL FOR RECIPIENT | DUPLICATE FOR SUPPLIER</p>
      </header>

      <div className="pb-2 pt-1 text-center">
        <h2 className="text-[22px] font-extrabold leading-tight tracking-wide" style={{ color: NAVY }}>{draft ? "DRAFT INVOICE" : "TAX INVOICE"}</h2>
        <p className="text-[9px] font-bold tracking-wide" style={{ color: GREEN }}>
          {draft ? "NOT A TAX INVOICE UNTIL APPROVED" : cancelled ? "CANCELLED" : "CORPORATE DSA • LOAN SOURCING & PAYOUT COMMISSION"}
        </p>
      </div>

      <div className="grid grid-cols-4 border" style={{ background: TINT_BLUE, borderColor: LINE, ...keepColours }}>
        {([
          ["Invoice number", draft ? "Assigned on approval" : inv.invoice_number],
          ["Invoice date", day(inv.invoice_date)],
          ["Payment due date", day(inv.due_date)],
          ["Place of supply", inv.place_of_supply || "—"],
        ] as const).map(([k, v], i) => (
          <div key={k} className={`px-2 py-1.5 ${i ? "border-l" : ""}`} style={{ borderColor: LINE }}><Label>{k}</Label><p className="text-[11px] font-bold">{v}</p></div>
        ))}
      </div>

      <Heading>01 | BILLING PARTIES</Heading>
      <div className="grid grid-cols-2 border" style={{ borderColor: LINE }}>
        <div className="space-y-0.5 p-2.5" style={{ background: TINT_GREEN, ...keepColours }}>
          <p className="text-[13px] font-bold" style={{ color: GREEN }}>SUPPLIER / SERVICE PROVIDER</p>
          <Pair k="Legal Name" v={legal} />
          <Pair k="Email" v={s.email} />
          <Pair k="PAN" v={s.pan} />
          <Pair k="GSTIN" v={s.gstin} />
          <p><strong>Registered Address:</strong> <span className="whitespace-pre-line">{s.address || "—"}</span></p>
        </div>
        <div className="space-y-0.5 border-l p-2.5" style={{ background: TINT_BLUE, borderColor: LINE, ...keepColours }}>
          <p className="text-[13px] font-bold" style={{ color: NAVY }}>RECIPIENT / LENDER</p>
          <p className="font-bold">{inv.lender_legal_name || inv.lender_name}</p>
          <Pair k="Email" v="NA" />
          <Pair k="PAN" v={lenderPan || "NA"} />
          <Pair k="GSTIN" v={gstin} />
          <p><strong>Address:</strong> <span className="whitespace-pre-line">{inv.bill_to_address || "—"}</span></p>
        </div>
      </div>

      <Heading>02 | INVOICE &amp; PAYOUT REFERENCES</Heading>
      <div className="grid grid-cols-3 border" style={{ borderColor: LINE }}>
        {([
          ["Lender / business unit", inv.business_unit || inv.lender_name],
          ["Payout period / cycle", cycle],
          ["Payout advice / settlement ref.", inv.settlement_ref],
          ["Lender application / batch ref.", inv.batch_ref],
          ["DSA / channel partner code", inv.partner_code],
        ] as const).map(([k, v], i) => (
          <div key={k} className={`min-h-9 px-2 py-1.5 ${i % 3 ? "border-l" : ""} ${i > 2 ? "border-t" : ""}`} style={{ borderColor: LINE }}><Label>{k}</Label><p className="font-medium">{v || "—"}</p></div>
        ))}
        <div className="min-h-9 border-l border-t px-2 py-1.5" style={{ borderColor: LINE }}>
          <Label>Reverse charge applicable</Label>
          <p className="pt-0.5"><Tick on={!!inv.reverse_charge}>Yes</Tick><Tick on={!inv.reverse_charge}>No</Tick></p>
        </div>
      </div>

      <Heading>03 | DSA SERVICE &amp; PAYOUT PARTICULARS</Heading>
      <table className="w-full border-collapse">
        <thead>
          <tr style={{ background: NAVY, ...keepColours }}>
            <th className={`${th} w-8`}>Sr.</th><th className={`${th} text-left`}>Description of service / payout</th><th className={th}>Customer / Loan reference</th>
            <th className={th}>HSN / SAC</th><th className={th}>Gross amount (₹)</th><th className={th}>Discount / adj. (₹)</th><th className={th}>Taxable value (₹)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((l, i) => (
            <tr key={inv.lines[i]!.id}>
              <td className={`${td} text-center`}>{i + 1}</td>
              <td className={td}>{l.description}</td>
              <td className={td}>{l.reference || "—"}</td>
              <td className={`${td} text-center`}>{(inv.lines[i]!.hsn_sac_code || "—") + (draft && inv.lines[i]!.hsn_sac_code ? "*" : "")}</td>
              <td className={`${td} text-right tabular-nums`}>{money(l.gross)}</td>
              <td className={`${td} text-right tabular-nums`}>{l.adjustment ? money(l.adjustment) : "—"}</td>
              <td className={`${td} text-right tabular-nums`}>{money(l.taxable)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <Heading>04 | TAX SUMMARY &amp; DECLARATION</Heading>
      <div className="grid grid-cols-[1fr_16rem] border" style={{ borderColor: LINE }}>
        <div className="flex flex-col justify-between p-3">
          <div>
            <p className="text-[12px] font-bold" style={{ color: NAVY }}>DECLARATION &amp; AUTHORISED SIGNATORY</p>
            <p className="pt-1">We declare that the particulars stated in this invoice are true and correct and relate to the services / payout described above.</p>
            <p className="pt-2 font-bold">For {legal}</p>
          </div>
          <p className="pt-8">{s.signatory || "Authorised Signatory"}: ______________________________</p>
        </div>
        <dl className="border-l text-[11px]" style={{ borderColor: LINE }}>
          <div className="flex justify-between border-b px-2.5 py-1.5" style={{ borderColor: LINE }}><dt>Taxable value</dt><dd className="tabular-nums">{money(inv.taxable_amount)}</dd></div>
          {tax.map((t) => (
            <div key={t.k} className="flex justify-between border-b px-2.5 py-1.5" style={{ borderColor: LINE }}><dt>{t.k}</dt><dd className="tabular-nums">{t.on ? t.v : "—"}</dd></div>
          ))}
          <div className="flex justify-between border-b px-2.5 py-1.5 font-bold" style={{ borderColor: LINE }}><dt>Total tax amount</dt><dd className="tabular-nums">{money(totalTax)}</dd></div>
          <div className="flex items-center justify-between px-2.5 py-2" style={{ background: TINT_BLUE, ...keepColours }}>
            <dt className="text-[11px] font-extrabold leading-tight" style={{ color: NAVY }}>TOTAL<br />INVOICE<br />VALUE</dt>
            <dd className="text-[15px] font-extrabold tabular-nums">₹{money(inv.total_amount)}</dd>
          </div>
        </dl>
      </div>
      <p className="border-b py-1.5" style={{ borderColor: LINE }}>
        <strong className="text-[11px]" style={{ color: NAVY }}>AMOUNT IN WORDS</strong>{" "}{amountInWords(inv.total_amount).replace(/ Only$/, " only.")}
      </p>

      <Heading>05 | PAYMENT &amp; REMITTANCE INFORMATION</Heading>
      <div className="grid grid-cols-2 border" style={{ borderColor: LINE }}>
        <div className="space-y-0.5 p-2.5" style={{ background: TINT_GREEN, ...keepColours }}>
          <p className="text-[13px] font-bold" style={{ color: GREEN }}>BENEFICIARY BANK DETAILS</p>
          <Pair k="Account Name" v={s.bank.accountName} />
          <Pair k="Bank Name" v={s.bank.bankName ? s.bank.bankName + (s.bank.branch ? `, ${s.bank.branch}` : "") : ""} />
          <Pair k="Account Number" v={s.bank.number} />
          <Pair k="IFSC" v={s.bank.ifsc} />
        </div>
        <div className="space-y-0.5 border-l p-2.5" style={{ background: TINT_BLUE, borderColor: LINE, ...keepColours }}>
          <p className="text-[13px] font-bold" style={{ color: NAVY }}>PAYMENT TERMS &amp; NOTES</p>
          <Pair k="Payment Due" v={`Within ${days} days from invoice date, unless agreed otherwise.`} />
          <Pair k="TDS" v="Where applicable, deduct as per law on the appropriate taxable base." />
          <Pair k="Remittance Ref." v="Please quote invoice number in payment advice." />
          <Pair k="Supporting Ref." v="Payout advice / lender settlement statement, if applicable." />
          {inv.notes && <p className="whitespace-pre-line pt-1"><strong>Notes:</strong> {inv.notes}</p>}
          {s.footer && !/^Please quote the invoice number when paying/.test(s.footer) && <p className="pt-1 text-neutral-600">{s.footer}</p>}
        </div>
      </div>

      {draft && <p className="pt-1.5 text-[8.5px] italic text-neutral-500">*HSN/SAC, GST rate, place of supply and tax treatment must be confirmed for the actual service and transaction before issue.</p>}
      <p className="pt-5 text-center text-[9px] font-bold text-neutral-700">{legal} | Financial Freedom Starts Here</p>
    </article>
  );
}
