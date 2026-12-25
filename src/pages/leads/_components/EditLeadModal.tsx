/**
 * Edit Lead modal.
 *
 * ── Which fields are here, and which deliberately aren't ────────────────────
 * Editable set determined from the real schema (`information_schema.columns`
 * + every CHECK constraint on `leads`), not guessed: contact/KYC detail and
 * loan particulars. Excluded on purpose:
 *
 *   status                       → its own "Change Status" control already
 *                                   exists and is verified working; editing it
 *                                   here would be a second, competing path
 *   assigned_to_id / org_unit_id → assignment is `useAssignLead()`, a
 *                                   separate action with its own permission
 *                                   reasoning (see AssignLeadModal.tsx)
 *   lead_number, company_id,
 *   lead_source_id, created_*    → identity/provenance, set once at
 *                                   creation, not user-editable
 *
 * `notes` IS included here rather than as a separate feature. It is a single
 * free-text column on `leads` itself (`information_schema` confirms this —
 * one value, overwritten, not a list) — a fundamentally different shape from
 * `comments` (a polymorphic, multi-entry, author-tracked table, wired
 * separately in LeadCommentsPanel). Building two systems for the same
 * "add a note" gesture was the thing to avoid; the schema already draws the
 * line between "one running remark" and "a discussion thread."
 *
 * Client-side validation mirrors the database's own CHECK constraints
 * exactly (email format, PAN format, phone format, pincode format) rather
 * than inventing looser rules the database would then reject with a less
 * helpful error.
 */
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import { FormModal, FormFooter, FormError, Field } from "@/components/ui/form-modal.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { useUpdateLead, type Lead } from "@/data/leads.ts";
import { useStates } from "@/data/geography.ts";

/** "+91 98765-43210", "098765 43210" → "9876543210". */
function normalisePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits;
}

const MOBILE_MSG = "Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9";
const optionalAmount = z
  .string()
  .optional()
  .refine((v) => !v?.trim() || (Number(v) > 0 && Number.isFinite(Number(v))), "Enter an amount greater than zero");

const schema = z.object({
  firstName: z.string().trim().min(2, "Enter the customer's first name"),
  lastName: z.string().trim().min(1, "Enter the customer's last name"),
  phone: z.string().transform(normalisePhone).refine((v) => /^[6-9][0-9]{9}$/.test(v), MOBILE_MSG),
  alternatePhone: z
    .string()
    .transform(normalisePhone)
    .refine((v) => v === "" || /^[6-9][0-9]{9}$/.test(v), MOBILE_MSG)
    .optional(),
  email: z
    .string()
    .trim()
    .refine((v) => v === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "Enter a valid email, like name@example.com")
    .optional(),
  // The box shows capitals (CSS) but people type lower-case; the old check ran on the raw
  // lower-case text and rejected a PAN that looked perfectly right on screen.
  pan: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => v === "" || /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v), "PAN looks like ABCDE1234F (5 letters, 4 digits, 1 letter)")
    .optional(),
  pincode: z
    .string()
    .trim()
    .refine((v) => v === "" || /^[1-9][0-9]{5}$/.test(v), "Enter a valid 6-digit PIN code")
    .optional(),
  stateId: z.string().optional(),
  priority: z.enum(["low", "medium", "high", "urgent"]),
  customerCategory: z.string().optional(),
  requestedAmount: optionalAmount,
  propertyValue: optionalAmount,
  propertyLocation: z.string().optional(),
  notes: z.string().optional(),
});

type FormInput = z.input<typeof schema>;
type FormData = z.output<typeof schema>;

const CUSTOMER_CATEGORIES = [
  { value: "salaried", label: "Salaried" },
  { value: "cash_salaried", label: "Cash Salaried" },
  { value: "sep", label: "Self-Employed Professional" },
  { value: "senp", label: "Self-Employed Non-Professional" },
  { value: "nri", label: "NRI" },
  { value: "pensioner", label: "Pensioner" },
];

type Props = {
  lead: Lead;
  open: boolean;
  onClose: () => void;
};

function valuesFor(lead: Lead): FormInput {
  return {
    firstName: lead.first_name,
    lastName: lead.last_name ?? "",
    phone: lead.phone,
    alternatePhone: lead.alternate_phone ?? "",
    email: lead.email ?? "",
    pan: lead.pan ?? "",
    pincode: lead.pincode ?? "",
    stateId: lead.state_id ?? "",
    priority: (lead.priority as FormInput["priority"]) ?? "medium",
    customerCategory: lead.customer_category ?? "",
    requestedAmount: lead.requested_amount?.toString() ?? "",
    propertyValue: lead.property_value?.toString() ?? "",
    propertyLocation: lead.property_location ?? "",
    notes: lead.notes ?? "",
  };
}

