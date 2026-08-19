/**
 * New Product.
 *
 * Fields mirror what `products` (migration 0004) actually accepts and
 * enforces client-side what its own check constraints enforce server-side
 * (`products_amount_range`, `products_tenure_range`), so a bad range 400s in
 * the form instead of round-tripping to Postgres first. `applicable_categories`
 * and `workflow_definition_id` are deliberately not here — a first pass at
 * the commercial envelope, not the full eligibility/workflow configuration,
 * which are their own masters (`eligibility_rules`, `workflow_definitions`).
 */
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion, AnimatePresence } from "motion/react";
import { X, PackagePlus, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Combobox, type ComboboxOption } from "@/components/ui/combobox.tsx";
import { notify } from "@/lib/toast.ts";
import { useCreateProduct, type ProductCategory } from "@/data/products.ts";
import { useAuthContext } from "@/hooks/use-iam.ts";

function rangeOk(min: string | undefined, max: string | undefined): boolean {
  if (!min?.trim() || !max?.trim()) return true;
  return Number(max) >= Number(min);
}

const schema = z
  .object({
    categoryId: z.string().min(1, "Required"),
    code: z.string().min(2, "Required"),
    name: z.string().min(2, "Required"),
    description: z.string().optional(),
    minAmount: z.string().optional(),
    maxAmount: z.string().optional(),
    minTenure: z.string().optional(),
    maxTenure: z.string().optional(),
    requiresLegalReview: z.boolean(),
    requiresTechnicalReview: z.boolean(),
    requiresProperty: z.boolean(),
    requiresInsurance: z.boolean(),
  })
  .refine((v) => rangeOk(v.minAmount, v.maxAmount), {
    message: "Max amount must be greater than or equal to min amount.",
    path: ["maxAmount"],
  })
  .refine((v) => rangeOk(v.minTenure, v.maxTenure), {
    message: "Max tenure must be greater than or equal to min tenure.",
    path: ["maxTenure"],
  });

type FormData = z.infer<typeof schema>;

type Props = {
  open: boolean;
  onClose: () => void;
  categories: ProductCategory[];
  categoriesLoading: boolean;
  defaultCategoryId?: string;
};

