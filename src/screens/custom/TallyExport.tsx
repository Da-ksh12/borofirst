/**
 * The posted books as a Tally import file (XML: ledgers, then journal vouchers),
 * or as a plain spreadsheet. One-way: nothing is read back from Tally.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { Download } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button.tsx";
import { FormError } from "@/components/ui/form-modal.tsx";
import { Panel } from "@/pages/products/_components/parts.tsx";
import { toAppError } from "@/lib/errors.ts";
import { db, must, rupee, csvDownload, download, Text } from "./shared.tsx";

import { useCanExport } from "@/permissions/exports.ts";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const GROUP: Record<string, string> = { asset: "Current Assets", liability: "Current Liabilities", income: "Indirect Incomes", expense: "Indirect Expenses", equity: "Capital Account" };

export function tallyXml(entries: any[]): string {
  const ledgers = new Map<string, string>();
  for (const e of entries) for (const l of e.journal_lines ?? []) {
    const a = l.ledger_accounts;
    ledgers.set(a.name, a.code === "1000" ? "Bank Accounts" : GROUP[a.account_type] ?? "Suspense A/c");
  }
  const masters = [...ledgers].map(([name, parent]) =>
    `<TALLYMESSAGE><LEDGER NAME="${esc(name)}" ACTION="Create"><NAME>${esc(name)}</NAME><PARENT>${esc(parent)}</PARENT></LEDGER></TALLYMESSAGE>`);
  const vouchers = entries.map((e) => {
    // Tally's sign convention: debits are negative with ISDEEMEDPOSITIVE = Yes.
    const lines = (e.journal_lines ?? []).map((l: any) =>
      `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${esc(l.ledger_accounts.name)}</LEDGERNAME><ISDEEMEDPOSITIVE>${l.entry_type === "debit" ? "Yes" : "No"}</ISDEEMEDPOSITIVE><AMOUNT>${l.entry_type === "debit" ? "-" : ""}${Number(l.amount).toFixed(2)}</AMOUNT></ALLLEDGERENTRIES.LIST>`).join("");
    return `<TALLYMESSAGE><VOUCHER VCHTYPE="Journal" ACTION="Create"><DATE>${String(e.entry_date).replace(/-/g, "")}</DATE><VOUCHERTYPENAME>Journal</VOUCHERTYPENAME><VOUCHERNUMBER>${esc(e.entry_number)}</VOUCHERNUMBER><NARRATION>${esc(e.narration ?? "")}</NARRATION>${lines}</VOUCHER></TALLYMESSAGE>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?><ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>All Masters</REPORTNAME></REQUESTDESC><REQUESTDATA>${masters.join("")}${vouchers.join("")}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
}

export default function TallyExport() {
  const canExport = useCanExport();
  const [from, setFrom] = useState(new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10));
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const q = useQuery({
    queryKey: ["screen", "tally", from, to],
    queryFn: () => must<any[]>(db().from("journal_entries").select("entry_number,entry_date,narration,journal_lines(amount,entry_type,ledger_accounts(code,name,account_type))").eq("is_posted", true).gte("entry_date", from).lte("entry_date", to).order("entry_date").limit(5000)),
  });
  const total = (q.data ?? []).reduce((a, e) => a + (e.journal_lines ?? []).filter((l: any) => l.entry_type === "debit").reduce((b: number, l: any) => b + Number(l.amount), 0), 0);
  const csv = () => csvDownload(`books-${from}-to-${to}.csv`, [
    ["Voucher", "Date", "Narration", "Ledger", "Debit", "Credit"],
    ...(q.data ?? []).flatMap((e) => (e.journal_lines ?? []).map((l: any) => [e.entry_number, e.entry_date, e.narration, l.ledger_accounts.name, l.entry_type === "debit" ? l.amount : "", l.entry_type === "credit" ? l.amount : ""])),
  ]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Text label="From" type="date" value={from} onChange={setFrom} />
        <Text label="To" type="date" value={to} onChange={setTo} />
      </div>
      {q.error && <FormError>{toAppError(q.error).message}</FormError>}
      <Panel title="Export" hint={q.isLoading ? "Counting…" : `${q.data?.length ?? 0} journal entries · ${rupee(total)}`}>
        <div className="flex flex-wrap gap-2">
          {canExport && (<Button size="sm" className="gap-1.5 text-xs cursor-pointer" disabled={!q.data?.length} onClick={() => download(`tally-${from}-to-${to}.xml`, tallyXml(q.data!), "application/xml")}><Download className="size-3.5" /> Download Tally XML</Button>)}
          {canExport && (<Button size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer" disabled={!q.data?.length} onClick={csv}><Download className="size-3.5" /> Download spreadsheet</Button>)}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">In Tally: Import → Data (or Gateway of Tally → Import of Data) and choose the XML file. Try it on a copy of your company first; ledger groups may need changing to match your chart.</p>
      </Panel>
    </div>
  );
}
