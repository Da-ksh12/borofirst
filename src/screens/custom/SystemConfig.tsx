/** Company details, financial year, time zone, and the numbering formats. */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { FormError } from "@/components/ui/form-modal.tsx";
import { Panel } from "@/pages/products/_components/parts.tsx";
import { useAuthContext } from "@/hooks/use-iam.ts";
import { toAppError } from "@/lib/errors.ts";
import { db, must, nice, useRunner, Text, Pick } from "./shared.tsx";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export default function SystemConfig() {
  const auth = useAuthContext();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["screen", "system"],
    queryFn: async () => {
      const company = (await must<any[]>(db().from("companies").select("*").is("deleted_at", null).order("created_at").limit(1)))[0];
      const [series, zone] = await Promise.all([
        must<any[]>(db().from("number_series").select("*").eq("company_id", company.id).eq("is_active", true).order("series_type")),
        must<any>(db().from("settings").select("id,value").eq("company_id", company.id).eq("category", "system").eq("key", "timezone").maybeSingle()),
      ]);
      return { company, series, zone };
    },
  });
  const [f, setF] = useState<any>(null);
  const [formats, setFormats] = useState<Record<string, { prefix: string; padding: string }>>({});
  useEffect(() => {
    if (!q.data) return;
    const c = q.data.company;
    setF({
      legal_name: c.legal_name ?? "", trade_name: c.trade_name ?? "", cin: c.cin ?? "", website: c.website ?? "", contact_email: c.contact_email ?? "",
      contact_phone: c.contact_phone ?? "", corporate_address: c.corporate_address ?? "", month: String(c.financial_year_start_month ?? 4), timezone: q.data.zone?.value?.zone ?? "Asia/Kolkata",
    });
    setFormats(Object.fromEntries(q.data.series.map((s) => [s.id, { prefix: s.prefix, padding: String(s.padding) }])));
  }, [q.data]);
  const { busy, run } = useRunner(() => void qc.invalidateQueries({ queryKey: ["screen", "system"] }));

  if (q.error) return <FormError>{toAppError(q.error).message}</FormError>;
  if (!q.data || !f) return <Skeleton className="h-64 w-full" />;
  const set = (k: string) => (v: string) => setF({ ...f, [k]: v });

  const saveCompany = () => run(async () => {
    if (!f.legal_name.trim()) throw new Error("Enter the legal name.");
    if (f.cin && !/^[A-Z0-9]{21}$/.test(f.cin.trim().toUpperCase())) throw new Error("CIN is 21 letters and numbers.");
    const rows = await must<any[]>(db().from("companies").update({
      legal_name: f.legal_name.trim(), trade_name: f.trade_name || null, cin: f.cin.trim().toUpperCase() || null, website: f.website || null,
      contact_email: f.contact_email || null, contact_phone: f.contact_phone || null, corporate_address: f.corporate_address || null,
      financial_year_start_month: Number(f.month), updated_by: auth?.user.id,
    }).eq("id", q.data.company.id).select("id"));
    if (!rows.length) throw new Error("Only an administrator can change this.");
    const value = { zone: f.timezone };
    await must(q.data.zone
      ? db().from("settings").update({ value }).eq("id", q.data.zone.id)
      : db().from("settings").insert({ company_id: q.data.company.id, category: "system", key: "timezone", value, data_type: "json", created_by: auth?.user.id }));
  }, "Saved");

  const saveFormat = (s: any) => run(async () => {
    const v = formats[s.id]!;
    const padding = Number(v.padding);
    if (!Number.isInteger(padding) || padding < 1 || padding > 12) throw new Error("Digits must be between 1 and 12.");
    await must(db().from("number_series").update({ prefix: v.prefix, padding }).eq("id", s.id));
  }, "Format saved");

  return (
    <div className="space-y-4">
      <Panel title="Company and preferences" action={<Button size="sm" className="text-xs cursor-pointer" disabled={busy} onClick={() => void saveCompany()}>Save</Button>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Text label="Legal name" required value={f.legal_name} onChange={set("legal_name")} />
          <Text label="Trading name" value={f.trade_name} onChange={set("trade_name")} />
          <Text label="CIN" value={f.cin} onChange={set("cin")} />
          <Text label="Website" value={f.website} onChange={set("website")} />
          <Text label="Contact email" value={f.contact_email} onChange={set("contact_email")} />
          <Text label="Contact phone" value={f.contact_phone} onChange={set("contact_phone")} />
          <Pick label="Financial year starts in" value={f.month} onChange={(v) => set("month")(v || "4")} options={MONTHS.map((m, i) => [String(i + 1), m])} />
          <Pick label="Time zone" value={f.timezone} onChange={(v) => set("timezone")(v || "Asia/Kolkata")} options={[["Asia/Kolkata", "India (IST)"], ["Asia/Dubai", "Gulf"], ["UTC", "UTC"]]} />
          <Text label="Corporate address" area value={f.corporate_address} onChange={set("corporate_address")} />
        </div>
        <p className="mt-2 text-xs text-muted-foreground">GSTIN, PAN and the receiving bank account are under Invoices to Banks → Billing details.</p>
      </Panel>
      <Panel title="Numbering formats" hint="Applies to numbers issued from now on; earlier ones keep their format.">
        <ul className="space-y-2">
          {q.data.series.map((s) => {
            const v = formats[s.id] ?? { prefix: s.prefix, padding: String(s.padding) };
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-48">{nice(s.series_type)}</span>
                <Input aria-label={`${s.series_type} prefix`} value={v.prefix} onChange={(e) => setFormats({ ...formats, [s.id]: { ...v, prefix: e.target.value } })} className="h-8 w-40 font-mono text-sm" />
                <Input aria-label={`${s.series_type} digits`} inputMode="numeric" value={v.padding} onChange={(e) => setFormats({ ...formats, [s.id]: { ...v, padding: e.target.value } })} className="h-8 w-16 text-sm" />
                <span className="text-xs text-muted-foreground">next: {v.prefix}{String(Number(s.current_value) + 1).padStart(Number(v.padding) || 1, "0")}</span>
                <Button size="sm" variant="outline" className="h-8 text-xs cursor-pointer" disabled={busy || (v.prefix === s.prefix && v.padding === String(s.padding))} onClick={() => void saveFormat(s)}>Save</Button>
              </li>
            );
          })}
        </ul>
      </Panel>
    </div>
  );
}
