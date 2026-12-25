/**
 * Product Master — browse the catalogue by category, open a product for its full
 * detail, add one step by step, or import the client's catalogue in one click.
 */
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ShoppingBag, Plus, Tags, Download, Home, ShieldCheck } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { notify } from "@/lib/toast.ts";
import { usePermissions, useAuthContext } from "@/hooks/use-iam.ts";
import { useProductCategories, useProducts, type Product } from "@/data/products.ts";
import { useLenderProducts } from "@/data/lenders.ts";
import { CATALOGUE_PRODUCTS, importCatalogue } from "@/data/catalogue.ts";
import { useRealtime } from "@/realtime/hooks.ts";
import CategoriesManagerDialog from "./_components/CategoriesManagerDialog.tsx";
import { money, range } from "./_components/parts.tsx";

export default function ProductsPage() {
  useRealtime("products");
  const navigate = useNavigate();
  const qc = useQueryClient();
  const perms = usePermissions();
  const auth = useAuthContext();
  const canWrite = perms.isSuperAdmin || perms.can("settings", "configure") || perms.can("masters", "configure");

  const categories = useProductCategories();
  const products = useProducts();
  const banks = useLenderProducts();

  const [params, setParams] = useSearchParams();
  const categoryId = params.get("category") ?? "";
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importing, setImporting] = useState(false);

  const all = useMemo(() => [...(products.data ?? [])].sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true })), [products.data]);
  const shown = categoryId ? all.filter((p) => p.category_id === categoryId) : all;
  const category = categories.data?.find((c) => c.id === categoryId);
  const bankCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of banks.data ?? []) if (b.is_active) m.set(b.product_id, (m.get(b.product_id) ?? 0) + 1);
    return m;
  }, [banks.data]);
  const missing = products.data ? CATALOGUE_PRODUCTS.filter((p) => !all.some((x) => x.code === p.code)).length : 0;
  const cards = [...(categories.data ?? [])].filter((c) => c.is_active || c.product_count > 0).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));

  const runImport = async () => {
    setImporting(true);
    try {
      const r = await importCatalogue(auth!.user.id);
      await qc.invalidateQueries({ queryKey: ["products"] });
      notify.success(`Imported ${r.products} products and ${r.categories} categories as drafts`);
    } catch (e) {
      notify.error(e, "Import failed");
    } finally {
      setImporting(false);
    }
  };

  const columns: Column<Product>[] = [
    {
      id: "name", header: "Product", sortable: true, value: (r) => `${r.code} ${r.name}`,
      cell: (r) => (
        <div>
          <Link to={`/products/${r.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{r.name}</Link>
          <p className="font-mono text-xs text-muted-foreground">{r.code}</p>
        </div>
      ),
    },
    { id: "category_name", header: "Category", sortable: true, value: (r) => r.category_name, cell: (r) => <Cell value={r.category_name} /> },
    { id: "amount", header: "Loan amount", value: (r) => r.min_amount, cell: (r) => <span className="text-xs">{range(money(r.min_amount), money(r.max_amount))}</span> },
    { id: "banks", header: "Banks", sortable: true, align: "right", value: (r) => bankCount.get(r.id) ?? 0, cell: (r) => <span className="tabular-nums">{bankCount.get(r.id) ?? 0}</span> },
    { id: "approval", header: "Approval", sortable: true, value: (r) => (r.is_approved ? "approved" : "draft"), cell: (r) => <StatusChip status={r.is_approved ? "approved" : "pending"} label={r.is_approved ? "Approved" : "Draft"} size="sm" /> },
    { id: "is_active", header: "Status", value: (r) => (r.is_active ? "active" : "inactive"), cell: (r) => <StatusChip status={r.is_active ? "active" : "inactive"} size="sm" /> },
  ];

  const pick = (id: string) => setParams(id ? { category: id } : {}, { replace: true });

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Products"
        subtitle="Every loan, card, insurance and scheme Borofirst offers, by category."
        icon={ShoppingBag}
        iconColor="oklch(0.38 0.12 245)"
        actions={
          <>
            <Button variant="outline" size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => setCategoriesOpen(true)}>
              <Tags className="w-3.5 h-3.5" /> Categories ({categories.data?.length ?? 0})
            </Button>
            {canWrite && missing > 0 && (
              <Button variant="outline" size="sm" className="gap-1.5 text-xs cursor-pointer" disabled={importing || !auth} onClick={() => setImportOpen(true)}>
                <Download className="w-3.5 h-3.5" /> {importing ? "Importing…" : `Import client catalogue (${missing})`}
              </Button>
            )}
            {canWrite && (
              <Button size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => void navigate(`/products/new${categoryId ? `?category=${categoryId}` : ""}`)}>
                <Plus className="w-3.5 h-3.5" /> Add product
              </Button>
            )}
          </>
        }
      />

      {products.isLoading ? <StatGridSkeleton /> : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Products" value={all.length} tone="info" />
          <StatCard label="Approved" value={all.filter((p) => p.is_approved).length} tone="success" />
          <StatCard label="Drafts awaiting approval" value={all.filter((p) => !p.is_approved).length} tone="warning" />
          <StatCard label="With a bank set up" value={all.filter((p) => bankCount.has(p.id)).length} tone="info" />
        </div>
      )}

      {cards.length > 0 && (
        <nav aria-label="Categories" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {[{ id: "", name: "All products", product_count: all.length, is_secured: false, requires_property: false }, ...cards].map((c) => {
            const approved = all.filter((p) => (!c.id || p.category_id === c.id) && p.is_approved).length;
            const on = categoryId === c.id;
            return (
              <button key={c.id || "all"} type="button" aria-pressed={on} onClick={() => pick(c.id)}
                className={`cursor-pointer rounded-xl border p-3 text-left transition-colors ${on ? "border-primary bg-primary/10" : "border-border bg-card hover:bg-muted/60"}`}>
                <span className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold leading-tight">{c.name}</span>
                  {c.requires_property ? <Home className="size-3.5 shrink-0 text-muted-foreground" aria-label="Property backed" /> : c.is_secured ? <ShieldCheck className="size-3.5 shrink-0 text-muted-foreground" aria-label="Secured" /> : null}
                </span>
                <span className="mt-1 block text-xs text-muted-foreground">{c.product_count} product{c.product_count === 1 ? "" : "s"} · {approved} approved</span>
              </button>
            );
          })}
        </nav>
      )}

      <DataTable
        data={products.data ? shown : undefined}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={products.isLoading}
        error={products.error as Error | null}
        onRetry={() => void products.refetch()}
        caption={category ? category.name : "All products"}
        searchPlaceholder={category ? `Search ${category.name}…` : "Search products…"}
        exportFileName="products"
        onRowClick={(row) => void navigate(`/products/${row.id}`)}
        emptyState={<PresetEmptyState preset="products" onAction={canWrite ? () => void navigate("/products/new") : undefined} />}
      />

      <CategoriesManagerDialog open={categoriesOpen} onClose={() => setCategoriesOpen(false)} canWrite={canWrite} />
      <AlertDialog open={importOpen} onOpenChange={setImportOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Import the client's catalogue?</AlertDialogTitle>
            <AlertDialogDescription>
              Adds the {missing} products from the Phase 2 document that are not here yet, in their categories. They arrive as
              drafts: nothing can be sold until it is approved. Products you already have are not changed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer">Cancel</AlertDialogCancel>
            <AlertDialogAction className="cursor-pointer" onClick={() => void runImport()}>Import</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
