/**
 * The partner agreement: the terms the partner accepts, and a printable copy
 * filled with what was approved. The wording is a working draft — Borofirst's
 * legal adviser has not supplied the final text; replace AGREEMENT_TERMS when
 * they do.
 */
import { useState } from "react";
import { createPortal } from "react-dom";
import { FileText, Printer } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { PARTNER_TYPE_LABEL, type OnboardingApp } from "@/data/onboarding.ts";

export const AGREEMENT_TERMS: [title: string, text: string][] = [
  ["Scope", "You will act only in the approved role and refer customers to Borofirst. You are not a Borofirst employee and may not approve loans, promise sanctions, commit company terms, or manage branch employees."],
  ["Customer consent & privacy", "You will obtain each customer's permission before sharing their details, use permitted communications only, and handle all data lawfully and confidentially."],
  ["No unauthorised promises", "You will not promise loan approval, disbursement, interest rates or guaranteed earnings, and will not collect money from customers on Borofirst's behalf."],
  ["Commission", "Commission is payable only as set out above under Borofirst's approved plan, on eligible revenue actually received, subject to cancellations, reversals and lender adjustments, with applicable taxes and invoice requirements."],
  ["Conflicts, disputes, term & exit", "You will disclose conflicts of interest. Disputes follow Borofirst's resolution process and applicable law. Either party may terminate as per the notice terms of the issued agreement."],
];

function Sheet({ app }: { app: OnboardingApp }) {
  const day = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString("en-IN", { dateStyle: "long" }) : "—");
  const facts: [string, string][] = [
    ["Application", app.registration_id], ["Partner", app.full_name], ["Category", PARTNER_TYPE_LABEL[app.partner_type] ?? app.partner_type],
    ["Territory", app.approved_territory ?? "—"], ["Commission terms", app.commission_terms ?? "—"], ["Agreement version", app.agreement_version ?? "—"],
    ["Issued", day(app.agreement_issued_at)], ["Partner ID", app.partner_code ?? "issued on activation"],
  ];
  return (
    <article className="mx-auto max-w-[48rem] bg-white p-8 text-[12px] leading-relaxed text-neutral-900">
      <h1 className="text-center text-base font-bold uppercase">Borofirst Finance — Partner Agreement</h1>
      <table className="mt-4 w-full border-collapse">
        <tbody>{facts.map(([k, v]) => <tr key={k}><th className="w-44 border border-neutral-300 px-2 py-1 text-left font-semibold">{k}</th><td className="border border-neutral-300 px-2 py-1">{v}</td></tr>)}</tbody>
      </table>
      <ol className="mt-4 space-y-3">
        {AGREEMENT_TERMS.map(([title, text], i) => (
          <li key={title}><p className="font-semibold">{i + 1}. {title}</p><p>{text}</p></li>
        ))}
      </ol>
      <p className="mt-3 text-neutral-500">Working draft: final wording to be confirmed by Borofirst's legal adviser.</p>
      <div className="mt-10 grid grid-cols-2 gap-10">
        <div className="border-t border-neutral-900 pt-1">
          <p>Partner: {app.full_name}</p>
          <p>{app.agreement_signed_at ? `Accepted by typing "${app.agreement_signed_name}" on ${day(app.agreement_signed_at)}` : "Signature and date"}</p>
        </div>
        <div className="border-t border-neutral-900 pt-1"><p>For Borofirst Finance</p><p>Authorised signatory, signature and date</p></div>
      </div>
    </article>
  );
}

export default function AgreementDocument({ app }: { app: OnboardingApp }) {
  const [show, setShow] = useState(false);
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer" onClick={() => setShow((s) => !s)}><FileText className="size-3.5" /> {show ? "Hide agreement" : "View agreement"}</Button>
        {show && <Button type="button" size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer" onClick={() => window.print()}><Printer className="size-3.5" /> Print / Save PDF</Button>}
      </div>
      {show && (
        <>
          <div className="max-h-96 overflow-auto rounded-lg border border-border bg-white"><Sheet app={app} /></div>
          {createPortal(<div className="print-only"><Sheet app={app} /></div>, document.body)}
        </>
      )}
    </div>
  );
}
