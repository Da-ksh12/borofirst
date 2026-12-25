/**
 * Product catalogue — categories and products.
 *
 * `/products` used to redirect to `/financials` (RC-2) — no real page ever
 * existed. `products_read`/`product_categories_read` RLS is already `using
 * (true)` in production (Tier 1 reference data); write is gated on
 * `is_super_admin()` or `settings.configure`, matching who can currently see
 * the nav entry (`masters.view` is held only by super_admin/system_admin).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { assertUpdated } from "@/data/client.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";

// ── Categories ───────────────────────────────────────────────────────────────

export type ProductCategory = {
  id: string;
  code: string;
  name: string;
  is_secured: boolean;
  requires_property: boolean;
  sort_order: number;
  is_active: boolean;
  product_count: number;
};

export function useProductCategories() {
  return useQuery({
    queryKey: ["products", "categories"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<ProductCategory[]> => {
      const supabase = requireSupabase();
      const [categoriesRes, productsRes] = await Promise.all([
        supabase
          .from("product_categories")
          .select("id,code,name,is_secured,requires_property,sort_order,is_active")
          .order("sort_order"),
        supabase.from("products").select("category_id").is("deleted_at", null),
      ]);
      if (categoriesRes.error) throw toAppError(categoriesRes.error);
      if (productsRes.error) throw toAppError(productsRes.error);

      const counts = new Map<string, number>();
      for (const row of (productsRes.data ?? []) as Array<{ category_id: string }>) {
        counts.set(row.category_id, (counts.get(row.category_id) ?? 0) + 1);
      }
      return ((categoriesRes.data ?? []) as Omit<ProductCategory, "product_count">[]).map((c) => ({
        ...c,
        product_count: counts.get(c.id) ?? 0,
      }));
    },
  });
}

export type NewProductCategory = {
  code: string;
  name: string;
  is_secured: boolean;
  requires_property: boolean;
};

export function useCreateProductCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: NewProductCategory) => {
      const supabase = requireSupabase();
      const { error } = await supabase.from("product_categories").insert(input);
      if (error) throw toAppError(error);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["products"] }),
  });
}

/** No delete: `product_categories` has no `deleted_at`, and
 *  `products.category_id` is `on delete restrict` (0004) — a category with
 *  products under it must not silently vanish from history. */
export function useSetCategoryActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("product_categories").update({ is_active: isActive }).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["products"] }),
  });
}

// ── Products ─────────────────────────────────────────────────────────────────

export type Product = {
  id: string;
  category_id: string;
  category_name: string | null;
  code: string;
  name: string;
  description: string | null;
  min_amount: number | null;
  max_amount: number | null;
  min_tenure_months: number | null;
  max_tenure_months: number | null;
  requires_legal_review: boolean;
  requires_technical_review: boolean;
  requires_property: boolean;
  requires_insurance: boolean;
  is_approved: boolean;
  is_active: boolean;
  applicable_categories: string[] | null;
  workflow_definition_id: string | null;
};

type ProductQueryRow = Omit<Product, "category_name"> & { product_categories: { name: string } | null };

export function useProducts() {
  return useQuery({
    queryKey: ["products", "list"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<Product[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("products")
        .select(
          "id,category_id,code,name,description,min_amount,max_amount,min_tenure_months,max_tenure_months," +
            "requires_legal_review,requires_technical_review,requires_property,requires_insurance,is_approved,is_active," +
            "applicable_categories,workflow_definition_id," +
            "product_categories(name)",
        )
        .is("deleted_at", null)
        .order("name");
      if (error) throw toAppError(error);
      return ((data ?? []) as unknown as ProductQueryRow[]).map((r) => ({
        ...r,
        applicable_categories: Array.isArray(r.applicable_categories) ? r.applicable_categories : [],
        category_name: r.product_categories?.name ?? null,
      }));
    },
  });
}

export type NewProduct = {
  category_id: string;
  code: string;
  name: string;
  description?: string | null;
  min_amount?: number | null;
  max_amount?: number | null;
  min_tenure_months?: number | null;
  max_tenure_months?: number | null;
  requires_legal_review?: boolean;
  requires_technical_review?: boolean;
  requires_property?: boolean;
  requires_insurance?: boolean;
  applicable_categories?: string[];
  workflow_definition_id?: string | null;
  created_by?: string | null;
};

export function useCreateProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: NewProduct) => {
      const supabase = requireSupabase();
      const { error } = await supabase.from("products").insert(input as never);
      if (error) throw toAppError(error);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["products"] }),
  });
}

export type ProductEdit = Partial<Omit<NewProduct, "category_id" | "code">> & { updated_by?: string | null };

export function useUpdateProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, fields }: { id: string; fields: ProductEdit }) => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("products").update(fields as never).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["products"] }),
  });
}

export function useSetProductActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("products").update({ is_active: isActive }).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["products"] }),
  });
}

/** A product is only sellable once approved (`products_approval_consistency`
 *  CHECK) — `approved_by`/`approved_at` must be set together with the flag. */
export function useApproveProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, approvedBy }: { id: string; approvedBy: string }) => {
      const supabase = requireSupabase();
      const { error } = await supabase
        .from("products")
        .update({ is_approved: true, approved_by: approvedBy, approved_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw toAppError(error);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["products"] }),
  });
}

/** Soft delete — removes it from the active catalogue while existing
 *  applications that already reference it keep their row (no FK cascade). */
export function useDeleteProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const supabase = requireSupabase();
      const { data, error } = await supabase.from("products").update({ deleted_at: new Date().toISOString(), is_active: false }).eq("id", id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["products"] }),
  });
}
