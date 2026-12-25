/**
 * Product policies — one row per lender × product × validity period. Shared by a
 * lender's profile (its own policies) and the cross-lender Policy Matrix, where
 * the same table lets Credit compare lenders for a product side by side.
 */
import { useMemo, useState } from "react";
import { Plus, Pencil, Power } from "lucide-react";
import { DataTable, type Column } from "@/components/ui/data-table.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { Button } from "@/components/ui/button.tsx";
import { notify } from "@/lib/toast.ts";
import { lenderTypeLabel, useLenderPayoutSlabs, useLenderProducts, useSetLenderProductActive, type LenderProduct, type Slab } from "@/data/lenders.ts";
import { slabPercentRange } from "@/lib/lender-validation.ts";
import PolicyFormDialog from "./PolicyFormDialog.tsx";
import ProductCascade from "./ProductCascade.tsx";
import { StatChip, inrShort, pct, range } from "./shared.tsx";

type Props = {
  lenderId?: string;
  canWrite: boolean;
  showLender?: boolean;
  filter?: (p: LenderProduct) => boolean;
  onOpenLender?: (id: string) => void;
};

/** "60%" for a single limit, "50% – 70% · 3 slabs" when the limit comes in slabs. */
const limit = (flat: number | null, slabs: Slab[] | undefined) =>
  slabs?.length ? `${slabPercentRange(slabs)} · ${slabs.length} slab${slabs.length === 1 ? "" : "s"}` : pct(flat);

const date = (iso: string | null) => (iso ? new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "open");

