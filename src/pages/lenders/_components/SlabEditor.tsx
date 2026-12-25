/**
 * The slab table used for FOIR, LTV and payout on a product policy: each row is
 * "from ₹X to ₹Y → percent → tenure" (payout: "→ percent or flat ₹"). Add as many rows as the
 * bank's grid has. The next slab starts where the one above it ends; "to" empty means "and above".
 */
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { newSlabRow, slabGaps, validateSlabRows, type SlabKind, type SlabRow } from "@/lib/lender-validation.ts";

const COPY: Record<SlabKind, { basis: string; percent: string; last: string; empty: string }> = {
  foir: { basis: "Monthly income", percent: "FOIR %", last: "Max tenure (months)", empty: "No income slabs. The single maximum FOIR above applies to everyone." },
  ltv: { basis: "Loan amount", percent: "LTV %", last: "Max tenure (months)", empty: "No amount slabs. The single maximum LTV above applies to every loan." },
  payout: { basis: "Loan amount", percent: "Payout %", last: "Or flat ₹", empty: "No payout slabs. Invoices use the commission rule from Commission Management." },
};

const digits = (v: string) => v.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
const whole = (v: string) => v.replace(/\D/g, "").slice(0, 3);

type Props = {
  kind: SlabKind; rows: SlabRow[]; onChange: (rows: SlabRow[]) => void; errors: (string | undefined)[];
  /** Name used by screen readers, e.g. "FOIR slabs". */
  label: string;
};

export default function SlabEditor({ kind, rows, onChange, errors, label }: Props) {
  const c = COPY[kind];
  const set = (key: number, patch: Partial<SlabRow>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const add = () => {
    const prev = [...rows].reverse().find((r) => r.to.trim());
    onChange([...rows, newSlabRow(prev?.to.trim() ?? (rows.length ? "" : "0"))]);
  };
  const gaps = rows.length ? slabGaps(validateSlabRows(rows, kind).clean) : [];

  return (
    <div className="space-y-2" role="group" aria-label={label}>
      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">{c.empty}</p>
      ) : (
        <>
          <div className="hidden grid-cols-[1fr_1fr_5.5rem_7rem_2rem] gap-2 px-0.5 text-[11px] font-medium text-muted-foreground sm:grid">
            <span>{c.basis} from (₹)</span><span>to (₹) — empty = and above</span><span>{c.percent}</span><span>{c.last}</span><span />
          </div>
          <ul className="space-y-2">
            {rows.map((r, i) => (
              <li key={r.key}>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_5.5rem_7rem_2rem]">
                  <Input value={r.from} onChange={(e) => set(r.key, { from: digits(e.target.value) })} inputMode="decimal" placeholder={`${c.basis} from ₹`}
                    aria-label={`${label}, slab ${i + 1}: ${c.basis.toLowerCase()} from`} aria-invalid={!!errors[i]} className="h-9 text-sm" />
                  <Input value={r.to} onChange={(e) => set(r.key, { to: digits(e.target.value) })} inputMode="decimal" placeholder="to ₹ (empty = and above)"
                    aria-label={`${label}, slab ${i + 1}: to`} aria-invalid={!!errors[i]} className="h-9 text-sm" />
                  <Input value={r.percent} onChange={(e) => set(r.key, { percent: digits(e.target.value) })} inputMode="decimal" placeholder={c.percent}
                    aria-label={`${label}, slab ${i + 1}: ${c.percent}`} aria-invalid={!!errors[i]} className="h-9 text-sm" />
                  {kind === "payout" ? (
                    <Input value={r.fixed} onChange={(e) => set(r.key, { fixed: digits(e.target.value) })} inputMode="decimal" placeholder="Flat ₹"
                      aria-label={`${label}, slab ${i + 1}: flat amount`} aria-invalid={!!errors[i]} className="h-9 text-sm" />
                  ) : (
                    <Input value={r.tenure} onChange={(e) => set(r.key, { tenure: whole(e.target.value) })} inputMode="numeric" placeholder="Tenure (months)"
                      aria-label={`${label}, slab ${i + 1}: maximum tenure in months`} aria-invalid={!!errors[i]} className="h-9 text-sm" />
                  )}
                  <Button type="button" size="icon" variant="ghost" aria-label={`Remove ${label} slab ${i + 1}`} className="col-span-2 size-9 cursor-pointer justify-self-end text-danger hover:text-danger sm:col-span-1"
                    onClick={() => onChange(rows.filter((x) => x.key !== r.key))}><Trash2 className="size-4" /></Button>
                </div>
                {errors[i] && <p role="alert" className="mt-1 text-xs text-danger">{errors[i]}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
      {gaps.length > 0 && (
        <p className="text-[11px] text-warning-fg">No slab covers {gaps.join(" and ")}. For those amounts the single maximum applies.</p>
      )}
      <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5 text-xs cursor-pointer" onClick={add}><Plus className="size-3.5" /> Add slab</Button>
    </div>
  );
}
