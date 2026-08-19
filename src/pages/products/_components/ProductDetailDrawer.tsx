/**
 * Product detail — view, edit, approve, activate/deactivate, soft-delete.
 *
 * Write controls gate on `settings.configure` (what `products_admin_write`,
 * 0021, actually checks), same reasoning as `data/products.ts`'s header
 * comment and the identical pattern in `RoleDetailDrawer`.
 */
import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { X, Pencil, ShieldCheck, Home, ScrollText, Umbrella, Trash2, CheckCircle2 } from "lucide-react";
import { Switch } from "@/components/ui/switch.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { notify } from "@/lib/toast.ts";
import {
  useSetProductActive, useApproveProduct, useUpdateProduct, useDeleteProduct, type Product,
} from "@/data/products.ts";
import { useAuthContext, usePermissions } from "@/hooks/use-iam.ts";

type Props = {
  product: Product | null;
  onClose: () => void;
};

export default function ProductDetailDrawer({ product, onClose }: Props) {
  const perms = usePermissions();
  const auth = useAuthContext();
  const canWrite = perms.isSuperAdmin || perms.can("settings", "configure");

  const setActive = useSetProductActive();
  const approve = useApproveProduct();
  const update = useUpdateProduct();
  const del = useDeleteProduct();

  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [form, setForm] = useState({
    name: "", description: "", minAmount: "", maxAmount: "", minTenure: "", maxTenure: "",
    requiresLegalReview: false, requiresTechnicalReview: false, requiresProperty: false, requiresInsurance: false,
  });

  useEffect(() => {
    if (!product) return;
    setEditing(false);
    setForm({
      name: product.name,
      description: product.description ?? "",
      minAmount: product.min_amount?.toString() ?? "",
      maxAmount: product.max_amount?.toString() ?? "",
      minTenure: product.min_tenure_months?.toString() ?? "",
      maxTenure: product.max_tenure_months?.toString() ?? "",
      requiresLegalReview: product.requires_legal_review,
      requiresTechnicalReview: product.requires_technical_review,
      requiresProperty: product.requires_property,
      requiresInsurance: product.requires_insurance,
    });
  }, [product]);

  if (!product) return null;

  const saveEdit = async () => {
    const minAmount = form.minAmount.trim() ? Number(form.minAmount) : null;
    const maxAmount = form.maxAmount.trim() ? Number(form.maxAmount) : null;
    const minTenure = form.minTenure.trim() ? Number(form.minTenure) : null;
    const maxTenure = form.maxTenure.trim() ? Number(form.maxTenure) : null;
    if (minAmount !== null && maxAmount !== null && maxAmount < minAmount) {
      notify.error("Max amount must be greater than or equal to min amount.");
      return;
    }
    if (minTenure !== null && maxTenure !== null && maxTenure < minTenure) {
      notify.error("Max tenure must be greater than or equal to min tenure.");
      return;
    }
    try {
      await update.mutateAsync({
        id: product.id,
        fields: {
          name: form.name.trim(),
          description: form.description.trim() || null,
          min_amount: minAmount,
          max_amount: maxAmount,
          min_tenure_months: minTenure,
          max_tenure_months: maxTenure,
          requires_legal_review: form.requiresLegalReview,
          requires_technical_review: form.requiresTechnicalReview,
          requires_property: form.requiresProperty,
          requires_insurance: form.requiresInsurance,
          updated_by: auth?.user.id ?? null,
        },
      });
      notify.success("Product updated");
      setEditing(false);
    } catch (e) {
      notify.error(e, "Could not update product");
    }
  };

  const requirementBadges = [
    product.requires_legal_review && { icon: ScrollText, label: "Legal review" },
    product.requires_technical_review && { icon: ShieldCheck, label: "Technical review" },
    product.requires_property && { icon: Home, label: "Property" },
    product.requires_insurance && { icon: Umbrella, label: "Insurance" },
  ].filter((x): x is { icon: typeof ScrollText; label: string } => Boolean(x));

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        className="fixed inset-0 z-40 bg-black/25 backdrop-blur-sm"
        onClick={onClose}
      />
      <motion.div
        initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] as const }}
        className="fixed right-0 top-0 bottom-0 z-50 w-full max-w-md bg-white shadow-2xl flex flex-col overflow-hidden"
      >
        <div
          className="flex-shrink-0 px-5 py-4 border-b border-slate-100"
          style={{ background: "linear-gradient(135deg, oklch(0.97 0.02 320), white)" }}
        >
          <div className="flex items-start justify-between">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-800 truncate">{product.name}</h2>
              <p className="text-xs text-slate-500">
                <span className="font-mono">{product.code}</span> · {product.category_name}
              </p>
            </div>
            <div className="flex items-center gap-1 flex-shrink-0">
              {canWrite && !editing && (
                <button type="button" onClick={() => setEditing(true)} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer" aria-label="Edit">
                  <Pencil className="w-4 h-4 text-slate-400" />
                </button>
              )}
              <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer" aria-label="Close">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 mt-3">
            <StatusChip status={product.is_active ? "active" : "inactive"} size="sm" />
            <StatusChip status={product.is_approved ? "approved" : "pending"} size="sm" label={product.is_approved ? "Approved" : "Pending approval"} />
          </div>

          <div className="flex items-center justify-between mt-3 px-3 py-2 rounded-lg bg-slate-50">
            <span className="text-xs font-medium text-slate-600">{product.is_active ? "Active" : "Inactive"}</span>
            <Switch
              checked={product.is_active}
              disabled={!canWrite || setActive.isPending}
              onCheckedChange={(v) =>
                setActive.mutate(
                  { id: product.id, isActive: v },
                  {
                    onSuccess: () => notify.success(v ? "Product activated" : "Product deactivated"),
                    onError: (e) => notify.error(e, "Could not update product"),
                  },
                )
              }
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {editing ? (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label className="text-xs">Name</Label>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="h-9 text-sm" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Description</Label>
                <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="text-sm min-h-16" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Min Amount (₹)</Label>
                  <Input type="number" value={form.minAmount} onChange={(e) => setForm({ ...form, minAmount: e.target.value })} className="h-9 text-sm" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Max Amount (₹)</Label>
                  <Input type="number" value={form.maxAmount} onChange={(e) => setForm({ ...form, maxAmount: e.target.value })} className="h-9 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Min Tenure (months)</Label>
                  <Input type="number" value={form.minTenure} onChange={(e) => setForm({ ...form, minTenure: e.target.value })} className="h-9 text-sm" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Max Tenure (months)</Label>
                  <Input type="number" value={form.maxTenure} onChange={(e) => setForm({ ...form, maxTenure: e.target.value })} className="h-9 text-sm" />
                </div>
              </div>
              <div className="space-y-2 rounded-xl bg-slate-50 p-3">
                <p className="text-xs font-semibold text-slate-600">Requires</p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ["requiresLegalReview", "Legal review"],
                      ["requiresTechnicalReview", "Technical review"],
                      ["requiresProperty", "Property / collateral"],
                      ["requiresInsurance", "Insurance"],
                    ] as const
                  ).map(([field, label]) => (
                    <label key={field} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <Checkbox checked={form[field]} onCheckedChange={(v) => setForm({ ...form, [field]: v === true })} />
                      {label}
                    </label>
                  ))}
                </div>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" className="flex-1 cursor-pointer" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
                <Button
                  type="button" size="sm" className="flex-1 cursor-pointer" disabled={update.isPending}
                  style={{ background: "linear-gradient(135deg, oklch(0.55 0.16 320), oklch(0.45 0.16 330))" }}
                  onClick={() => void saveEdit()}
                >
                  {update.isPending ? "Saving…" : "Save Changes"}
                </Button>
              </div>
            </div>
          ) : (
            <>
              {product.description && (
                <p className="text-sm text-slate-600 leading-relaxed">{product.description}</p>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-[11px] text-muted-foreground">Amount Range</p>
                  <p className="text-sm font-semibold text-slate-800 mt-0.5">
                    {product.min_amount != null || product.max_amount != null
                      ? `₹${((product.min_amount ?? 0) / 100000).toFixed(1)}L – ₹${((product.max_amount ?? 0) / 100000).toFixed(1)}L`
                      : "Not set"}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-[11px] text-muted-foreground">Tenure Range</p>
                  <p className="text-sm font-semibold text-slate-800 mt-0.5">
                    {product.min_tenure_months != null || product.max_tenure_months != null
                      ? `${product.min_tenure_months ?? "—"} – ${product.max_tenure_months ?? "—"} months`
                      : "Not set"}
                  </p>
                </div>
              </div>

              {requirementBadges.length > 0 && (
                <div>
                  <p className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">Requires</p>
                  <div className="flex flex-wrap gap-2">
                    {requirementBadges.map(({ icon: Icon, label }) => (
                      <span key={label} className="inline-flex items-center gap-1.5 text-xs text-slate-700 bg-slate-50 px-2.5 py-1.5 rounded-lg">
                        <Icon className="size-3.5" /> {label}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {!product.is_approved && canWrite && (
                <Button
                  type="button"
                  size="sm"
                  className="w-full gap-1.5 cursor-pointer"
                  disabled={approve.isPending || !auth?.user.id}
                  style={{ background: "linear-gradient(135deg, oklch(0.54 0.15 155), oklch(0.44 0.15 155))" }}
                  onClick={() =>
                    approve.mutate(
                      { id: product.id, approvedBy: auth!.user.id },
                      {
                        onSuccess: () => notify.success("Product approved — now sellable"),
                        onError: (e) => notify.error(e, "Could not approve product"),
                      },
                    )
                  }
                >
                  <CheckCircle2 className="w-4 h-4" /> {approve.isPending ? "Approving…" : "Approve Product"}
                </Button>
              )}

              {canWrite && (
                <div className="pt-2 border-t border-slate-100">
                  <Button
                    type="button" variant="ghost" size="sm"
                    className="w-full gap-1.5 text-danger hover:text-danger cursor-pointer"
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete Product
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </motion.div>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete "{product.name}"?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes it from the active catalogue. It stays in the database for existing
              applications that already reference it, but will no longer be selectable for new ones.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="cursor-pointer bg-danger text-white hover:bg-danger/90"
              onClick={() =>
                del.mutate(product.id, {
                  onSuccess: () => {
                    notify.success("Product deleted");
                    setConfirmDelete(false);
                    onClose();
                  },
                  onError: (e) => notify.error(e, "Could not delete product"),
                })
              }
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AnimatePresence>
  );
}
