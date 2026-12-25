/** Which banks offer the chosen product, and whether this enquiry fits each one's limits. */
import { Check, X } from "lucide-react";
import { useLenderProducts, type LenderProduct } from "@/data/lenders.ts";
import type { Product } from "@/data/products.ts";
import { customerTypeLabel, money } from "@/pages/products/_components/parts.tsx";

function reasons(b: LenderProduct, amount: number | null, income: number | null): string[] {
  const why: string[] = [];
  if (amount != null && b.min_amount != null && amount < b.min_amount) why.push(`needs at least ${money(b.min_amount)}`);
  if (amount != null && b.max_amount != null && amount > b.max_amount) why.push(`lends up to ${money(b.max_amount)}`);
  if (income != null && b.min_monthly_income != null && income < b.min_monthly_income) why.push(`needs income of ${money(b.min_monthly_income)}`);
  return why;
}

export default function BankFit({ product, amount, income, customerType }: {
  product: Product; amount: number | null; income: number | null; customerType: string;
}) {
  const q = useLenderProducts();
  const banks = (q.data ?? [])
    .filter((b) => b.product_id === product.id && b.is_active)
    .map((b) => ({ b, why: reasons(b, amount, income) }))
    .sort((x, y) => x.why.length - y.why.length);
  const allowed = product.applicable_categories ?? [];
  const wrongType = customerType && allowed.length > 0 && !allowed.includes(customerType);

  if (q.isLoading) return <p className="text-xs text-muted-foreground">Checking banks…</p>;
  return (
    <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3" aria-live="polite">
      {wrongType && <p className="text-xs font-medium text-danger">This product is for {allowed.map(customerTypeLabel).join(", ").toLowerCase()} applicants.</p>}
      {banks.length === 0 ? (
        <p className="text-xs text-muted-foreground">No bank is set up for this product yet.</p>
      ) : (
        <>
          <p className="text-xs font-semibold">{banks.filter((x) => !x.why.length).length} of {banks.length} bank{banks.length === 1 ? "" : "s"} fit</p>
          <ul className="space-y-1">
            {banks.map(({ b, why }) => (
              <li key={b.id} className="flex items-start gap-2 text-xs">
                {why.length ? <X className="mt-0.5 size-3.5 shrink-0 text-danger" aria-label="Does not fit" /> : <Check className="mt-0.5 size-3.5 shrink-0 text-success" aria-label="Fits" />}
                <span>
                  <span className="font-medium">{b.lender_name}</span>
                  <span className="text-muted-foreground">
                    {b.interest_rate_min != null ? ` · from ${b.interest_rate_min}%` : ""}
                    {why.length ? ` · ${why.join(", ")}` : ""}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
