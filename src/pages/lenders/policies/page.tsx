/**
 * Lender Policy Matrix — every lender's policy for every product on one table.
 * This is the view Credit uses to answer "which lenders will take this file?" and
 * Banking uses to compare rate, fees and turnaround before choosing one.
 */
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Scale, Landmark, Boxes, Percent, Gauge } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { useLenderProducts, type LenderProduct } from "@/data/lenders.ts";
import PoliciesTab from "../_components/PoliciesTab.tsx";

export default function PolicyMatrixPage() {
  const nav = useNavigate();
  const all = useLenderProducts();
  const [activeOnly, setActiveOnly] = useState(true);

  const stats = useMemo(() => {
    const a = (all.data ?? []).filter((p) => p.is_active);
    const rates = a.map((p) => p.interest_rate_min).filter((x): x is number => x != null);
    const tat = a.map((p) => p.login_to_sanction_tat_days).filter((x): x is number => x != null);
    return {
      policies: a.length,
      lenders: new Set(a.map((p) => p.lender_id)).size,
      products: new Set(a.map((p) => p.product_id)).size,
      lowest: rates.length ? Math.min(...rates) : null,
      fastest: tat.length ? Math.min(...tat) : null,
    };
  }, [all.data]);

  const filter = useMemo(
    () => (p: LenderProduct) => !activeOnly || p.is_active,
    [activeOnly],
  );

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Lender Policy Matrix"
        subtitle="Compare every lender's limits, rates, fees and turnaround for each product — the numbers Credit matches an application against."
        icon={Scale}
        iconColor="oklch(0.52 0.13 155)"
      />

      {all.isLoading ? <StatGridSkeleton /> : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Active policies" value={stats.policies} tone="info" icon={Boxes} />
          <StatCard label="Lenders with a policy" value={stats.lenders} tone="success" icon={Landmark} />
          <StatCard label="Lowest starting rate" value={stats.lowest == null ? "—" : `${stats.lowest}%`} tone="success" icon={Percent} />
          <StatCard label="Fastest login → sanction" value={stats.fastest == null ? "—" : `${stats.fastest} days`} tone="neutral" icon={Gauge} />
        </div>
      )}

      <div className="flex flex-wrap items-end gap-4 rounded-xl border border-border bg-card p-4">
        <label className="flex cursor-pointer items-center gap-2 pb-1.5 text-sm"><Switch checked={activeOnly} onCheckedChange={setActiveOnly} /> Active policies only</label>
        <p className="ml-auto max-w-sm pb-1.5 text-xs text-muted-foreground">Filter by product and sub product above the table. To change a policy, open the lender from its name — policies are edited on the lender's profile.</p>
      </div>

      <PoliciesTab canWrite={false} filter={filter} onOpenLender={(id) => nav(`/lenders/${id}?tab=policies`)} />
    </div>
  );
}
