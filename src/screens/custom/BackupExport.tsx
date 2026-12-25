/** Download records as CSV files — a copy the business holds itself. Respects the person's own access. */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { Download, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { requireSupabase } from "@/supabase/client.ts";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";

import { useCanExport } from "@/permissions/exports.ts";
import { mayExportNow } from "@/lib/export.ts";
const SETS: [table: string, label: string][] = [
  ["leads", "Leads"], ["customers", "Customers"], ["applications", "Loan applications"], ["partners", "Channel partners"],
  ["employees", "Employees"], ["lenders", "Banks & lenders"], ["products", "Products"], ["disbursements", "Disbursements"],
  ["invoices", "Invoices"], ["payouts", "Payouts"], ["followups", "Follow-ups"], ["tickets", "Tickets"],
];

const cell = (v: unknown) => {
  const s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  // A value starting with = + - @ would run as a formula when opened in Excel.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

export default function BackupExport() {
  const canExport = useCanExport();
  const [busy, setBusy] = useState<string | null>(null);
  const download = async (table: string, label: string) => {
    if (!mayExportNow()) return;
    setBusy(table);
    try {
      const rows: any[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await (requireSupabase() as any).from(table).select("*").range(from, from + 999);
        if (error) throw toAppError(error);
        rows.push(...(data ?? []));
        if (!data || data.length < 1000) break;
      }
      if (!rows.length) { notify.info(`${label}: there are no records to download yet`); return; }
      const keys = Object.keys(rows[0]);
      const csv = [keys.map(cell).join(","), ...rows.map((r) => keys.map((k) => cell(r[k])).join(","))].join("\r\n");
      const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: `borofirst-${table}-${new Date().toISOString().slice(0, 10)}.csv` });
      a.click();
      URL.revokeObjectURL(url);
      notify.success(`${label}: ${rows.length} record(s) downloaded`);
    } catch (e) {
      notify.error(e, "Download failed");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      <p className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        These files contain personal data. Keep them on a secure computer and delete them when no longer needed. Full database backups are taken by Supabase (Dashboard → Database → Backups).
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {SETS.map(([t, l]) => (
          <div key={t} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
            <span className="text-sm font-medium">{l}</span>
            {canExport && (<Button size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer" disabled={!!busy} onClick={() => void download(t, l)}>
              {busy === t ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />} CSV
            </Button>)}
          </div>
        ))}
      </div>
    </div>
  );
}
