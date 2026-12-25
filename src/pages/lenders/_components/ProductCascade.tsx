/**
 * Product → Sub product. The product is the family (Home Loan, Loan Against Property, Business
 * Loan …) and the sub product is the specific loan under it (Home Purchase Loan, Home
 * Construction Loan …). Choosing a product narrows the sub products to its own.
 * Used as a filter (both optional) on the policy lists and as the pair of required fields in the
 * policy form.
 */
import { useMemo } from "react";
import { Combobox } from "@/components/ui/combobox.tsx";
import { Field } from "@/components/ui/form-modal.tsx";
import { useProductCategoryChoices, useProductChoices } from "@/data/lenders.ts";

type Props = {
  categoryId: string;
  productId: string;
  onCategory: (id: string) => void;
  onProduct: (id: string, categoryId: string) => void;
  /** "filter": both are optional and offer "All". "form": both are chosen, the sub product is required. */
  mode: "filter" | "form";
  categoryError?: string;
  productError?: string;
  /** Limit the choices (for example to the products that have a policy). */
  onlyProductIds?: Set<string>;
  disabled?: boolean;
  className?: string;
};

export default function ProductCascade({ categoryId, productId, onCategory, onProduct, mode, categoryError, productError, onlyProductIds, disabled, className }: Props) {
  const categories = useProductCategoryChoices();
  const products = useProductChoices();
  const filter = mode === "filter";

  const usable = useMemo(() => (products.data ?? []).filter((p) => !onlyProductIds || onlyProductIds.has(p.id)), [products.data, onlyProductIds]);
  const catOptions = useMemo(() => {
    const withProducts = new Set(usable.map((p) => p.category_id));
    const list = (categories.data ?? []).filter((c) => withProducts.has(c.id)).map((c) => ({ value: c.id, label: c.name, hint: c.code }));
    return filter ? [{ value: "", label: "All products" }, ...list] : list;
  }, [categories.data, usable, filter]);
  const prodOptions = useMemo(() => {
    const list = usable.filter((p) => !categoryId || p.category_id === categoryId)
      .map((p) => ({ value: p.id, label: p.name, hint: p.is_approved ? p.code : `${p.code} · not approved yet` }));
    return filter ? [{ value: "", label: "All sub products" }, ...list] : list;
  }, [usable, categoryId, filter]);

  return (
    <div className={className ?? "grid gap-3 sm:grid-cols-2"}>
      <Field label="Product" required={!filter} error={categoryError} hint={filter ? undefined : "The family, like Home Loan"}>
        <Combobox options={catOptions} value={categoryId} onChange={(v) => onCategory(v)} loading={categories.isLoading} disabled={disabled}
          placeholder={filter ? "All products" : "Select the product"} searchPlaceholder="Search products…"
          emptyText="No products yet — add them in Product Master first." />
      </Field>
      <Field label="Sub product" required={!filter} error={productError} hint={filter ? undefined : categoryId ? "The specific loan, like Purchase or Construction" : "Choose the product first"}>
        <Combobox options={prodOptions} value={productId} onChange={(v) => onProduct(v, usable.find((p) => p.id === v)?.category_id ?? categoryId)}
          loading={products.isLoading} disabled={disabled || (!filter && !categoryId)}
          placeholder={filter ? "All sub products" : categoryId ? "Select the sub product" : "Choose the product first"} searchPlaceholder="Search sub products…"
          emptyText={categoryId ? "No sub products under this product yet." : "No sub products yet."} />
      </Field>
    </div>
  );
}
