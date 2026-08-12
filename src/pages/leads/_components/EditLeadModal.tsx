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
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion, AnimatePresence } from "motion/react";
import { X, Pencil, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import { notify } from "@/lib/toast.ts";
import { useUpdateLead, type Lead } from "@/data/leads.ts";
import { useStates } from "@/data/geography.ts";

const schema = z.object({
  firstName: z.string().min(2, "Required"),
  lastName: z.string().min(1, "Required"),
  phone: z.string().regex(/^[6-9][0-9]{9}$/, "Enter a valid 10-digit mobile number"),
  alternatePhone: z
    .string()
    .regex(/^[6-9][0-9]{9}$/, "Enter a valid 10-digit mobile number")
    .optional()
    .or(z.literal("")),
  email: z.string().email("Invalid email").optional().or(z.literal("")),
  pan: z
    .string()
    .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, "Format: AAAAA9999A")
    .optional()
    .or(z.literal("")),
  pincode: z
    .string()
    .regex(/^[1-9][0-9]{5}$/, "Enter a valid 6-digit PIN code")
    .optional()
    .or(z.literal("")),
  stateId: z.string().optional(),
  priority: z.enum(["low", "medium", "high", "urgent"]),
  customerCategory: z.string().optional(),
  requestedAmount: z.string().optional(),
  propertyValue: z.string().optional(),
  propertyLocation: z.string().optional(),
  notes: z.string().optional(),
});

type FormData = z.infer<typeof schema>;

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

export default function EditLeadModal({ lead, open, onClose }: Props) {
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: {
      firstName: lead.first_name,
      lastName: lead.last_name ?? "",
      phone: lead.phone,
      alternatePhone: lead.alternate_phone ?? "",
      email: lead.email ?? "",
      pan: lead.pan ?? "",
      pincode: lead.pincode ?? "",
      stateId: lead.state_id ?? "",
      priority: (lead.priority as FormData["priority"]) ?? "medium",
      customerCategory: lead.customer_category ?? "",
      requestedAmount: lead.requested_amount?.toString() ?? "",
      propertyValue: lead.property_value?.toString() ?? "",
      propertyLocation: lead.property_location ?? "",
      notes: lead.notes ?? "",
    },
  });

  const update = useUpdateLead();
  const states = useStates();
  const [serverError, setServerError] = useState<string | null>(null);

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
          email: data.email || null,
          pan: data.pan ? data.pan.toUpperCase() : null,
          pincode: data.pincode || null,
          state_id: data.stateId || null,
          priority: data.priority,
          customer_category: data.customerCategory || null,
          requested_amount: data.requestedAmount ? Number(data.requestedAmount) : null,
          property_value: data.propertyValue ? Number(data.propertyValue) : null,
          property_location: data.propertyLocation || null,
          notes: data.notes || null,
        },
      });
      notify.success("Lead updated");
      onClose();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not update lead";
      setServerError(message);
      notify.error(e, "Could not update lead");
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/30 backdrop-blur-sm"
            onClick={onClose}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none"
          >
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg pointer-events-auto overflow-hidden max-h-[90vh] flex flex-col">
              <div className="px-6 py-4 flex items-center justify-between border-b border-slate-100 flex-shrink-0"
                style={{ background: "linear-gradient(135deg, oklch(0.97 0.01 245), white)" }}>
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center"
                    style={{ background: "linear-gradient(135deg, oklch(0.42 0.18 245), oklch(0.38 0.16 260))" }}>
                    <Pencil className="w-4 h-4 text-white" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-800">Edit Lead</h2>
                    <p className="text-xs text-slate-500">{lead.lead_number}</p>
                  </div>
                </div>
                <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
                  <X className="w-4 h-4 text-slate-400" />
                </button>
              </div>

              <form onSubmit={handleSubmit(onSubmit)} className="p-6 space-y-4 overflow-y-auto">
                {serverError && (
                  <div role="alert" className="flex items-start gap-2 rounded-lg border border-danger-border bg-danger-bg px-3 py-2.5 text-xs text-danger">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    <span>{serverError}</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">First Name *</Label>
                    <Input {...register("firstName")} className="h-9 text-sm" />
                    {errors.firstName && <p className="text-xs text-red-500">{errors.firstName.message}</p>}
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Last Name *</Label>
                    <Input {...register("lastName")} className="h-9 text-sm" />
                    {errors.lastName && <p className="text-xs text-red-500">{errors.lastName.message}</p>}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Mobile Number *</Label>
                    <Input {...register("phone")} maxLength={10} className="h-9 text-sm" />
                    {errors.phone && <p className="text-xs text-red-500">{errors.phone.message}</p>}
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Alternate Number</Label>
                    <Input {...register("alternatePhone")} maxLength={10} className="h-9 text-sm" />
                    {errors.alternatePhone && <p className="text-xs text-red-500">{errors.alternatePhone.message}</p>}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Email</Label>
                    <Input {...register("email")} type="email" className="h-9 text-sm" />
                    {errors.email && <p className="text-xs text-red-500">{errors.email.message}</p>}
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">PAN</Label>
                    <Input {...register("pan")} maxLength={10} className="h-9 text-sm uppercase" placeholder="AAAAA9999A" />
                    {errors.pan && <p className="text-xs text-red-500">{errors.pan.message}</p>}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">State</Label>
                    <Select defaultValue={lead.state_id ?? undefined} onValueChange={(v) => setValue("stateId", v)}>
                      <SelectTrigger className="h-9 text-sm">
                        <SelectValue placeholder={states.isLoading ? "Loading…" : "Select state"} />
                      </SelectTrigger>
                      <SelectContent className="max-h-64">
                        {(states.data ?? []).map((s) => (
                          <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">PIN Code</Label>
                    <Input {...register("pincode")} maxLength={6} className="h-9 text-sm" />
                    {errors.pincode && <p className="text-xs text-red-500">{errors.pincode.message}</p>}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Priority</Label>
                    <Select defaultValue={lead.priority ?? "medium"} onValueChange={(v) => setValue("priority", v as FormData["priority"])}>
                      <SelectTrigger className="h-9 text-sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="low">Low</SelectItem>
                        <SelectItem value="medium">Medium</SelectItem>
                        <SelectItem value="high">High</SelectItem>
                        <SelectItem value="urgent">Urgent</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Customer Category</Label>
                    <Select defaultValue={lead.customer_category ?? undefined} onValueChange={(v) => setValue("customerCategory", v)}>
                      <SelectTrigger className="h-9 text-sm">
                        <SelectValue placeholder="Select" />
                      </SelectTrigger>
                      <SelectContent>
                        {CUSTOMER_CATEGORIES.map((c) => (
                          <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Requested Amount (₹)</Label>
                    <Input {...register("requestedAmount")} type="number" className="h-9 text-sm" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Property Value (₹)</Label>
                    <Input {...register("propertyValue")} type="number" className="h-9 text-sm" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Property / Preferred Location</Label>
                  <Input {...register("propertyLocation")} className="h-9 text-sm" />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Notes</Label>
                  <Textarea {...register("notes")} className="text-sm min-h-20" placeholder="Internal remarks about this lead…" />
                </div>

                <div className="flex gap-3 pt-2">
                  <Button type="button" variant="outline" onClick={onClose} className="cursor-pointer flex-1" disabled={isSubmitting}>
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={isSubmitting}
                    className="flex-1 cursor-pointer"
                    style={{ background: "linear-gradient(135deg, oklch(0.42 0.18 245), oklch(0.38 0.16 260))" }}
                  >
                    {isSubmitting ? "Saving…" : "Save Changes"}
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
