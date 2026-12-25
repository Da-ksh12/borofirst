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
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Combobox, type ComboboxOption } from "@/components/ui/combobox.tsx";
import { FormModal, FormFooter, FormError, Field } from "@/components/ui/form-modal.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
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
    register, handleSubmit, setValue, reset,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(schema), defaultValues: { assigneeId: "", reason: "" } });

  const assign = useAssignLead();
  const employees = useManagers();
  const [serverError, setServerError] = useState<string | null>(null);
  const [assigneeId, setAssigneeId] = useState("");

  // Start clean every time the dialog opens — the previous pick used to linger.
  useEffect(() => {
    if (open) { reset({ assigneeId: "", reason: "" }); setAssigneeId(""); setServerError(null); }
  }, [open, reset]);

  const candidates = (employees.data ?? []).filter((e) => e.id !== lead.assigned_to_id);
  const assigneeOptions: ComboboxOption[] = candidates.map((e) => ({
    value: e.id,
    label: e.name,
    hint: e.department ?? undefined,
  }));

  const onSubmit = async (data: FormData) => {
    setServerError(null);
    try {
      await assign.mutateAsync({
        leadId: lead.id,
        assigneeId: data.assigneeId,
        reason: data.reason?.trim() || undefined,
      });
      notify.success(lead.assigned_to_id ? "Lead reassigned" : "Lead assigned");
      onClose();
    } catch (e) {
      setServerError(toAppError(e).message);
      notify.error(e, "Could not reassign lead");
    }
  };

  return (
    <FormModal
      open={open}
      onClose={onClose}
      busy={isSubmitting}
      size="sm"
      title={lead.assigned_to_id ? "Reassign Lead" : "Assign Lead"}
      subtitle={lead.lead_number}
      icon={UserCheck}
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {serverError && <FormError>{serverError}</FormError>}

        <Field
          label="Assign to"
          required
          error={errors.assigneeId?.message}
          hint={!employees.isLoading && assigneeOptions.length === 0 ? "No employees are available to assign to." : undefined}
        >
          <Combobox
            options={assigneeOptions}
            value={assigneeId}
            onChange={(v) => { setAssigneeId(v); setValue("assigneeId", v, { shouldValidate: true }); }}
            loading={employees.isLoading}
            placeholder="Select an employee"
            searchPlaceholder="Search employees…"
            emptyText="No matching employees."
          />
        </Field>

        <Field label="Reason (optional)">
          <Textarea {...register("reason")} className="min-h-16 text-sm" placeholder="Why is this being reassigned?" />
        </Field>

        <FormFooter>
          <Button type="button" variant="outline" onClick={onClose} className="flex-1 cursor-pointer" disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting} className="flex-1 cursor-pointer">
            {isSubmitting ? "Assigning…" : "Confirm"}
          </Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}