export default function PoliciesTab({ lenderId, canWrite, showLender = !lenderId, filter, onOpenLender }: Props) {
  const q = useLenderProducts(lenderId);
  const payouts = useLenderPayoutSlabs();
  const setActive = useSetLenderProductActive();
  const [editing, setEditing] = useState<LenderProduct | null>(null);
  const [adding, setAdding] = useState(false);
  const [categoryId, setCategoryId] = useState("");
  const [subProductId, setSubProductId] = useState("");
  const scoped = q.data && filter ? q.data.filter(filter) : q.data;
  // Product → sub product filter, limited to what this list actually has.
  const present = useMemo(() => new Set((scoped ?? []).map((p) => p.product_id)), [scoped]);
  const data = scoped?.filter((p) => (!categoryId || p.category_id === categoryId) && (!subProductId || p.product_id === subProductId));

  const columns: Column<LenderProduct>[] = [
    {
      id: "product", header: "Product › sub product", sortable: true, width: "14rem", value: (r) => `${r.category_name ?? ""} ${r.product_name ?? ""}`,
      cell: (r) => (
        <div>
          <p className="font-medium">{r.product_name ?? "—"}</p>
          <p className="text-xs text-muted-foreground">{r.category_name ? `${r.category_name} · ` : ""}<span className="font-mono">{r.product_code}</span></p>
        </div>
      ),
    },
    ...(showLender ? [{
      id: "lender", header: "Bank / lender", sortable: true, width: "10rem", value: (r: LenderProduct) => r.lender_name,
      cell: (r: LenderProduct) => (
        <button type="button" className="text-left cursor-pointer" onClick={(e) => { e.stopPropagation(); onOpenLender?.(r.lender_id); }}>
          <span className="text-sm font-medium text-primary hover:underline">{r.lender_name}</span>
          <span className="block text-xs text-muted-foreground">{lenderTypeLabel(r.lender_type ?? "")}</span>
        </button>
      ),
    } as Column<LenderProduct>] : []),
    { id: "size", header: "Loan size", sortable: true, value: (r) => r.max_amount, cell: (r) => <span className="text-xs">{inrShort(r.min_amount)} – {inrShort(r.max_amount)}</span> },
    { id: "tenure", header: "Tenure", hideOnMobile: true, value: (r) => r.max_tenure_months, cell: (r) => <span className="text-xs">{range(r.min_tenure_months, r.max_tenure_months, " mo")}</span> },
    { id: "roi", header: "Interest", sortable: true, value: (r) => r.interest_rate_min, cell: (r) => <span className="text-xs">{range(r.interest_rate_min, r.interest_rate_max, "%")}</span> },
    {
      id: "fee", header: "Fees", hideOnMobile: true, value: (r) => r.processing_fee_percent,
      cell: (r) => (
        <div className="text-xs leading-tight">
          <p>{r.processing_fee_percent != null ? `${r.processing_fee_percent}% processing` : "—"}</p>
          {(r.legal_charges != null || r.technical_charges != null) && (
            <p className="text-muted-foreground">Legal {inrShort(r.legal_charges)} · Tech {inrShort(r.technical_charges)}</p>
          )}
        </div>
      ),
    },
    {
      id: "ltv", header: "LTV / FOIR", hideOnMobile: true, value: (r) => r.max_ltv_percent,
      cell: (r) => (
        <div className="text-xs leading-tight">
          <p>LTV {limit(r.max_ltv_percent, r.ltv_slabs)}</p>
          <p className="text-muted-foreground">FOIR {limit(r.max_foir_percent, r.foir_slabs)}</p>
        </div>
      ),
    },
    {
      id: "payout", header: "Payout slabs", hideOnMobile: true, value: (r) => payouts.data?.get(r.id)?.length ?? 0,
      cell: (r) => {
        const s = payouts.data?.get(r.id);
        if (!s?.length) return <span className="text-xs text-muted-foreground">—</span>;
        const flat = s.filter((x) => x.percent == null && x.fixed != null);
        return <span className="text-xs">{slabPercentRange(s) || (flat.length ? "Flat amounts" : "—")} · {s.length} slab{s.length === 1 ? "" : "s"}</span>;
      },
    },
    {
      id: "extra", header: "Extra income counted", hideOnMobile: true, hidden: true, value: (r) => r.additional_income?.length ?? 0,
      cell: (r) => <span className="text-xs">{r.additional_income?.length ? r.additional_income.map((x) => `${x.type} ${x.percent}%`).join(", ") : "—"}</span>,
    },
    { id: "cibil", header: "CIBIL", sortable: true, hideOnMobile: true, value: (r) => r.min_cibil_score, cell: (r) => <span className="text-xs tabular-nums">{r.min_cibil_score ?? "—"}</span> },
    { id: "age", header: "Age", hideOnMobile: true, hidden: true, value: (r) => r.min_age_years, cell: (r) => <span className="text-xs">{range(r.min_age_years, r.max_age_years, " y")}</span> },
    { id: "income", header: "Min income", hideOnMobile: true, hidden: true, value: (r) => r.min_monthly_income ?? null, cell: (r) => <span className="text-xs">{r.min_monthly_income != null ? `${inrShort(r.min_monthly_income)}/mo` : "—"}</span> },
    { id: "vintage", header: "Vintage", hideOnMobile: true, hidden: true, value: (r) => r.min_business_vintage_months, cell: (r) => <span className="text-xs">{r.min_business_vintage_months != null ? `${r.min_business_vintage_months} mo` : "—"}</span> },
    {
      id: "tat", header: "TAT (days)", hideOnMobile: true, value: (r) => r.login_to_sanction_tat_days,
      cell: (r) => <span className="text-xs">{r.login_to_sanction_tat_days ?? "—"} → {r.sanction_to_disbursement_tat_days ?? "—"}</span>,
    },
    { id: "valid", header: "Valid", hideOnMobile: true, hidden: true, value: (r) => r.effective_from, cell: (r) => <span className="text-xs">{date(r.effective_from)} → {date(r.effective_to)}</span> },
    { id: "status", header: "Status", value: (r) => (r.is_active ? "Active" : "Inactive"), cell: (r) => <StatChip tone={r.is_active ? "success" : "neutral"}>{r.is_active ? "Active" : "Inactive"}</StatChip> },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {(scoped?.length ?? 0) > 0 ? (
          <ProductCascade mode="filter" className="grid min-w-0 flex-1 gap-3 sm:max-w-xl sm:grid-cols-2" categoryId={categoryId} productId={subProductId} onlyProductIds={present}
            onCategory={(id) => { setCategoryId(id); setSubProductId(""); }} onProduct={(id, cat) => { setSubProductId(id); if (id && cat) setCategoryId(cat); }} />
        ) : <span />}
        {lenderId && canWrite && (
          <Button size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => setAdding(true)}><Plus className="size-3.5" /> Add product policy</Button>
        )}
      </div>
      <DataTable
        data={data}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={q.isLoading}
        error={q.error as Error | null}
        onRetry={() => void q.refetch()}
        caption="Lender product policies"
        searchPlaceholder="Search product, lender or category…"
        exportFileName="lender-policies"
        onRowClick={lenderId && canWrite ? (r) => setEditing(r) : undefined}
        rowActions={lenderId && canWrite ? (r) => (
          <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
            <Button size="icon" variant="ghost" aria-label="Edit policy" className="cursor-pointer" onClick={() => setEditing(r)}><Pencil className="size-4" /></Button>
            <Button size="icon" variant="ghost" aria-label={r.is_active ? "Deactivate policy" : "Activate policy"} className="cursor-pointer"
              onClick={() => setActive.mutate({ id: r.id, isActive: !r.is_active }, { onSuccess: () => notify.success(r.is_active ? "Policy deactivated" : "Policy activated"), onError: (e) => notify.error(e, "Could not update policy") })}>
              <Power className="size-4" />
            </Button>
          </div>
        ) : undefined}
        emptyState={
          <EmptyState variant="first-run" size="sm" title="No product policies yet"
            description="A lender is only matched to applications for products it has a policy for. Add the amount, tenure, CIBIL, FOIR, LTV, rate and fee limits for each product it offers."
            action={lenderId && canWrite ? { label: "Add the first policy", onClick: () => setAdding(true), icon: Plus } : undefined} />
        }
      />
      {lenderId && <PolicyFormDialog open={adding || !!editing} onClose={() => { setAdding(false); setEditing(null); }} lenderId={lenderId} policy={editing} />}
    </div>
  );
}
