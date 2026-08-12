/**
 * Assign / Reassign a lead.
 *
 * Deliberately not part of EditLeadModal. The permission catalog grants
 * `leads.edit` to individual-contributor roles (rm, srm, sales_executive,
 * telecaller) but withholds `leads.assign` from all four — verified live
 * against the real `role_permissions` table (see migration 0055). Only
 * team_leader and above hold both. Folding assignment into the general edit
 * form would blur a distinction the business itself draws.
 *
 * The mutation (`useAssignLead`, data/leads.ts) calls `reassign_lead()`
 * (0055), the one path that: checks `leads.assign` + `can_access_case()`,
 * writes `lead_assignments` history, syncs the denormalised
 * `leads.assigned_to_id`/`org_unit_id` RLS actually reads, and emits
 * `lead.assigned`/`lead.reassigned`. This component does not duplicate that
 * decision client-side — `perms.can("leads","assign")` below only controls
 * whether the button is worth showing; the database still decides.
 */
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion, AnimatePresence } from "motion/react";
import { X, UserCheck, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import { notify } from "@/lib/toast.ts";
import { useAssignLead, type Lead } from "@/data/leads.ts";
import { useManagers } from "@/data/users.ts";

const schema = z.object({
  assigneeId: z.string().min(1, "Select who this lead should go to"),
  reason: z.string().optional(),
});

type FormData = z.infer<typeof schema>;

type Props = {
  lead: Lead;
  open: boolean;
  onClose: () => void;
};

export default function AssignLeadModal({ lead, open, onClose }: Props) {
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(schema) });

  const assign = useAssignLead();
  const employees = useManagers();
  const [serverError, setServerError] = useState<string | null>(null);

  const candidates = (employees.data ?? []).filter((e) => e.id !== lead.assigned_to_id);

  const onSubmit = async (data: FormData) => {
    setServerError(null);
    try {
      await assign.mutateAsync({
        leadId: lead.id,
        assigneeId: data.assigneeId,
        reason: data.reason,
      });
      notify.success("Lead reassigned");
      onClose();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not reassign lead";
      setServerError(message);
      notify.error(e, "Could not reassign lead");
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
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md pointer-events-auto overflow-hidden">
              <div className="px-6 py-4 flex items-center justify-between border-b border-slate-100"
                style={{ background: "linear-gradient(135deg, oklch(0.97 0.01 245), white)" }}>
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center"
                    style={{ background: "linear-gradient(135deg, oklch(0.42 0.18 245), oklch(0.38 0.16 260))" }}>
                    <UserCheck className="w-4 h-4 text-white" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-800">
                      {lead.assigned_to_id ? "Reassign Lead" : "Assign Lead"}
                    </h2>
                    <p className="text-xs text-slate-500">{lead.lead_number}</p>
                  </div>
                </div>
                <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
                  <X className="w-4 h-4 text-slate-400" />
                </button>
              </div>

              <form onSubmit={handleSubmit(onSubmit)} className="p-6 space-y-4">
                {serverError && (
                  <div role="alert" className="flex items-start gap-2 rounded-lg border border-danger-border bg-danger-bg px-3 py-2.5 text-xs text-danger">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    <span>{serverError}</span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label className="text-xs">Assign to *</Label>
                  <Select onValueChange={(v) => setValue("assigneeId", v, { shouldValidate: true })}>
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue placeholder={employees.isLoading ? "Loading…" : "Select an employee"} />
                    </SelectTrigger>
                    <SelectContent className="max-h-64">
                      {candidates.map((e) => (
                        <SelectItem key={e.id} value={e.id}>
                          {e.name}{e.department ? ` · ${e.department}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {errors.assigneeId && <p className="text-xs text-red-500">{errors.assigneeId.message}</p>}
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Reason (optional)</Label>
                  <Textarea {...register("reason")} className="text-sm min-h-16" placeholder="Why is this being reassigned?" />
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
                    {isSubmitting ? "Assigning…" : "Confirm"}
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
