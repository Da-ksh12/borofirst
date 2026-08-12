/**
 * Create Lead modal.
 *
 * ── What this used to do ──────────────────────────────────────────────────
 * `onSubmit` was `await new Promise(r => setTimeout(r, 600))` followed by a
 * fake success toast — a Convex-era placeholder ("Placeholder — will connect
 * to Convex mutation later") that survived the Convex removal untouched. It
 * never called Supabase. No lead created through this form ever existed.
 *
 * The product list was also a hardcoded six-string array unrelated to the
 * `products` table (which holds zero rows pending client master data — see
 * docs/templates/README.md). Both are fixed here: the form now calls
 * `useCreateLead()` for real, and the product field is honest about there
 * being nothing to select yet rather than offering fake choices.
 */
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion, AnimatePresence } from "motion/react";
import { X, Plus, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import { notify } from "@/lib/toast.ts";
import { useCreateLead, useLeadSources } from "@/data/leads.ts";

const schema = z.object({
  firstName: z.string().min(2, "Required"),
  lastName: z.string().min(1, "Required"),
  email: z.string().email("Invalid email").optional().or(z.literal("")),
  // Mirrors the database's own `leads_phone_format` CHECK constraint exactly
  // (`^[6-9][0-9]{9}$`) — found while building the Edit form: this was
  // previously just "10 digits", looser than what the database actually
  // accepts, so a number starting 0–5 passed client validation and then
  // failed at the database with a generic constraint-violation error instead
  // of the specific, helpful message below.
  phone: z
    .string()
    .regex(/^[6-9][0-9]{9}$/, "Enter a valid 10-digit mobile number"),
  leadSourceId: z.string().min(1, "Select a source"),
  loanAmount: z.string().optional(),
  priority: z.enum(["low", "medium", "high", "urgent"]),
  propertyLocation: z.string().optional(),
});

type FormData = z.infer<typeof schema>;

type Props = {
  open: boolean;
  onClose: () => void;
};

export default function CreateLeadModal({ open, onClose }: Props) {
  const {
    register,
    handleSubmit,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(schema), defaultValues: { priority: "medium" } });

  const createLead = useCreateLead();
  const sources = useLeadSources();
  const [serverError, setServerError] = useState<string | null>(null);

  const handleClose = () => {
    reset();
    setServerError(null);
    onClose();
  };

  const onSubmit = async (data: FormData) => {
    setServerError(null);
    try {
      await createLead.mutateAsync({
        first_name: data.firstName,
        last_name: data.lastName,
        phone: data.phone,
        email: data.email || null,
        requested_amount: data.loanAmount ? Number(data.loanAmount) : null,
        property_location: data.propertyLocation || null,
        priority: data.priority,
        lead_source_id: data.leadSourceId,
      });
      notify.success(`Lead created for ${data.firstName} ${data.lastName}`);
      handleClose();
    } catch (e) {
      // Surfaced inline rather than only as a toast: a create form the user
      // is still looking at should show the failure where they can act on
      // it, not just as a notification that scrolls away.
      const message = e instanceof Error ? e.message : "Could not create lead";
      setServerError(message);
      notify.error(e, "Could not create lead");
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/30 backdrop-blur-sm"
            onClick={handleClose}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] as const }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none"
          >
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg pointer-events-auto overflow-hidden">
              {/* Header */}
              <div
                className="px-6 py-4 flex items-center justify-between border-b border-slate-100"
                style={{ background: "linear-gradient(135deg, oklch(0.97 0.01 245), white)" }}
              >
                <div className="flex items-center gap-2.5">
                  <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center"
                    style={{ background: "linear-gradient(135deg, oklch(0.42 0.18 245), oklch(0.38 0.16 260))" }}
                  >
                    <Plus className="w-4 h-4 text-white" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-800">Create New Lead</h2>
                    <p className="text-xs text-slate-500">Add a new customer lead</p>
                  </div>
                </div>
                <button type="button" onClick={handleClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
                  <X className="w-4 h-4 text-slate-400" />
                </button>
              </div>

              {/* Form */}
              <form onSubmit={handleSubmit(onSubmit)} className="p-6 space-y-4">
                {serverError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-danger-border bg-danger-bg px-3 py-2.5 text-xs text-danger"
                  >
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    <span>{serverError}</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">First Name *</Label>
                    <Input {...register("firstName")} placeholder="Arjun" className="h-9 text-sm" />
                    {errors.firstName && <p className="text-xs text-red-500">{errors.firstName.message}</p>}
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Last Name *</Label>
                    <Input {...register("lastName")} placeholder="Sharma" className="h-9 text-sm" />
                    {errors.lastName && <p className="text-xs text-red-500">{errors.lastName.message}</p>}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Mobile Number *</Label>
                  <Input {...register("phone")} placeholder="9876543210" className="h-9 text-sm" maxLength={10} />
                  {errors.phone && <p className="text-xs text-red-500">{errors.phone.message}</p>}
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Email</Label>
                  <Input {...register("email")} type="email" placeholder="example@email.com" className="h-9 text-sm" />
                  {errors.email && <p className="text-xs text-red-500">{errors.email.message}</p>}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Source *</Label>
                    <Select onValueChange={(v) => setValue("leadSourceId", v, { shouldValidate: true })}>
                      <SelectTrigger className="h-9 text-sm">
                        <SelectValue
                          placeholder={sources.isLoading ? "Loading…" : "Select source"}
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {(sources.data ?? []).map((s) => (
                          <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {errors.leadSourceId && <p className="text-xs text-red-500">{errors.leadSourceId.message}</p>}
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Priority</Label>
                    <Select defaultValue="medium" onValueChange={(v) => setValue("priority", v as FormData["priority"])}>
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
                </div>

                {/*
                  BLOCKED BY CLIENT DATA: `products` holds zero rows pending
                  master data (docs/templates/README.md). Product selection is
                  removed rather than offered from a fake list — a lead can be
                  created and assigned a product once master data lands and
                  `product_id` is editable from the detail view.
                */}
                <div className="rounded-lg border border-dashed px-3 py-2.5 text-xs text-muted-foreground">
                  Product selection is unavailable until the loan product catalogue is
                  configured. This lead can still be created and a product assigned later.
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Loan Amount (₹)</Label>
                  <Input {...register("loanAmount")} type="number" placeholder="500000" className="h-9 text-sm" />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Property / Preferred Location</Label>
                  <Input {...register("propertyLocation")} placeholder="Indore, MP" className="h-9 text-sm" />
                </div>

                <div className="flex gap-3 pt-2">
                  <Button type="button" variant="outline" onClick={handleClose} className="flex-1 cursor-pointer">
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={isSubmitting}
                    className="flex-1 cursor-pointer"
                    style={{ background: "linear-gradient(135deg, oklch(0.42 0.18 245), oklch(0.38 0.16 260))" }}
                  >
                    {isSubmitting ? "Creating..." : "Create Lead"}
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
