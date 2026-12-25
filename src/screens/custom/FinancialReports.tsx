/**
 * Profit and loss, cash movement and balances, read straight from the ledger so
 * they agree with the books; money due from invoices; branch comparison from
 * disbursed files.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { FormError } from "@/components/ui/form-modal.tsx";
import { Panel } from "@/pages/products/_components/parts.tsx";
import { toAppError } from "@/lib/errors.ts";
import { db, must, rupee, csvDownload, Text } from "./shared.tsx";
import { readAllPages } from "@/data/client.ts";

import { useCanExport } from "@/permissions/exports.ts";
const yearStart = () => {
  const d = new Date();
  return `${d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1}-04-01`;
};

export default function FinancialReports() {
  const canExport = useCanExport();
  const [from, setFrom] = useState(yearStart());
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const q = useQuery({
    queryKey: ["screen", "fin-reports", from, to],
    queryFn: async () => {
      const [lines, expenses, invoices, files] = await Promise.all([
        // Every page: one request stops at 1,000 rows, which would leave lines out of the totals.
        readAllPages<any>((a, b) => db().from("journal_lines").select("id,amount,entry_type,ledger_accounts(code,name,account_type),journal_entries!inner(entry_date,is_posted)").gte("journal_entries.entry_date", from).lte("journal_entries.entry_date", to).eq("journal_entries.is_posted", true).order("id").range(a, b)),
        readAllPages<any>((a, b) => db().from("expenses").select("id,amount,category,expense_date,status").gte("expense_date", from).lte("expense_date", to).order("id").range(a, b)),
        must<any[]>(db().from("invoices").select("total_amount,received_amount,status,due_date,lenders(name),credit_notes(total_amount)").is("deleted_at", null).in("status", ["raised", "sent", "partially_paid"])),
        readAllPages<any>((a, b) => db().from("applications").select("id,disbursed_amount,org_units!applications_org_unit_id_fkey(name)").gt("disbursed_amount", 0).is("deleted_at", null).order("id").range(a, b)),
      ]);
      return { lines, expenses, invoices, files };
    },
  });

  const r = useMemo(() => {
    if (!q.data) return null;
    const account = new Map<string, { code: string; name: string; type: string; debit: number; credit: number }>();
    for (const l of q.data.lines) {
      const a = l.ledger_accounts;
      if (!a) continue;
      const row = account.get(a.code) ?? { code: a.code, name: a.name, type: a.account_type, debit: 0, credit: 0 };
      row[l.entry_type as "debit" | "credit"] += Number(l.amount);
      account.set(a.code, row);
    }
    const accounts = [...account.values()].sort((a, b) => a.code.localeCompare(b.code));
    const income = accounts.filter((a) => a.type === "income").map((a) => [a.name, a.credit - a.debit] as [string, number]);
    const ledgerCost = accounts.filter((a) => a.type === "expense").map((a) => [a.name, a.debit - a.credit] as [string, number]);
    // Expenses recorded in Expense Management are not posted to the ledger, so they are listed with it.
    const byCategory = new Map<string, number>();
    for (const e of q.data.expenses) if (!["rejected", "cancelled"].includes(e.status)) byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + Number(e.amount));
    const costs = [...ledgerCost, ...[...byCategory].map(([k, v]) => [`Office: ${k.replace(/_/g, " ")}`, v] as [string, number])];
    const bank = account.get("1000");
    const due = new Map<string, number>();
    // What is still due = the invoice, less what the bank paid (TDS it kept included), less credit notes.
    for (const i of q.data.invoices) {
      const credited = (i.credit_notes ?? []).reduce((a: number, c: any) => a + Number(c.total_amount), 0);
      const left = Math.round((Number(i.total_amount) - Number(i.received_amount) - credited) * 100) / 100;
      if (left > 0) due.set(i.lenders?.name ?? "—", (due.get(i.lenders?.name ?? "—") ?? 0) + left);
    }
    const branch = new Map<string, [number, number]>();
    for (const f of q.data.files) {
      const k = f.org_units?.name ?? "No branch";
      const [n, v] = branch.get(k) ?? [0, 0];
      branch.set(k, [n + 1, v + Number(f.disbursed_amount)]);
    }
    const total = (list: [string, number][]) => list.reduce((a, [, v]) => a + v, 0);
    return {
      accounts, income, costs, incomeTotal: total(income), costTotal: total(costs),
      cashIn: bank?.debit ?? 0, cashOut: bank?.credit ?? 0,
      due: [...due].sort((a, b) => b[1] - a[1]), branch: [...branch].sort((a, b) => b[1][1] - a[1][1]),
    };
  }, [q.data]);

  const list = (rows: [string, number][], empty: string) => rows.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : (
    <ul className="divide-y divide-border text-sm">{rows.map(([k, v]) => <li key={k} className="flex justify-between gap-3 py-1.5"><span>{k}</span><span className="tabular-nums">{rupee(v)}</span></li>)}</ul>
  );
  const exportAll = () => r && csvDownload(`financial-report-${from}-to-${to}.csv`, [
    ["Section", "Item", "Amount"],
    ...r.income.map(([k, v]) => ["Income", k, v]), ...r.costs.map(([k, v]) => ["Cost", k, v]),
    ["Result", "Profit / loss", r.incomeTotal - r.costTotal], ["Cash", "Money in", r.cashIn], ["Cash", "Money out", r.cashOut],
    ...r.due.map(([k, v]) => ["Due from banks", k, v]), ...r.branch.map(([k, [, v]]) => ["Disbursed by branch", k, v]),
    ...r.accounts.map((a) => ["Trial balance", `${a.code} ${a.name}`, a.debit - a.credit]),
  ]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <Text label="From" type="date" value={from} onChange={setFrom} />
          <Text label="To" type="date" value={to} onChange={setTo} />
        </div>
        {canExport && (<Button size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer" disabled={!r} onClick={() => void exportAll()}><Download className="size-3.5" /> Download</Button>)}
      </div>
      {q.error ? <FormError>{toAppError(q.error).message}</FormError> : !r ? <Skeleton className="h-64 w-full" /> : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Profit and loss" hint={`Income ${rupee(r.incomeTotal)} · Costs ${rupee(r.costTotal)} · ${r.incomeTotal >= r.costTotal ? "Profit" : "Loss"} ${rupee(Math.abs(r.incomeTotal - r.costTotal))}`}>
            <p className="text-xs font-semibold text-muted-foreground">Income</p>{list(r.income, "No income booked in this period.")}
            <p className="mt-3 text-xs font-semibold text-muted-foreground">Costs</p>{list(r.costs, "No costs recorded in this period.")}
          </Panel>
          <Panel title="Cash movement" hint="Company bank account, from the books">
            {list([["Money in", r.cashIn], ["Money out", r.cashOut], ["Net change", r.cashIn - r.cashOut]], "")}
          </Panel>
          <Panel title="Due from banks" hint="Approved invoices not yet settled">{list(r.due, "Nothing is outstanding.")}</Panel>
          <Panel title="Branch comparison" hint="Loans disbursed, all time">
            {list(r.branch.map(([k, [n, v]]) => [`${k} (${n} file${n === 1 ? "" : "s"})`, v] as [string, number]), "No disbursements yet.")}
          </Panel>
        </div>
      )}
    </div>
  );
}
