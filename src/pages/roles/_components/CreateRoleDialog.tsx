/**
 * New Role.
 *
 * `company_id` is resolved server-round-trip from the caller's own
 * `employees` row (`useCreateRole`, data/roles.ts) rather than guessed — this
 * deployment has 3 companies, so there is no safe default. A new role starts
 * with zero permission grants; `role_permissions_write` is `is_super_admin()`
 * only, so granting its first permission happens from RoleDetailDrawer right
 * after, not in this form.
 */
import { useState } from "react";
import { FormModal, FormFooter } from "@/components/ui/form-modal.tsx";
import { ShieldPlus, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { SCOPE_CHOICES, useCreateRole } from "@/data/roles.ts";

type Props = {
  open: boolean;
  onClose: () => void;
  /** Called with the new role's id right after a successful create, so the
   * list can jump to and highlight it — otherwise it lands wherever sort
   * order puts it, often off the visible page. */
  onCreated?: (id: string) => void;
};

const PRINCIPAL_TYPES = [
  { value: "employee", label: "Employee" },
  { value: "partner", label: "Partner" },
  { value: "customer", label: "Customer" },
];

const SCOPE_LEVELS = SCOPE_CHOICES;

export default function CreateRoleDialog({ open, onClose, onCreated }: Props) {
  const create = useCreateRole();
  const [form, setForm] = useState({
    code: "", name: "", description: "", principal_type: "employee", scope_level: "self",
  });
  const [error, setError] = useState<string | null>(null);

  const handleClose = () => {
    setForm({ code: "", name: "", description: "", principal_type: "employee", scope_level: "self" });
    setError(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const id = await create.mutateAsync({
        code: form.code.trim().toLowerCase().replace(/\s+/g, "_"),
        name: form.name.trim(),
        description: form.description.trim() || null,
        principal_type: form.principal_type,
        scope_level: form.scope_level,
      });
      notify.success(`Role "${form.name}" created`, "Open it to grant its first permissions.");
      onCreated?.(id);
      handleClose();
    } catch (err) {
      setError(toAppError(err).message);
    }
  };

  return (
    <FormModal open={open} onClose={handleClose} size="md" title="New Role" subtitle="Create a role, then grant its permissions" icon={ShieldPlus}>
      <form onSubmit={handleSubmit} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
                {error && (
                  <div role="alert" className="flex items-start gap-2 rounded-lg border border-danger-border bg-danger-bg px-3 py-2.5 text-xs text-danger">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /><span>{error}</span>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Code *</Label>
                    <Input required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="regional_auditor" className="h-9 text-sm font-mono" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Name *</Label>
                    <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Regional Auditor" className="h-9 text-sm" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Description</Label>
                  <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="text-sm min-h-16" placeholder="What this role is for" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Holder type</Label>
                  <Select value={form.principal_type} onValueChange={(v) => setForm({ ...form, principal_type: v })}>
                    <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {PRINCIPAL_TYPES.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Data scope</Label>
                  <Select value={form.scope_level} onValueChange={(v) => setForm({ ...form, scope_level: v })}>
                    <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {SCOPE_LEVELS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <FormFooter>
                  <Button type="button" variant="outline" onClick={handleClose} className="flex-1 cursor-pointer" disabled={create.isPending}>Cancel</Button>
                  <Button type="submit" disabled={create.isPending} className="flex-1 cursor-pointer">
                    {create.isPending ? "Creating…" : "Create Role"}
                  </Button>
                </FormFooter>
      </form>
    </FormModal>
  );
}
