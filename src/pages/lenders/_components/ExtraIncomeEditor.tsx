/**
 * Income the bank counts on top of salary and how much of it: for example rental income at 50%,
 * bonus at 100%. One row per kind; pick from the usual kinds or type your own.
 */
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { newExtraRow, type ExtraIncomeRow } from "@/lib/lender-validation.ts";

const USUAL_EXTRA_INCOME = [
  "Rental income", "Bonus / incentive", "Agricultural income", "Pension", "Interest / dividend income",
  "Overtime / allowances", "Second job / part-time income", "Co-applicant's income", "Other income",
];

const digits = (v: string) => v.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");

type Props = { rows: ExtraIncomeRow[]; onChange: (rows: ExtraIncomeRow[]) => void; errors: (string | undefined)[] };

export default function ExtraIncomeEditor({ rows, onChange, errors }: Props) {
  const set = (key: number, patch: Partial<ExtraIncomeRow>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const have = new Set(rows.map((r) => r.type.trim().toLowerCase()));
  const quick = USUAL_EXTRA_INCOME.filter((k) => !have.has(k.toLowerCase()));

  return (
    <div className="space-y-2" role="group" aria-label="Additional income">
      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
          Nothing added. Only the income on the application is counted for this product.
        </p>
      ) : (
        <>
          <div className="hidden grid-cols-[1.4fr_6rem_1.2fr_2rem] gap-2 px-0.5 text-[11px] font-medium text-muted-foreground sm:grid">
            <span>Income</span><span>Counted %</span><span>Condition (optional)</span><span />
          </div>
          <ul className="space-y-2">
            {rows.map((r, i) => (
              <li key={r.key}>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1.4fr_6rem_1.2fr_2rem]">
                  <Input value={r.type} onChange={(e) => set(r.key, { type: e.target.value })} placeholder="Income, like Rental income" aria-label={`Additional income ${i + 1}: name`}
                    aria-invalid={!!errors[i]} className="col-span-2 h-9 text-sm sm:col-span-1" />
                  <Input value={r.percent} onChange={(e) => set(r.key, { percent: digits(e.target.value) })} inputMode="decimal" placeholder="Counted %" aria-label={`Additional income ${i + 1}: share counted`}
                    aria-invalid={!!errors[i]} className="h-9 text-sm" />
                  <Input value={r.note} onChange={(e) => set(r.key, { note: e.target.value })} placeholder="e.g. 2 years' proof" aria-label={`Additional income ${i + 1}: condition`} className="h-9 text-sm" />
                  <Button type="button" size="icon" variant="ghost" aria-label={`Remove additional income ${i + 1}`} className="col-span-2 size-9 cursor-pointer justify-self-end text-danger hover:text-danger sm:col-span-1"
                    onClick={() => onChange(rows.filter((x) => x.key !== r.key))}><Trash2 className="size-4" /></Button>
                </div>
                {errors[i] && <p role="alert" className="mt-1 text-xs text-danger">{errors[i]}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {quick.slice(0, 6).map((k) => (
          <Button key={k} type="button" size="sm" variant="outline" className="h-7 gap-1 text-[11px] cursor-pointer" onClick={() => onChange([...rows, newExtraRow(k)])}>
            <Plus className="size-3" /> {k}
          </Button>
        ))}
        <Button type="button" size="sm" variant="ghost" className="h-7 gap-1 text-[11px] cursor-pointer" onClick={() => onChange([...rows, newExtraRow()])}><Plus className="size-3" /> Other…</Button>
      </div>
    </div>
  );
}
