/**
 * Create Task modal.
 *
 * Wires the "New Task" button — confirmed dead in the runtime audit
 * (docs/RUNTIME_APPLICATION_AUDIT.md: click-tested live, zero modal, zero
 * network call, zero console error) — to `create_task()` (migration 0028), a
 * complete, already-working engine function that had no UI calling it. This
 * does not invent task semantics: entity linking, SLA due-date derivation,
 * and assignment history are all the engine's own behavior, not duplicated
 * here.
 *
 * Fields are exactly what `create_task()` accepts. "Assigned To" defaults to
 * the creator (self-assignment is the common case — logging your own
 * follow-up) but can be reassigned to any employee `useManagers()` returns,
 * matching the same picker AssignLeadModal uses.
 */
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { FormModal, FormFooter } from "@/components/ui/form-modal.tsx";
import { ListTodo, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import { Combobox, type ComboboxOption } from "@/components/ui/combobox.tsx";
import { notify } from "@/lib/toast.ts";
import { useCreateTask } from "@/data/tasks.ts";
import { useLeads } from "@/data/leads.ts";
import { useManagers } from "@/data/users.ts";
import { useAuthContext } from "@/hooks/use-iam.ts";

const schema = z.object({
  title: z.string().min(3, "Required"),
  description: z.string().optional(),
  leadId: z.string().optional(),
  assigneeId: z.string().optional(),
  priority: z.enum(["low", "medium", "high", "urgent"]),
  dueAt: z.string().optional(),
});

type FormData = z.infer<typeof schema>;

type Props = {
  open: boolean;
  onClose: () => void;
};

export default function CreateTaskModal({ open, onClose }: Props) {
  const {
    register,
    handleSubmit,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(schema), defaultValues: { priority: "medium" } });

  const createTask = useCreateTask();
  const leads = useLeads({ limit: 50 });
  const employees = useManagers();
  const auth = useAuthContext();
  const [serverError, setServerError] = useState<string | null>(null);
  const [leadId, setLeadId] = useState<string | undefined>(undefined);
  const [assigneeId, setAssigneeId] = useState<string | undefined>(auth?.employee?.id);

  const leadOptions: ComboboxOption[] = (leads.data ?? []).map((l) => ({
    value: l.id,
    label: `${l.lead_number} · ${l.first_name} ${l.last_name ?? ""}`.trim(),
  }));

  const assigneeOptions: ComboboxOption[] = [
    ...(auth?.employee ? [{ value: auth.employee.id, label: "Myself" }] : []),
    ...(employees.data ?? [])
      .filter((e) => e.id !== auth?.employee?.id)
      .map((e) => ({ value: e.id, label: e.name, hint: e.department ?? undefined })),
  ];

  const handleClose = () => {
    reset();
    setServerError(null);
    onClose();
  };

  const onSubmit = async (data: FormData) => {
    setServerError(null);
    try {
      await createTask.mutateAsync({
        title: data.title,
        description: data.description || null,
        entity_type: data.leadId ? "lead" : null,
        entity_id: data.leadId || null,
        assign_to_employee_id: data.assigneeId || auth?.employee?.id || null,
        priority: data.priority,
        due_at: data.dueAt ? new Date(data.dueAt).toISOString() : null,
      });
      notify.success("Task created");
      handleClose();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not create task";
      setServerError(message);
      notify.error(e, "Could not create task");
    }
  };

  return (
    <FormModal open={open} onClose={handleClose} size="md" title="New Task" subtitle="Create a follow-up or reminder" icon={ListTodo}>
      <form onSubmit={handleSubmit(onSubmit)} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
                {serverError && (
                  <div role="alert" className="flex items-start gap-2 rounded-lg border border-danger-border bg-danger-bg px-3 py-2.5 text-xs text-danger">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    <span>{serverError}</span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label className="text-xs">Title *</Label>
                  <Input {...register("title")} placeholder="Call customer about pending documents" className="h-9 text-sm" />
                  {errors.title && <p className="text-xs text-danger">{errors.title.message}</p>}
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Description</Label>
                  <Textarea {...register("description")} className="text-sm min-h-16" placeholder="Details for whoever picks this up" />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Related Lead</Label>
                  <Combobox
                    options={leadOptions}
                    value={leadId}
                    onChange={(v) => { setLeadId(v); setValue("leadId", v); }}
                    loading={leads.isLoading}
                    placeholder="None"
                    searchPlaceholder="Search leads…"
                    emptyText="No matching leads."
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Priority</Label>
                    <Select defaultValue="medium" onValueChange={(v) => setValue("priority", v as FormData["priority"])}>
                      <SelectTrigger className="h-9 w-full text-sm">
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
                    <Label className="text-xs">Due date</Label>
                    <Input {...register("dueAt")} type="datetime-local" className="h-9 text-sm" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Assign to</Label>
                  <Combobox
                    options={assigneeOptions}
                    value={assigneeId}
                    onChange={(v) => { setAssigneeId(v); setValue("assigneeId", v); }}
                    loading={employees.isLoading}
                    placeholder="Myself"
                    searchPlaceholder="Search employees…"
                    emptyText="No matching employees."
                  />
                </div>

                <FormFooter>
                  <Button type="button" variant="outline" onClick={handleClose} className="flex-1 cursor-pointer">
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={isSubmitting}
                    className="flex-1 cursor-pointer"
                  >
                    {isSubmitting ? "Creating…" : "Create Task"}
                  </Button>
                </FormFooter>
      </form>
    </FormModal>
  );
}
