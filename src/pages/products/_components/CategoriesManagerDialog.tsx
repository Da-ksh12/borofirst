/**
 * Manage Categories.
 *
 * `product_categories` has no `deleted_at` and `products.category_id` is
 * `on delete restrict` (migration 0004) — a category can be deactivated but
 * never deleted through this UI, which is a schema decision (a category with
 * products under it must not silently vanish from history), not a missing
 * "Delete" button.
 */
import { useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Tags, Plus, Loader2, ShieldCheck, Home } from "lucide-react";
import { notify } from "@/lib/toast.ts";
import {
  useProductCategories, useCreateProductCategory, useSetCategoryActive,
} from "@/data/products.ts";

type Props = {
  open: boolean;
  onClose: () => void;
  canWrite: boolean;
};

export default function CategoriesManagerDialog({ open, onClose, canWrite }: Props) {
  const categories = useProductCategories();
  const create = useCreateProductCategory();
  const setActive = useSetCategoryActive();

  const [form, setForm] = useState({ code: "", name: "", isSecured: false, requiresProperty: false });

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!form.code.trim() || !form.name.trim()) {
      notify.error("Enter both a code (like HL) and a name (like Home Loan).");
      return;
    }
    try {
      await create.mutateAsync({
        code: form.code.trim().toUpperCase(),
        name: form.name.trim(),
        is_secured: form.isSecured,
        requires_property: form.requiresProperty,
      });
      notify.success(`Category "${form.name}" added`);
      setForm({ code: "", name: "", isSecured: false, requiresProperty: false });
    } catch (err) {
      notify.error(err, "Could not create category");
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-3 mb-1">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center"
              style={{ background: "color-mix(in oklch, var(--brand-green) 14%, transparent)" }}>
              <Tags className="w-5 h-5" style={{ color: "var(--brand-green-deep)" }} />
            </div>
            <div>
              <DialogTitle>Product Categories</DialogTitle>
              <DialogDescription>Home Loan, LAP, Business Loan, and the rest of the hierarchy.</DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-1.5 max-h-64 overflow-y-auto -mx-1 px-1">
          {categories.isLoading ? (
            <p className="text-xs text-muted-foreground py-4 text-center">Loading…</p>
          ) : (categories.data ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground py-4 text-center">No categories yet — add the first one below.</p>
          ) : (
            (categories.data ?? []).map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-muted/50">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-medium text-foreground truncate">{c.name}</p>
                    <span className="text-[10px] font-mono text-muted-foreground">{c.code}</span>
                  </div>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-[11px] text-muted-foreground">{c.product_count} product{c.product_count === 1 ? "" : "s"}</span>
                    {c.is_secured && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-info-fg"><ShieldCheck className="size-3" /> Secured</span>
                    )}
                    {c.requires_property && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-warning-fg"><Home className="size-3" /> Property</span>
                    )}
                  </div>
                </div>
                <Switch
                  checked={c.is_active}
                  disabled={!canWrite || setActive.isPending}
                  onCheckedChange={(v) =>
                    setActive.mutate(
                      { id: c.id, isActive: v },
                      {
                        onSuccess: () => notify.success(v ? "Category activated" : "Category deactivated"),
                        onError: (e) => notify.error(e, "Could not update category"),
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
            <p className="text-xs font-semibold text-muted-foreground">Add Category</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Code *</Label>
                <Input
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                  placeholder="HL"
                  className="h-9 text-sm font-mono uppercase"
                  autoComplete="off"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Name *</Label>
                <Input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Home Loan"
                  className="h-9 text-sm"
                />
              </div>
            </div>
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                <Checkbox checked={form.isSecured} onCheckedChange={(v) => setForm({ ...form, isSecured: v === true })} />
                Secured
              </label>
              <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                <Checkbox checked={form.requiresProperty} onCheckedChange={(v) => setForm({ ...form, requiresProperty: v === true })} />
                Requires property
              </label>
            </div>
            <Button
              type="submit"
              size="sm"
              disabled={create.isPending}
              className="gap-1.5 text-xs cursor-pointer"
            >
              {create.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              Add Category
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
