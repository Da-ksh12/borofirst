/**
 * Products — the product catalogue.
 *
 * `/products` used to redirect to `/financials` (RC-2) — no real page ever
 * existed. Built for real against `product_categories`/`products`
 * (migration 0004), which were already fully policy-protected in production
 * (Tier 1 reference data, `settings.configure` to write) with no client ever
 * reading or writing them.
 */
import { useState } from "react";
import { ShoppingBag, Plus, Tags } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { Button } from "@/components/ui/button.tsx";
import { usePermissions } from "@/hooks/use-iam.ts";
import { useProductCategories, useProducts, type Product } from "@/data/products.ts";
import { formatCurrency } from "@/data/client.ts";
import CategoriesManagerDialog from "./_components/CategoriesManagerDialog.tsx";
import CreateProductDialog from "./_components/CreateProductDialog.tsx";
import ProductDetailDrawer from "./_components/ProductDetailDrawer.tsx";

export default function ProductsPage() {
  const perms = usePermissions();
  const canWrite = perms.isSuperAdmin || perms.can("settings", "configure");

  const categories = useProductCategories();
  const products = useProducts();

  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  // An id, not the row object — so the drawer always reflects the latest
  // fetch (e.g. right after Approve) instead of the stale snapshot taken at
  // the moment the row was clicked.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = (products.data ?? []).find((p) => p.id === selectedId) ?? null;

  const columns: Column<Product>[] = [
    {
      id: "name",
      header: "Product",
      sortable: true,
      value: (r) => r.name,
      cell: (r) => (
        <div>
          <p className="font-medium">{r.name}</p>
          <p className="text-xs text-muted-foreground font-mono">{r.code}</p>
        </div>
      ),
    },
    {
      id: "category_name",
      header: "Category",
      value: (r) => r.category_name,
      cell: (r) => <Cell value={r.category_name} />,
    },
    {
      id: "min_amount",
      header: "Amount Range",
      value: (r) => r.min_amount,
      cell: (r) => (
        <span className="text-xs">
          {r.min_amount ? formatCurrency(r.min_amount) : "—"} – {r.max_amount ? formatCurrency(r.max_amount) : "—"}
        </span>
      ),
    },
    {
      id: "tenure",
      header: "Tenure",
      hideOnMobile: true,
      value: (r) => r.min_tenure_months,
      cell: (r) => (
        <span className="text-xs">
          {r.min_tenure_months ?? "—"}–{r.max_tenure_months ?? "—"} mo
        </span>
      ),
    },
    {
      id: "is_approved",
      header: "Approval",
      value: (r) => (r.is_approved ? "approved" : "pending"),
      cell: (r) => <StatusChip status={r.is_approved ? "approved" : "pending"} size="sm" />,
    },
    {
      id: "is_active",
      header: "Status",
      sortable: true,
      value: (r) => (r.is_active ? "active" : "inactive"),
      cell: (r) => <StatusChip status={r.is_active ? "active" : "inactive"} size="sm" />,
    },
  ];

  const activeProducts = (products.data ?? []).filter((p) => p.is_active).length;
  const approvedProducts = (products.data ?? []).filter((p) => p.is_approved).length;
  const pendingApproval = (products.data ?? []).filter((p) => !p.is_approved).length;

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Products"
        subtitle="Manage the loan product catalogue and categories."
        icon={ShoppingBag}
        iconColor="oklch(0.38 0.12 245)"
        actions={
          <>
            <Button variant="outline" size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => setCategoriesOpen(true)}>
              <Tags className="w-3.5 h-3.5" /> Categories ({categories.data?.length ?? 0})
            </Button>
            {canWrite && (
              <Button size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => setCreateOpen(true)}>
                <Plus className="w-3.5 h-3.5" /> New Product
              </Button>
            )}
          </>
        }
      />

      {products.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Total Products" value={products.data?.length ?? 0} tone="info" />
          <StatCard label="Active" value={activeProducts} tone="success" />
          <StatCard label="Approved" value={approvedProducts} tone="success" />
          <StatCard label="Pending Approval" value={pendingApproval} tone="warning" />
        </div>
      )}

      <DataTable
        data={products.data}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={products.isLoading}
        error={products.error as Error | null}
        onRetry={() => void products.refetch()}
        caption="Products"
        searchPlaceholder="Search products…"
        exportFileName="products"
        onRowClick={(row) => setSelectedId(row.id)}
        emptyState={
          <PresetEmptyState preset="products" onAction={canWrite ? () => setCreateOpen(true) : undefined} />
        }
      />

      <CategoriesManagerDialog open={categoriesOpen} onClose={() => setCategoriesOpen(false)} canWrite={canWrite} />
      <CreateProductDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        categories={categories.data ?? []}
        categoriesLoading={categories.isLoading}
      />
      <ProductDetailDrawer product={selected} onClose={() => setSelectedId(null)} />
    </div>
  );
}