export default function EditLeadModal({ lead, open, onClose }: Props) {
  const {
    register, handleSubmit, setValue, watch, reset,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormData>({
    resolver: zodResolver(schema),
    defaultValues: valuesFor(lead),
  });

  const update = useUpdateLead();
  const states = useStates();
  const [serverError, setServerError] = useState<string | null>(null);

  // The form was built once from the lead it first saw, so opening Edit on a
  // different lead — or on the same lead after saving — showed stale values.
  // Reload from the lead every time the dialog opens.
  useEffect(() => {
    if (open) { reset(valuesFor(lead)); setServerError(null); }
  }, [open, lead, reset]);

  const onSubmit = async (data: FormData) => {
    setServerError(null);
    try {
      await update.mutateAsync({
        id: lead.id,
        fields: {
          first_name: data.firstName,
          last_name: data.lastName,
          phone: data.phone,
          alternate_phone: data.alternatePhone || null,
          email: data.email ? data.email.toLowerCase() : null,
          pan: data.pan || null,
          pincode: data.pincode || null,
          state_id: data.stateId || null,
          priority: data.priority,
          customer_category: data.customerCategory || null,
          requested_amount: data.requestedAmount?.trim() ? Number(data.requestedAmount) : null,
          property_value: data.propertyValue?.trim() ? Number(data.propertyValue) : null,
          property_location: data.propertyLocation?.trim() || null,
          notes: data.notes?.trim() || null,
        },
      });
      notify.success("Lead updated");
      onClose();
    } catch (e) {
      setServerError(toAppError(e).message);
      notify.error(e, "Could not update lead");
    }
  };

  return (
    <FormModal open={open} onClose={onClose} busy={isSubmitting} title="Edit Lead" subtitle={lead.lead_number} icon={Pencil}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {serverError && <FormError>{serverError}</FormError>}

        <div className="grid grid-cols-2 gap-3">
          <Field label="First name" required error={errors.firstName?.message}>
            <Input {...register("firstName")} className="h-9 text-sm" aria-invalid={!!errors.firstName} />
          </Field>
          <Field label="Last name" required error={errors.lastName?.message}>
            <Input {...register("lastName")} className="h-9 text-sm" aria-invalid={!!errors.lastName} />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Mobile number" required error={errors.phone?.message}>
            <Input {...register("phone")} inputMode="tel" className="h-9 text-sm" aria-invalid={!!errors.phone} />
          </Field>
          <Field label="Alternate number" error={errors.alternatePhone?.message}>
            <Input {...register("alternatePhone")} inputMode="tel" className="h-9 text-sm" aria-invalid={!!errors.alternatePhone} />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Email" error={errors.email?.message}>
            <Input {...register("email")} type="email" className="h-9 text-sm" aria-invalid={!!errors.email} />
          </Field>
          <Field label="PAN" error={errors.pan?.message}>
            <Input {...register("pan")} maxLength={10} className="h-9 text-sm uppercase" placeholder="ABCDE1234F" aria-invalid={!!errors.pan} />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="State">
            <Select value={watch("stateId") || undefined} onValueChange={(v) => setValue("stateId", v, { shouldDirty: true })}>
              <SelectTrigger className="h-9 w-full text-sm">
                <SelectValue placeholder={states.isLoading ? "Loading…" : "Select state"} />
              </SelectTrigger>
              <SelectContent className="max-h-64">
                {(states.data ?? []).map((s) => (
                  <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="PIN code" error={errors.pincode?.message}>
            <Input {...register("pincode")} maxLength={6} inputMode="numeric" className="h-9 text-sm" aria-invalid={!!errors.pincode} />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Priority">
            <Select value={watch("priority")} onValueChange={(v) => setValue("priority", v as FormInput["priority"], { shouldDirty: true })}>
              <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="low">Low</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="high">High</SelectItem>
                <SelectItem value="urgent">Urgent</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Customer category">
            <Select value={watch("customerCategory") || undefined} onValueChange={(v) => setValue("customerCategory", v, { shouldDirty: true })}>
              <SelectTrigger className="h-9 w-full text-sm"><SelectValue placeholder="Select" /></SelectTrigger>
              <SelectContent>
                {CUSTOMER_CATEGORIES.map((c) => (
                  <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Requested amount (₹)" error={errors.requestedAmount?.message}>
            <Input {...register("requestedAmount")} type="number" min={1} inputMode="numeric" className="h-9 text-sm" aria-invalid={!!errors.requestedAmount} />
          </Field>
          <Field label="Property value (₹)" error={errors.propertyValue?.message}>
            <Input {...register("propertyValue")} type="number" min={1} inputMode="numeric" className="h-9 text-sm" aria-invalid={!!errors.propertyValue} />
          </Field>
        </div>

        <Field label="Property / preferred location">
          <Input {...register("propertyLocation")} className="h-9 text-sm" />
        </Field>

        <Field label="Notes">
          <Textarea {...register("notes")} className="min-h-20 text-sm" placeholder="Internal remarks about this lead…" />
        </Field>

        <FormFooter>
          <Button type="button" variant="outline" onClick={onClose} className="flex-1 cursor-pointer" disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting} className="flex-1 cursor-pointer">
            {isSubmitting ? "Saving…" : "Save changes"}
          </Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}
