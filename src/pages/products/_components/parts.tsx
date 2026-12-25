/** Editing pieces shared by the product page and the add-product steps. */
import { useMemo, useState } from "react";
import { Plus, Trash2, Search } from "lucide-react";
import { Input } from "@/components/ui/input.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Field } from "@/components/ui/form-modal.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useDocumentTypes, type Conditions, type WrittenCondition } from "@/data/product-detail.ts";

export const CUSTOMER_TYPES: [string, string][] = [
  ["salaried", "Salaried"], ["cash_salaried", "Cash salaried"], ["sep", "Self-employed professional"],
  ["senp", "Self-employed business"], ["nri", "NRI"], ["pensioner", "Pensioner"],
];
export const customerTypeLabel = (v: string) => CUSTOMER_TYPES.find((t) => t[0] === v)?.[1] ?? v;

export const money = (n: number | null | undefined) => {
  if (n == null) return null;
  const trim = (x: number) => String(Number(x.toFixed(2)));
  if (n >= 1e7) return `₹${trim(n / 1e7)} Cr`;
  if (n >= 1e5) return `₹${trim(n / 1e5)} L`;
  return `₹${Number(n).toLocaleString("en-IN")}`;
};
export const range = (a: string | null, b: string | null, unit = "") =>
  a == null && b == null ? "Not set" : `${a ?? "Any"} – ${b ?? "No limit"}${unit}`;

export function Panel({ title, hint, action, children }: { title: string; hint?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function CustomerTypePicker({ value, onChange, disabled }: { value: string[]; onChange: (v: string[]) => void; disabled?: boolean }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-xs font-medium">Who can apply <span className="font-normal text-muted-foreground">(none ticked = anyone)</span></legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {CUSTOMER_TYPES.map(([v, label]) => (
          <label key={v} className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
            <Checkbox disabled={disabled} checked={value.includes(v)} onCheckedChange={(c) => onChange(c === true ? [...value, v] : value.filter((x) => x !== v))} />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const NUMBER_FIELDS: { key: keyof Conditions; label: string; placeholder: string }[] = [
  { key: "minAge", label: "Minimum age (years)", placeholder: "21" },
  { key: "maxAge", label: "Maximum age (years)", placeholder: "65" },
  { key: "minIncome", label: "Minimum monthly income (₹)", placeholder: "25000" },
  { key: "minCibil", label: "Minimum CIBIL score", placeholder: "700" },
  { key: "maxLtv", label: "Maximum loan to value (%)", placeholder: "80" },
];

export function ConditionFields({ values, onChange, errors, disabled }: {
  values: Conditions; onChange: (v: Conditions) => void; errors: Partial<Record<keyof Conditions, string>>; disabled?: boolean;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {NUMBER_FIELDS.map((f) => (
        <Field key={f.key} label={f.label} error={errors[f.key]}>
          <Input value={values[f.key]} inputMode="decimal" disabled={disabled} placeholder={f.placeholder} className="h-9 text-sm"
            aria-invalid={!!errors[f.key]} onChange={(e) => onChange({ ...values, [f.key]: e.target.value })} />
        </Field>
      ))}
    </div>
  );
}

export function WrittenConditions({ value, onChange, disabled }: { value: WrittenCondition[]; onChange: (v: WrittenCondition[]) => void; disabled?: boolean }) {
  const [text, setText] = useState("");
  const add = () => { if (!text.trim()) return; onChange([...value, { text: text.trim(), must: true }]); setText(""); };
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium">Other conditions, in words</p>
      {value.length === 0 && <p className="text-xs text-muted-foreground">None added.</p>}
      <ul className="space-y-1.5">
        {value.map((w, i) => (
          <li key={w.id ?? `new-${i}`} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
            <span className="min-w-0 flex-1">{w.text}</span>
            <button type="button" disabled={disabled} onClick={() => onChange(value.map((x, j) => (j === i ? { ...x, must: !x.must } : x)))}
              className="cursor-pointer rounded-full border border-border px-2 py-0.5 text-[11px] font-medium disabled:cursor-default">
              {w.must ? "Must have" : "Preferred"}
            </button>
            {!disabled && (
              <button type="button" aria-label="Remove condition" onClick={() => onChange(value.filter((_, j) => j !== i))} className="cursor-pointer rounded p-1 text-muted-foreground hover:text-danger">
                <Trash2 className="size-3.5" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {!disabled && (
        <div className="flex gap-2">
          <Input value={text} onChange={(e) => setText(e.target.value)} className="h-9 text-sm" aria-label="New condition"
            placeholder="e.g. Business must be running for 3 years"
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
          <Button type="button" variant="outline" size="sm" className="h-9 cursor-pointer gap-1.5" onClick={add}><Plus className="size-3.5" /> Add</Button>
        </div>
      )}
    </div>
  );
}

/** `value`: document type id → required (true) or optional (false). */
export function DocumentPicker({ value, onChange }: { value: Record<string, boolean>; onChange: (v: Record<string, boolean>) => void }) {
  const types = useDocumentTypes();
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const all = (types.data ?? []).filter((t) => t.name.toLowerCase().includes(q.trim().toLowerCase()));
    return [...all].sort((a, b) => Number(b.id in value) - Number(a.id in value) || a.name.localeCompare(b.name));
  }, [types.data, q, value]);
  const count = Object.keys(value).length;
  const required = Object.values(value).filter(Boolean).length;

  if (types.isLoading) return <Skeleton className="h-48 w-full" />;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search documents…" aria-label="Search documents" className="h-9 pl-8 text-sm" />
        </div>
        <p className="text-xs text-muted-foreground">{count} chosen · {required} required · {count - required} optional</p>
      </div>
      <ul className="grid max-h-80 gap-1.5 overflow-y-auto sm:grid-cols-2">
        {list.map((t) => {
          const on = t.id in value;
          return (
            <li key={t.id} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${on ? "border-primary/40 bg-primary/5" : "border-border"}`}>
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                <Checkbox checked={on} onCheckedChange={(c) => {
                  const next = { ...value };
                  if (c === true) next[t.id] = true; else delete next[t.id];
                  onChange(next);
                }} />
                <span className="truncate">{t.name}</span>
              </label>
              {on && (
                <button type="button" onClick={() => onChange({ ...value, [t.id]: !value[t.id] })}
                  className="cursor-pointer rounded-full border border-border bg-card px-2 py-0.5 text-[11px] font-medium">
                  {value[t.id] ? "Required" : "Optional"}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
