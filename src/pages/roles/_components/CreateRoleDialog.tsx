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
import { motion, AnimatePresence } from "motion/react";
import { X, ShieldPlus, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { useCreateRole } from "@/data/roles.ts";

type Props = {
  open: boolean;
  onClose: () => void;
};

const PRINCIPAL_TYPES = [
  { value: "employee", label: "Employee" },
  { value: "partner", label: "Partner" },
  { value: "customer", label: "Customer" },
];

const SCOPE_LEVELS = [
  { value: "self", label: "Self — only rows the user owns" },
  { value: "team", label: "Team — self + direct/indirect reports" },
  { value: "branch", label: "Branch — the user's org unit subtree" },
  { value: "department", label: "Department — all rows in the department" },
  { value: "company", label: "Company — everything" },
];

export default function CreateRoleDialog({ open, onClose }: Props) {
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
      await create.mutateAsync({
        code: form.code.trim().toLowerCase().replace(/\s+/g, "_"),
        name: form.name.trim(),
        description: form.description.trim() || null,
        principal_type: form.principal_type,
        scope_level: form.scope_level,
      });
      notify.success(`Role "${form.name}" created`, "Open it to grant its first permissions.");
      handleClose();
    } catch (err) {
      setError(toAppError(err).message);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 bg-black/30 backdrop-blur-sm" onClick={handleClose} />
          <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95 }} transition={{ duration: 0.2 }} className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md pointer-events-auto overflow-hidden">
              <div className="px-6 py-4 flex items-center justify-between border-b border-slate-100" style={{ background: "linear-gradient(135deg, oklch(0.97 0.01 245), white)" }}>
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.30 0.12 255))" }}>
                    <ShieldPlus className="w-4 h-4 text-white" />
                  </div>
                  <h2 className="text-sm font-bold text-slate-800">New Role</h2>
                </div>
                <button type="button" onClick={handleClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4 text-slate-400" /></button>
              </div>
              <form onSubmit={handleSubmit} className="p-6 space-y-4">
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
                    <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {PRINCIPAL_TYPES.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Data scope</Label>
                  <Select value={form.scope_level} onValueChange={(v) => setForm({ ...form, scope_level: v })}>
                    <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {SCOPE_LEVELS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex gap-3 pt-2">
                  <Button type="button" variant="outline" onClick={handleClose} className="flex-1 cursor-pointer" disabled={create.isPending}>Cancel</Button>
                  <Button type="submit" disabled={create.isPending} className="flex-1 cursor-pointer" style={{ background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.30 0.12 255))" }}>
                    {create.isPending ? "Creating…" : "Create Role"}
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
