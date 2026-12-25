/**
 * Manage Departments.
 *
 * `departments` has no `deleted_at`-free hard delete exposed here — same
 * reasoning as `product_categories`/`CategoriesManagerDialog.tsx`: employees,
 * tasks and queues reference a department by id, and it must not silently
 * vanish from their history. Deactivate instead.
 */
import { useEffect, useRef, useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Building2, Plus, Loader2, Users } from "lucide-react";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { cn } from "@/lib/utils.ts";
import {
  useManagedDepartments, useCreateDepartment, useSetDepartmentActive,
} from "@/data/org.ts";

type Props = {
  open: boolean;
  onClose: () => void;
  canWrite: boolean;
};

export default function DepartmentsManagerDialog({ open, onClose, canWrite }: Props) {
  const departments = useManagedDepartments();
  const create = useCreateDepartment();
  const setActive = useSetDepartmentActive();

  const [form, setForm] = useState({ code: "", name: "" });
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());

  // The list has no pagination, but it does sit in a fixed-height scroll
  // area — a new department appended below the fold looked exactly like the
  // add silently failed. Scroll to it and flash it instead.
  useEffect(() => {
    if (!highlightId) return;
    rowRefs.current.get(highlightId)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    const timer = setTimeout(() => setHighlightId(null), 2500);
    return () => clearTimeout(timer);
  }, [highlightId]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!form.code.trim() || !form.name.trim()) {
      notify.error("Code and name are required.");
      return;
    }
    try {
      const id = await create.mutateAsync({ code: form.code.trim().toUpperCase(), name: form.name.trim() });
      notify.success(`Department "${form.name}" added`);
      setForm({ code: "", name: "" });
      setHighlightId(id);
    } catch (err) {
      notify.error(toAppError(err).message, "Could not create department");
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-3 mb-1">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: "oklch(0.45 0.14 260 / 10%)" }}>
              <Building2 className="w-5 h-5" style={{ color: "oklch(0.45 0.14 260)" }} />
            </div>
            <div>
              <DialogTitle>Departments</DialogTitle>
              <DialogDescription>Org structure — Sales, Credit, Operations, and the rest.</DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-1.5 max-h-64 overflow-y-auto -mx-1 px-1">
          {departments.isLoading ? (
            <p className="text-xs text-muted-foreground py-4 text-center">Loading…</p>
          ) : (departments.data ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground py-4 text-center">No departments yet — add the first one below.</p>
          ) : (
            (departments.data ?? []).map((d) => (
              <div
                key={d.id}
                ref={(el) => { if (el) rowRefs.current.set(d.id, el); else rowRefs.current.delete(d.id); }}
                className={cn(
                  "flex items-center justify-between gap-2 px-3 py-2 rounded-lg transition-colors",
                  d.id === highlightId ? "duration-1000 bg-primary/15" : "duration-[--duration-fast] bg-muted/50",
                )}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-medium text-foreground truncate">{d.name}</p>
                    <span className="text-[10px] font-mono text-muted-foreground">{d.code}</span>
                  </div>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="inline-flex items-center gap-0.5 text-[11px] text-muted-foreground">
                      <Users className="size-3" /> {d.employee_count} employee{d.employee_count === 1 ? "" : "s"}
                    </span>
                  </div>
                </div>
                <Switch
                  checked={d.is_active}
                  disabled={!canWrite || setActive.isPending}
                  onCheckedChange={(v) =>
                    setActive.mutate(
                      { id: d.id, isActive: v },
                      {
                        onSuccess: () => notify.success(v ? "Department activated" : "Department deactivated"),
                        onError: (e) => notify.error(e, "Could not update department"),
                      },
                    )
                  }
                />
              </div>
            ))
          )}
        </div>

        {canWrite && (
          <form onSubmit={handleAdd} className="space-y-3 pt-3 border-t border-border">
            <p className="text-xs font-semibold text-muted-foreground">Add Department</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Code *</Label>
                <Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="RISK" className="h-9 text-sm font-mono" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Name *</Label>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Risk Management" className="h-9 text-sm" />
              </div>
            </div>
            <Button
              type="submit"
              size="sm"
              disabled={create.isPending}
              className="gap-1.5 text-xs cursor-pointer"
            >
              {create.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              Add Department
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
