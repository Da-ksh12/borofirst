import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { cn } from "@/lib/utils.ts";
import { MULTI_SEP, gridKey, splitMulti, type Field } from "../fields.ts";

/** One declarative form field: renders the right control and shows its own error. */
export function FieldInput({ field: f, required, value, error, states, onChange, values, onCell, errors }: {
  field: Field; required: boolean; value: string | boolean | undefined; error?: string; states: string[]; onChange: (v: string | boolean) => void;
  /** Needed for table fields: every saved value, and a way to change one cell. */
  values?: Record<string, string | boolean | undefined>; onCell?: (key: string, v: string) => void;
  errors?: Record<string, string>;
}) {
  const id = `f-${f.key}`;
  const wrap = cn("space-y-1.5", f.span === 2 && "sm:col-span-2");

  if (f.type === "choice") {
    return (
      <div className={wrap} data-field={f.key} role="radiogroup" aria-label={f.label}>
        <Label>{f.label}{required && <span className="text-danger"> *</span>}</Label>
        <div className="flex flex-wrap gap-2 pt-0.5">
          {(f.options ?? []).map((o) => {
            const on = value === o;
            return (
              <button
                key={o} type="button" role="radio" aria-checked={on}
                onClick={() => onChange(on ? "" : o)}
                className={cn(
                  "cursor-pointer rounded-lg border px-3 py-1.5 text-sm transition-colors",
                  on ? "border-primary bg-primary/10 font-medium text-primary" : "border-border bg-card text-foreground/80 hover:bg-muted",
                )}
              >{o}</button>
            );
          })}
        </div>
        {f.hint && !error && <p className="text-xs text-muted-foreground">{f.hint}</p>}
        {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      </div>
    );
  }

  if (f.type === "multi") {
    const picked = splitMulti(value);
    const toggle = (o: string, on: boolean) => onChange((on ? [...picked, o] : picked.filter((x) => x !== o)).join(MULTI_SEP));
    return (
      <div className={wrap} data-field={f.key} role="group" aria-label={f.label}>
        <Label>{f.label}{required && <span className="text-danger"> *</span>}</Label>
        <div className="flex flex-wrap gap-x-5 gap-y-2 pt-0.5">
          {(f.options ?? []).map((o) => (
            <div key={o} className="flex items-center gap-2">
              <Checkbox id={`${id}-${o}`} checked={picked.includes(o)} onCheckedChange={(c) => toggle(o, c === true)} />
              <Label htmlFor={`${id}-${o}`} className="text-sm font-normal">{o}</Label>
            </div>
          ))}
        </div>
        {f.hint && !error && <p className="text-xs text-muted-foreground">{f.hint}</p>}
        {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      </div>
    );
  }

  if (f.type === "grid" && f.grid) {
    const g = f.grid;
    return (
      <div className={cn(wrap, "sm:col-span-2")} data-field={f.key}>
        <Label>{f.label}</Label>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[34rem] text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-2 py-1.5 text-left font-medium">{g.rowHeader ?? ""}</th>
                {g.columns.map((c) => <th key={c.key} scope="col" className="px-2 py-1.5 text-left font-medium">{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {g.rows.map((r, i) => (
                <tr key={r} className="border-t">
                  <th scope="row" className="whitespace-nowrap px-2 py-1 text-left text-xs font-medium">{r}</th>
                  {g.columns.map((c) => {
                    const k = gridKey(f.key, i, c.key);
                    const cell = values?.[k];
                    const label = `${f.label} — ${r} — ${c.label}`;
                    return (
                      <td key={c.key} className="p-1">
                        {c.options ? (
                          <Select value={(cell as string) || undefined} onValueChange={(v) => onCell?.(k, v)}>
                            <SelectTrigger aria-label={label} className="h-8 text-xs"><SelectValue placeholder="—" /></SelectTrigger>
                            <SelectContent>{c.options.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
                          </Select>
                        ) : (
                          <Input
                            aria-label={label}
                            className="h-8 text-xs"
                            type={c.type === "number" ? "number" : c.type === "date" ? "date" : "text"}
                            inputMode={c.type === "tel" ? "numeric" : undefined}
                            maxLength={c.type === "tel" ? 10 : undefined}
                            value={(cell as string) ?? ""}
                            onChange={(e) => onCell?.(k, c.type === "tel" ? e.target.value.replace(/\D/g, "") : e.target.value)}
                          />
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {Object.keys(errors ?? {}).filter((k) => k.startsWith(`${f.key}_`)).slice(0, 1).map((k) => <p key={k} role="alert" className="text-xs text-danger">{errors![k]}</p>)}
        {f.hint && <p className="text-xs text-muted-foreground">{f.hint}</p>}
      </div>
    );
  }

  if (f.type === "checkbox") {
    return (
      <div className={wrap} data-field={f.key}>
        <div className="flex items-start gap-2.5">
          <Checkbox id={id} checked={value === true} onCheckedChange={(v) => onChange(v === true)} className="mt-0.5" aria-invalid={!!error} aria-describedby={error ? `${id}-err` : undefined} />
          <Label htmlFor={id} className="text-sm font-normal leading-snug">{f.label}{required && <span className="text-danger"> *</span>}</Label>
        </div>
        {error && <p id={`${id}-err`} role="alert" className="text-xs text-danger">{error}</p>}
      </div>
    );
  }

  return (
    <div className={wrap} data-field={f.key}>
      <Label htmlFor={id}>{f.label}{required && <span className="text-danger"> *</span>}</Label>
      {f.type === "textarea" ? (
        <Textarea id={id} rows={3} value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} aria-describedby={error ? `${id}-err` : undefined} />
      ) : f.type === "select" || f.type === "state" ? (
        <Select value={(value as string) || undefined} onValueChange={onChange}>
          <SelectTrigger id={id} aria-invalid={!!error}><SelectValue placeholder="Select…" /></SelectTrigger>
          <SelectContent>
            {(f.type === "state" ? states : f.options ?? []).map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
          </SelectContent>
        </Select>
      ) : (
        <Input
          id={id}
          type={f.type === "number" ? "number" : f.type === "date" ? "date" : f.type === "email" ? "email" : "text"}
          inputMode={f.type === "tel" ? "numeric" : undefined}
          maxLength={f.digits ?? (f.type === "tel" ? 10 : f.key === "pin_code" ? 6 : undefined)}
          readOnly={f.readOnly}
          value={(value as string) ?? ""}
          onChange={(e) => {
            let v = e.target.value;
            if (f.type === "tel" || f.key === "pin_code" || (f.digits && !f.upper)) v = v.replace(/\D/g, "");
            if (f.digits && f.upper) v = v.toUpperCase().replace(/[^A-Z0-9]/g, "");
            if (f.upper) v = v.toUpperCase();
            if (f.digits) v = v.slice(0, f.digits);
            onChange(v);
          }}
          placeholder={f.placeholder}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-err` : undefined}
          className={f.readOnly ? "bg-muted/50" : undefined}
        />
      )}
      {f.hint && !error && <p className="text-xs text-muted-foreground">{f.hint}</p>}
      {error && <p id={`${id}-err`} role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}
