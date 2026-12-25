/**
 * New Target — writes a `performance_targets` row via `create_target()`.
 * Scope follows the level: 'branch' targets pin an org unit, 'nsm'/'rsm'/'bsm'
 * targets pin the accountable employee (their whole subtree rolls up via
 * `employee_hierarchy_closure` — see 0075), 'corporate' pins neither.
 */
import { useEffect, useState } from "react";
import { FormModal, FormFooter } from "@/components/ui/form-modal.tsx";
import { Crosshair, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import { Combobox } from "@/components/ui/combobox.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { useCreateTarget, type TargetCategory, type TargetLevel, type TargetPeriodType, type TargetUnit } from "@/data/targets.ts";
import { useOrgUnits } from "@/data/org.ts";
import { useManagers } from "@/data/users.ts";
import { useProducts } from "@/data/products.ts";

type Props = { open: boolean; onClose: () => void; onCreated?: (id: string) => void };

const CATEGORIES: { value: TargetCategory; label: string; unit: TargetUnit }[] = [
  { value: "leads", label: "Leads", unit: "count" },
  { value: "logins", label: "Logins (lender)", unit: "count" },
  { value: "sanctions", label: "Sanctions", unit: "currency" },
  { value: "disbursements", label: "Disbursements", unit: "currency" },
  { value: "revenue", label: "Revenue", unit: "currency" },
  { value: "active_partners", label: "Active Partners", unit: "count" },
  { value: "products", label: "Product-wise Disbursement", unit: "currency" },
  { value: "quality", label: "Quality (sanction rate)", unit: "percent" },
  { value: "tat", label: "TAT (days)", unit: "days" },
];

const LEVELS: { value: TargetLevel; label: string }[] = [
  { value: "corporate", label: "Corporate" },
  { value: "nsm", label: "NSM" },
  { value: "rsm", label: "RSM" },
  { value: "bsm", label: "BSM" },
  { value: "branch", label: "Branch" },
];

const PERIOD_TYPES: { value: TargetPeriodType; label: string }[] = [
  { value: "monthly", label: "Monthly" },
  { value: "quarterly", label: "Quarterly" },
  { value: "half_yearly", label: "Half-yearly" },
  { value: "annual", label: "Annual" },
];

const EMPTY_FORM = {
  category: "" as TargetCategory | "",
  level: "" as TargetLevel | "",
  periodType: "monthly" as TargetPeriodType,
  periodStart: "",
  periodEnd: "",
  targetValue: "",
  orgUnitId: "",
  assignedEmployeeId: "",
  productId: "",
  notes: "",
};

export default function CreateTargetDialog({ open, onClose, onCreated }: Props) {
  const create = useCreateTarget();
  const orgUnits = useOrgUnits();
  const { data: managers } = useManagers();
  const { data: products } = useProducts();
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);

  const category = CATEGORIES.find((c) => c.value === form.category);

  useEffect(() => {
    if (!open) setForm(EMPTY_FORM);
  }, [open]);

  const handleClose = () => { setForm(EMPTY_FORM); setError(null); onClose(); };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!form.category || !form.level || !form.periodStart || !form.periodEnd || !form.targetValue) {
      setError("Category, level, period and target value are all required.");
      return;
    }
    if (form.level === "branch" && !form.orgUnitId) {
      setError("A branch-level target needs a branch.");
      return;
    }
    if (["nsm", "rsm", "bsm"].includes(form.level) && !form.assignedEmployeeId) {
      setError("Pick the employee accountable for this target.");
      return;
    }
    if (form.category === "products" && !form.productId) {
      setError("A product-wise target needs a product.");
      return;
    }
    try {
      const id = await create.mutateAsync({
        category: form.category as TargetCategory,
        level: form.level as TargetLevel,
        periodType: form.periodType,
        periodStart: form.periodStart,
        periodEnd: form.periodEnd,
        targetValue: Number(form.targetValue),
        unit: category!.unit,
        orgUnitId: form.level === "branch" ? form.orgUnitId : null,
        assignedEmployeeId: ["nsm", "rsm", "bsm"].includes(form.level) ? form.assignedEmployeeId : null,
        productId: form.category === "products" ? form.productId : null,
        notes: form.notes.trim() || null,
      });
      notify.success("Target created as draft — activate it to make it count towards achievement.");
      onCreated?.(id);
      handleClose();
    } catch (err) {
      setError(toAppError(err).message);
    }
  };

  const branchOptions = (orgUnits.data ?? []).filter((u) => u.unit_type === "branch");

  return (
    <FormModal open={open} onClose={handleClose} size="lg" title="New Target" subtitle="Set a goal for a person, branch or product" icon={Crosshair}>
      <form onSubmit={(e) => void handleSubmit(e)} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
                {error && (
                  <div role="alert" className="flex items-start gap-2 rounded-lg border border-danger-border bg-danger-bg px-3 py-2.5 text-xs text-danger">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /><span>{error}</span>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Category *</Label>
                    <Select value={form.category} onValueChange={(v) => setForm({ ...form, category: v as TargetCategory })}>
                      <SelectTrigger className="h-9 w-full text-sm"><SelectValue placeholder="Select" /></SelectTrigger>
                      <SelectContent>
                        {CATEGORIES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Level *</Label>
                    <Select value={form.level} onValueChange={(v) => setForm({ ...form, level: v as TargetLevel, orgUnitId: "", assignedEmployeeId: "" })}>
                      <SelectTrigger className="h-9 w-full text-sm"><SelectValue placeholder="Select" /></SelectTrigger>
                      <SelectContent>
                        {LEVELS.map((l) => <SelectItem key={l.value} value={l.value}>{l.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {form.level === "branch" && (
                  <div className="space-y-1.5">
                    <Label className="text-xs">Branch *</Label>
                    <Combobox
                      options={branchOptions.map((b) => ({ value: b.id, label: b.name }))}
                      value={form.orgUnitId}
                      onChange={(v) => setForm({ ...form, orgUnitId: v })}
                      placeholder="Select branch"
                      searchPlaceholder="Search branches…"
                    />
                  </div>
                )}

                {["nsm", "rsm", "bsm"].includes(form.level) && (
                  <div className="space-y-1.5">
                    <Label className="text-xs">Accountable employee *</Label>
                    <Combobox
                      options={(managers ?? []).map((m) => ({ value: m.id, label: m.name, hint: m.department ?? undefined }))}
                      value={form.assignedEmployeeId}
                      onChange={(v) => setForm({ ...form, assignedEmployeeId: v })}
                      placeholder="Select employee"
                      searchPlaceholder="Search employees…"
                    />
                  </div>
                )}

                {form.category === "products" && (
                  <div className="space-y-1.5">
                    <Label className="text-xs">Product *</Label>
                    <Select value={form.productId} onValueChange={(v) => setForm({ ...form, productId: v })}>
                      <SelectTrigger className="h-9 w-full text-sm"><SelectValue placeholder="Select product" /></SelectTrigger>
                      <SelectContent>
                        {(products ?? []).map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Period type *</Label>
                    <Select value={form.periodType} onValueChange={(v) => setForm({ ...form, periodType: v as TargetPeriodType })}>
                      <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {PERIOD_TYPES.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Target value * {category ? `(${category.unit})` : ""}</Label>
                    <Input type="number" min="0" step="any" required value={form.targetValue}
                      onChange={(e) => setForm({ ...form, targetValue: e.target.value })}
                      placeholder={category?.unit === "currency" ? "5000000" : category?.unit === "days" ? "7" : "50"}
                      className="h-9 text-sm" />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Period start *</Label>
                    <Input type="date" required value={form.periodStart} onChange={(e) => setForm({ ...form, periodStart: e.target.value })} className="h-9 text-sm" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Period end *</Label>
                    <Input type="date" required value={form.periodEnd} onChange={(e) => setForm({ ...form, periodEnd: e.target.value })} className="h-9 text-sm" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Notes</Label>
                  <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Optional context" className="text-sm" rows={2} />
                </div>

                <FormFooter>
                  <Button type="button" variant="outline" onClick={handleClose} className="flex-1 cursor-pointer" disabled={create.isPending}>Cancel</Button>
                  <Button type="submit" disabled={create.isPending} className="flex-1 cursor-pointer">
                    {create.isPending ? "Creating…" : "Create Target"}
                  </Button>
                </FormFooter>
      </form>
    </FormModal>
  );
}