export default function CreateProductDialog({
  open, onClose, categories, categoriesLoading, defaultCategoryId,
}: Props) {
  const {
    register, handleSubmit, setValue, reset, watch,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: {
      categoryId: defaultCategoryId ?? "",
      requiresLegalReview: false,
      requiresTechnicalReview: false,
      requiresProperty: false,
      requiresInsurance: false,
    },
  });

  const createProduct = useCreateProduct();
  const auth = useAuthContext();

  const categoryOptions: ComboboxOption[] = categories
    .filter((c) => c.is_active)
    .map((c) => ({ value: c.id, label: c.name, hint: c.code }));

  const handleClose = () => {
    reset();
    onClose();
  };

  const onSubmit = async (data: FormData) => {
    try {
      await createProduct.mutateAsync({
        category_id: data.categoryId,
        code: data.code.trim(),
        name: data.name.trim(),
        description: data.description?.trim() || null,
        min_amount: data.minAmount?.trim() ? Number(data.minAmount) : null,
        max_amount: data.maxAmount?.trim() ? Number(data.maxAmount) : null,
        min_tenure_months: data.minTenure?.trim() ? Number(data.minTenure) : null,
        max_tenure_months: data.maxTenure?.trim() ? Number(data.maxTenure) : null,
        requires_legal_review: data.requiresLegalReview,
        requires_technical_review: data.requiresTechnicalReview,
        requires_property: data.requiresProperty,
        requires_insurance: data.requiresInsurance,
        created_by: auth?.user.id ?? null,
      });
      notify.success(`Product "${data.name}" created`, "It needs approval before it appears as sellable.");
      handleClose();
    } catch (e) {
      notify.error(e, "Could not create product");
    }
  };

  const categoryId = watch("categoryId");

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/30 backdrop-blur-sm"
            onClick={handleClose}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none"
          >
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg pointer-events-auto overflow-hidden max-h-[90vh] flex flex-col">
              <div
                className="px-6 py-4 flex items-center justify-between border-b border-slate-100 flex-shrink-0"
                style={{ background: "linear-gradient(135deg, oklch(0.97 0.02 320), white)" }}
              >
                <div className="flex items-center gap-2.5">
                  <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center"
                    style={{ background: "linear-gradient(135deg, oklch(0.55 0.16 320), oklch(0.45 0.16 330))" }}
                  >
                    <PackagePlus className="w-4 h-4 text-white" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-800">New Product</h2>
                    <p className="text-xs text-slate-500">Add a loan product to the catalogue</p>
                  </div>
                </div>
                <button type="button" onClick={handleClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
                  <X className="w-4 h-4 text-slate-400" />
                </button>
              </div>

              <form onSubmit={handleSubmit(onSubmit)} className="p-6 space-y-4 overflow-y-auto">
                {categories.filter((c) => c.is_active).length === 0 && !categoriesLoading && (
                  <div role="alert" className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-bg px-3 py-2.5 text-xs text-warning-fg">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    <span>No active categories yet. Add one from "Manage Categories" first.</span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label className="text-xs">Category *</Label>
                  <Combobox
                    options={categoryOptions}
                    value={categoryId}
                    onChange={(v) => setValue("categoryId", v, { shouldValidate: true })}
                    loading={categoriesLoading}
                    placeholder="Select category"
                    searchPlaceholder="Search categories…"
                    emptyText="No matching categories."
                  />
                  {errors.categoryId && <p className="text-xs text-red-500">{errors.categoryId.message}</p>}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Product Code *</Label>
                    <Input {...register("code")} placeholder="HL-01" className="h-9 text-sm font-mono" />
                    {errors.code && <p className="text-xs text-red-500">{errors.code.message}</p>}
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Name *</Label>
                    <Input {...register("name")} placeholder="Home Loan — Purchase" className="h-9 text-sm" />
                    {errors.name && <p className="text-xs text-red-500">{errors.name.message}</p>}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Description</Label>
                  <Textarea {...register("description")} className="text-sm min-h-16" placeholder="Who this product is for, and what makes it different" />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Min Amount (₹)</Label>
                    <Input {...register("minAmount")} type="number" min={0} placeholder="500000" className="h-9 text-sm" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Max Amount (₹)</Label>
                    <Input {...register("maxAmount")} type="number" min={0} placeholder="10000000" className="h-9 text-sm" />
                    {errors.maxAmount && <p className="text-xs text-red-500">{errors.maxAmount.message}</p>}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Min Tenure (months)</Label>
                    <Input {...register("minTenure")} type="number" min={1} placeholder="12" className="h-9 text-sm" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Max Tenure (months)</Label>
                    <Input {...register("maxTenure")} type="number" min={1} placeholder="240" className="h-9 text-sm" />
                    {errors.maxTenure && <p className="text-xs text-red-500">{errors.maxTenure.message}</p>}
                  </div>
                </div>

                <div className="space-y-2 rounded-xl bg-slate-50 p-3">
                  <p className="text-xs font-semibold text-slate-600">Requires</p>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        ["requiresLegalReview", "Legal review"],
                        ["requiresTechnicalReview", "Technical review"],
                        ["requiresProperty", "Property / collateral"],
                        ["requiresInsurance", "Insurance"],
                      ] as const
                    ).map(([field, label]) => (
                      <label key={field} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <Checkbox
                          checked={watch(field)}
                          onCheckedChange={(v) => setValue(field, v === true)}
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </div>

                <div
                  className="rounded-xl p-3 text-xs text-muted-foreground"
                  style={{ background: "oklch(0.55 0.16 320 / 6%)", border: "1px solid oklch(0.55 0.16 320 / 15%)" }}
                >
                  New products are created <strong>unapproved</strong> — they exist in the catalogue but a
                  Super Admin or Settings admin must approve them before they count as sellable.
                </div>

                <div className="flex gap-3 pt-2">
                  <Button type="button" variant="outline" onClick={handleClose} className="flex-1 cursor-pointer">
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={isSubmitting}
                    className="flex-1 cursor-pointer"
                    style={{ background: "linear-gradient(135deg, oklch(0.55 0.16 320), oklch(0.45 0.16 330))" }}
                  >
                    {isSubmitting ? "Creating…" : "Create Product"}
                  </Button>
                </div>
              </form>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
