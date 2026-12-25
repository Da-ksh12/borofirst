/**
 * Create Lead modal.
 *
 * History worth knowing: this form used to fake its save (a timeout and a
 * success toast) and then offered a hard-coded product list. Both were fixed
 * earlier — it calls `useCreateLead()` for real. This revision fixes what a
 * QA pass of the real form found:
 *   - at laptop height (1366x768) the card was taller than the screen and could
 *     not scroll, so "Create Lead" was off-screen and unreachable;
 *   - in dark mode it was white-on-white and unreadable;
 *   - Escape did not close it, and validation messages were just "Required";
 *   - the product field said "unavailable until the catalogue is configured"
 *     even once products existed — it now offers the approved, active products.
 * Layout comes from the shared <FormModal> so it follows the theme.
 */
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import { Combobox } from "@/components/ui/combobox.tsx";
import { FormModal, FormFooter, FormError, Field } from "@/components/ui/form-modal.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { useCreateLead, useLeadSources } from "@/data/leads.ts";
import { useOrgUnits } from "@/data/org.ts";
import { useManagers } from "@/data/users.ts";
import { useProductCategories, useProducts } from "@/data/products.ts";
import BankFit from "./BankFit.tsx";
import { CUSTOMER_TYPES } from "@/pages/products/_components/parts.tsx";

/** "+91 98765-43210", "098765 43210", "9876543210" → "9876543210". */
function normalisePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits;
}

const schema = z.object({
  firstName: z.string().trim().min(2, "Enter the customer's first name"),
  lastName: z.string().trim().min(1, "Enter the customer's last name"),
  email: z
    .string()
    .trim()
    .refine((v) => v === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "Enter a valid email, like name@example.com")
    .optional(),
  // Mirrors the database's own `leads_phone_format` CHECK (`^[6-9][0-9]{9}$`).
  phone: z
    .string()
    .transform(normalisePhone)
    .refine((v) => /^[6-9][0-9]{9}$/.test(v), "Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9"),
  leadSourceId: z.string({ required_error: "Pick where this lead came from" }).min(1, "Pick where this lead came from"),
  loanAmount: z
    .string()
    .optional()
    .refine((v) => !v?.trim() || (Number(v) > 0 && Number.isFinite(Number(v))), "Enter an amount greater than zero"),
  priority: z.enum(["low", "medium", "high", "urgent"]),
  propertyLocation: z.string().optional(),
  // SOP: the submitter must confirm the customer permitted sharing their
  // details. Required for partners at the database level (0080); asked of
  // everyone so every lead carries the same consent record.
  consent: z.boolean().refine((v) => v === true, "Tick this to confirm the customer has given permission"),
});

type FormInput = z.input<typeof schema>;
type FormData = z.output<typeof schema>;

