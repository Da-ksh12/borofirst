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
import { motion, AnimatePresence } from "motion/react";
import { X, ListTodo, AlertTriangle } from "lucide-react";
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
              <div className="px-6 py-4 flex items-center justify-between border-b border-slate-100 flex-shrink-0"
                style={{ background: "linear-gradient(135deg, oklch(0.97 0.01 245), white)" }}>
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center"
                    style={{ background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.30 0.12 255))" }}>
                    <ListTodo className="w-4 h-4 text-white" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-800">New Task</h2>
                    <p className="text-xs text-slate-500">Create a follow-up or reminder</p>
                  </div>
                </div>
                <button type="button" onClick={handleClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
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

                <div className="space-y-1.5">
                  <Label className="text-xs">Title *</Label>
                  <Input {...register("title")} placeholder="Call customer about pending documents" className="h-9 text-sm" />
                  {errors.title && <p className="text-xs text-red-500">{errors.title.message}</p>}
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

                <div className="flex gap-3 pt-2">
                  <Button type="button" variant="outline" onClick={handleClose} className="flex-1 cursor-pointer">
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={isSubmitting}
                    className="flex-1 cursor-pointer"
                    style={{ background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.30 0.12 255))" }}
                  >
                    {isSubmitting ? "Creating…" : "Create Task"}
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
