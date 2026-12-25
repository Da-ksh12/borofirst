/** Small pieces shared by the hand-built screens. */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { mayExportNow } from "@/lib/export.ts";
import { useState } from "react";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Combobox } from "@/components/ui/combobox.tsx";
import { Field } from "@/components/ui/form-modal.tsx";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { notify } from "@/lib/toast.ts";

export const db = () => requireSupabase() as any;
export async function must<T = any>(q: PromiseLike<{ data: T; error: any }>): Promise<T> {
  const { data, error } = await q;
  if (error) throw toAppError(error);
  return data;
}
export const call = <T = any>(fn: string, args: Record<string, unknown> = {}) => must<T>(db().rpc(fn, args));

export const rupee = (n: number | null | undefined) => (n == null ? "—" : "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 }));
export const nice = (s: string | null | undefined) => (s ? s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : "—");
export const todayIso = () => new Date().toISOString().slice(0, 10);

export function csvDownload(name: string, rows: (string | number | null | undefined)[][]) {
  // A leading =, +, - or @ would be run as a formula by a spreadsheet.
  const safe = (v: unknown) => {
    const s = v == null ? "" : String(v);
    const t = /^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
    return `"${t.replace(/"/g, '""')}"`;
  };
  download(name, "﻿" + rows.map((r) => r.map(safe).join(",")).join("\r\n"), "text/csv;charset=utf-8");
}
export function download(name: string, content: string, type: string) {
  if (!mayExportNow()) return;
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** Runs an action, shows the outcome, and reports whether it worked. */
export function useRunner(after: () => void) {
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      notify.success(done);
      after();
      return true;
    } catch (e) {
      notify.error(toAppError(e).message, "Could not save");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

type Opt = [string, string];
export function Text({ label, value, onChange, type, hint, area, required }: {
  label: string; value: string; onChange: (v: string) => void; type?: string; hint?: string; area?: boolean; required?: boolean;
}) {
  return (
    <Field label={label} hint={hint} required={required} className={area ? "sm:col-span-full" : ""}>
      {area
        ? <Textarea aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="min-h-16 text-sm" />
        : <Input aria-label={label} type={type ?? "text"} value={value} onChange={(e) => onChange(e.target.value)} className="h-9 text-sm" />}
    </Field>
  );
}
export function Pick({ label, value, onChange, options, required, placeholder }: {
  label: string; value: string; onChange: (v: string) => void; options: Opt[]; required?: boolean; placeholder?: string;
}) {
  return (
    <Field label={label} required={required}>
      <Select value={value || "__none"} onValueChange={(v) => onChange(v === "__none" ? "" : v)}>
        <SelectTrigger className="h-9 w-full text-sm" aria-label={label}><SelectValue /></SelectTrigger>
        <SelectContent className="max-h-64">
          <SelectItem value="__none">{placeholder ?? "Select…"}</SelectItem>
          {options.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
        </SelectContent>
      </Select>
    </Field>
  );
}
export function Search({ label, value, onChange, options, required }: {
  label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string; hint?: string }[]; required?: boolean;
}) {
  return (
    <Field label={label} required={required}>
      <Combobox options={options} value={value} onChange={onChange} placeholder={`Select ${label.toLowerCase()}`} searchPlaceholder="Search…" emptyText="Nothing to choose yet." />
    </Field>
  );
}