type Props = {
  open: boolean;
  onClose: () => void;
};

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export default function CreateLeadModal({ open, onClose }: Props) {
  const {
    register, handleSubmit, setValue, watch, reset,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormData>({
    resolver: zodResolver(schema),
    defaultValues: { priority: "medium", consent: false, leadSourceId: "" },
  });

  const createLead = useCreateLead();
  const sources = useLeadSources();
  const orgUnits = useOrgUnits();
  const products = useProducts();
  const { data: managers } = useManagers();
  const [serverError, setServerError] = useState<string | null>(null);
  const [orgUnitId, setOrgUnitId] = useState("");
  const [assignedToId, setAssignedToId] = useState("");
  const [productId, setProductId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [income, setIncome] = useState("");
  const [customerType, setCustomerType] = useState("");
  const categories = useProductCategories();

  const branchOptions = (orgUnits.data ?? []).filter((u) => u.unit_type === "branch");
  const sellable = useMemo(() => (products.data ?? []).filter((p) => p.is_approved && p.is_active), [products.data]);
  const product = sellable.find((p) => p.id === productId);
  const inCategory = categoryId ? sellable.filter((p) => p.category_id === categoryId) : sellable;
  const sellableCategories = (categories.data ?? []).filter((c) => sellable.some((p) => p.category_id === c.id)).sort((a, b) => a.sort_order - b.sort_order);
  const amountRaw = watch("loanAmount");
  const amount = amountRaw?.trim() ? Number(amountRaw) : null;
  const outOfRange =
    product && amount != null && Number.isFinite(amount) &&
    ((product.min_amount != null && amount < product.min_amount) || (product.max_amount != null && amount > product.max_amount));

  const handleClose = () => {
    reset();
    setServerError(null);
    setOrgUnitId("");
    setAssignedToId("");
    setProductId("");
    setCategoryId("");
    setIncome("");
    setCustomerType("");
    onClose();
  };

  const onSubmit = async (data: FormData) => {
    setServerError(null);
    try {
      await createLead.mutateAsync({
        first_name: data.firstName,
        last_name: data.lastName,
        phone: data.phone,
        email: data.email ? data.email.toLowerCase() : null,
        requested_amount: data.loanAmount?.trim() ? Number(data.loanAmount) : null,
        property_location: data.propertyLocation?.trim() || null,
        priority: data.priority,
        lead_source_id: data.leadSourceId,
        product_id: productId || null,
        ...(Number(income) > 0 ? { monthly_income: Number(income) } : {}),
        ...(customerType ? { customer_category: customerType as "salaried" } : {}),
        org_unit_id: orgUnitId || undefined,
        assigned_to_id: assignedToId || undefined,
        consent_confirmed: data.consent,
      });
      notify.success(`Lead created for ${data.firstName} ${data.lastName}`);
      handleClose();
    } catch (e) {
      // Shown inline as well as in a toast: a create form the user is still
      // looking at should show the failure where they can act on it.
      setServerError(toAppError(e).message);
      notify.error(e, "Could not create lead");
    }
  };

  return (
    <FormModal
      open={open}
      onClose={handleClose}
      busy={isSubmitting}
      title="Create New Lead"
      subtitle="Add a new customer lead"
      icon={Plus}
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {serverError && <FormError>{serverError}</FormError>}

        <div className="grid grid-cols-2 gap-3">
          <Field label="First name" required error={errors.firstName?.message}>
            <Input {...register("firstName")} placeholder="Arjun" autoComplete="off" className="h-9 text-sm" aria-invalid={!!errors.firstName} />
          </Field>
          <Field label="Last name" required error={errors.lastName?.message}>
            <Input {...register("lastName")} placeholder="Sharma" autoComplete="off" className="h-9 text-sm" aria-invalid={!!errors.lastName} />
          </Field>
        </div>

        <Field label="Mobile number" required error={errors.phone?.message} hint="10 digits. A +91 or leading 0 is removed for you.">
          <Input {...register("phone")} placeholder="9876543210" inputMode="tel" autoComplete="off" className="h-9 text-sm" aria-invalid={!!errors.phone} />
        </Field>

        <Field label="Email" error={errors.email?.message}>
          <Input {...register("email")} type="email" placeholder="example@email.com" autoComplete="off" className="h-9 text-sm" aria-invalid={!!errors.email} />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Source" required error={errors.leadSourceId?.message}>
            <Select onValueChange={(v) => setValue("leadSourceId", v, { shouldValidate: true })}>
              <SelectTrigger className="h-9 w-full text-sm" aria-invalid={!!errors.leadSourceId}>
                <SelectValue placeholder={sources.isLoading ? "Loading…" : "Select source"} />
              </SelectTrigger>
              <SelectContent>
                {(sources.data ?? []).map((s) => (
                  <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Priority">
            <Select defaultValue="medium" onValueChange={(v) => setValue("priority", v as FormInput["priority"])}>
              <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="low">Low</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="high">High</SelectItem>
                <SelectItem value="urgent">Urgent</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Branch">
            <Combobox
              options={branchOptions.map((b) => ({ value: b.id, label: b.name }))}
              value={orgUnitId}
              onChange={setOrgUnitId}
              loading={orgUnits.isLoading}
              placeholder="My branch (default)"
              searchPlaceholder="Search branches…"
            />
          </Field>
          <Field label="Assign to">
            <Combobox
              options={(managers ?? []).map((m) => ({ value: m.id, label: m.name, hint: m.department ?? undefined }))}
              value={assignedToId}
              onChange={setAssignedToId}
              placeholder="Me (default)"
              searchPlaceholder="Search employees…"
            />
          </Field>
        </div>
        {(orgUnitId || assignedToId) && (
          <p className="-mt-2 text-[11px] text-muted-foreground">
            {assignedToId
              ? "The branch is taken from whoever this lead is assigned to."
              : "You can only pick a branch within your own scope."}
          </p>
        )}

        {sellableCategories.length > 1 && (
          <Field label="Product category">
            <Select value={categoryId || "__all"} onValueChange={(v) => { setCategoryId(v === "__all" ? "" : v); setProductId(""); }}>
              <SelectTrigger className="h-9 w-full text-sm" aria-label="Product category"><SelectValue /></SelectTrigger>
              <SelectContent className="max-h-72">
                <SelectItem value="__all">All categories</SelectItem>
                {sellableCategories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
        )}

        <Field
          label="Loan product"
          hint={
            sellable.length === 0 && !products.isLoading
              ? "No approved products yet — you can pick one later from the lead."
              : product
                ? [
                    product.min_amount != null || product.max_amount != null
                      ? `Amount ${product.min_amount != null ? inr(product.min_amount) : "any"} – ${product.max_amount != null ? inr(product.max_amount) : "any"}`
                      : null,
                    product.min_tenure_months != null || product.max_tenure_months != null
                      ? `Tenure ${product.min_tenure_months ?? "any"} – ${product.max_tenure_months ?? "any"} months`
                      : null,
                  ].filter(Boolean).join(" · ") || undefined
                : "Optional — can be set later."
          }
        >
          <Combobox
            options={inCategory.map((p) => ({ value: p.id, label: p.name, hint: p.category_name ?? p.code }))}
            value={productId}
            onChange={setProductId}
            loading={products.isLoading}
            placeholder="Select a product (optional)"
            searchPlaceholder="Search products…"
            emptyText="No matching products."
          />
        </Field>

        <Field
          label="Loan amount (₹)"
          error={errors.loanAmount?.message}
          hint={outOfRange ? "This amount is outside the selected product's range — you can still save the lead." : undefined}
        >
          <Input {...register("loanAmount")} type="number" min={1} inputMode="numeric" placeholder="500000" className="h-9 text-sm" aria-invalid={!!errors.loanAmount || !!outOfRange} />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Monthly income (₹)">
            <Input value={income} onChange={(e) => setIncome(e.target.value.replace(/[^0-9]/g, ""))} inputMode="numeric" aria-label="Monthly income" placeholder="Optional" className="h-9 text-sm" />
          </Field>
          <Field label="Customer type">
            <Select value={customerType || "__none"} onValueChange={(v) => setCustomerType(v === "__none" ? "" : v)}>
              <SelectTrigger className="h-9 w-full text-sm" aria-label="Customer type"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__none">Not known</SelectItem>
                {CUSTOMER_TYPES.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
        </div>

        {product && <BankFit product={product} amount={amount} income={Number(income) || null} customerType={customerType} />}

        <Field label="Property / preferred location">
          <Input {...register("propertyLocation")} placeholder="Indore, MP" autoComplete="off" className="h-9 text-sm" />
        </Field>

        <div className="space-y-1">
          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-muted/40 p-3 text-xs leading-snug text-foreground/80">
            <input type="checkbox" {...register("consent")} className="mt-0.5 size-4 shrink-0 cursor-pointer accent-[var(--primary)]" />
            <span>
              I confirm the customer has given permission for their contact details and loan enquiry to be shared with Borofirst Finance.
              <span className="text-muted-foreground"> Do not collect Aadhaar, PAN or bank statements at this stage.</span>
            </span>
          </label>
          {errors.consent && <p role="alert" className="text-xs text-danger">{errors.consent.message}</p>}
        </div>

        <FormFooter>
          <Button type="button" variant="outline" onClick={handleClose} disabled={isSubmitting} className="flex-1 cursor-pointer">
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting} className="flex-1 cursor-pointer">
            {isSubmitting ? "Creating…" : "Create Lead"}
          </Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}
