/** Payout terms (what Borofirst earns from this lender) and the lender's recent performance. */
import { Link } from "react-router-dom";
import { Percent, CalendarClock, ArrowRight } from "lucide-react";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { formatCurrency } from "@/data/client.ts";
import { useLenderCommissionRules, useLenderPerformance, type LenderCommissionRule } from "@/data/lenders.ts";
import { StatChip } from "./shared.tsx";

const dash = (n: number | null | undefined, suffix = "") => (n == null ? "—" : `${Number(n.toFixed(1))}${suffix}`);

export default function PayoutTab({ lenderId, payoutDays }: { lenderId: string; payoutDays: number | null }) {
  const rules = useLenderCommissionRules(lenderId);
  const perf = useLenderPerformance(90);
  const mine = perf.data?.find((r) => r.lender_id === lenderId);

  const columns: Column<LenderCommissionRule>[] = [
    { id: "name", header: "Rule", sortable: true, value: (r) => r.name, cell: (r) => <div><p className="font-medium">{r.name}</p><p className="font-mono text-xs text-muted-foreground">{r.code}</p></div> },
    { id: "product", header: "Product", value: (r) => r.product_name, cell: (r) => <Cell value={r.product_name ?? "All products"} /> },
    {
      id: "rate", header: "Rate", value: (r) => r.rate_percent ?? r.fixed_amount,
      cell: (r) => <span className="text-sm font-medium">{r.rate_percent != null ? `${r.rate_percent}%${r.base ? ` of ${String(r.base).replace(/_/g, " ")}` : ""}` : r.fixed_amount != null ? formatCurrency(r.fixed_amount) : "—"}</span>,
    },
    { id: "trigger", header: "Paid on", hideOnMobile: true, value: (r) => r.trigger_event, cell: (r) => <Cell value={r.trigger_event?.replace(/_/g, " ") ?? null} /> },
    { id: "approval", header: "Approval", hideOnMobile: true, value: (r) => r.approval_status, cell: (r) => <Cell value={r.approval_status?.replace(/_/g, " ") ?? null} /> },
    { id: "status", header: "Status", value: (r) => (r.is_active ? "Active" : "Inactive"), cell: (r) => <StatChip tone={r.is_active ? "success" : "neutral"}>{r.is_active ? "Active" : "Inactive"}</StatChip> },
  ];

  return (
    <div className="space-y-5">
      <section aria-label="Last 90 days" className="space-y-2">
        <h3 className="text-sm font-semibold">Last 90 days</h3>
        {perf.isLoading ? <Skeleton className="h-24 w-full" /> : !mine ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
            No applications have been submitted to this lender in the last 90 days, so there are no ratios to show yet.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Files logged in" value={mine.logins} tone="info" />
            <StatCard label="Sanction ratio" value={mine.sanction_ratio == null ? "—" : `${mine.sanction_ratio}%`} tone="success" />
            <StatCard label="Disbursement ratio" value={mine.disbursement_ratio == null ? "—" : `${mine.disbursement_ratio}%`} tone="success" />
            <StatCard label="Avg days to sanction" value={dash(mine.avg_sanction_days)} tone="neutral" icon={CalendarClock} />
            <StatCard label="Sanctioned" value={mine.sanctioned} tone="success" />
            <StatCard label="Rejected" value={mine.rejected} tone={mine.rejected ? "danger" : "neutral"} />
            <StatCard label="Disbursed" value={mine.disbursed} tone="success" />
            <StatCard label="Queries per file" value={dash(mine.avg_queries_per_file)} tone="neutral" />
          </div>
        )}
      </section>

      <section aria-label="Payout terms" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold"><Percent className="size-4 text-primary" /> Commission rules naming this lender</h3>
          <Link to="/commissions" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">Open Commission Management <ArrowRight className="size-3" /></Link>
        </div>
        <p className="text-xs text-muted-foreground">
          Lender pays Borofirst about <strong className="text-foreground">{payoutDays ? `${payoutDays} days` : "an unrecorded number of days"}</strong> after disbursement
          {payoutDays ? "" : " — set the payout cycle on the Overview tab so the Finance team can plan receivables"}.
        </p>
        <DataTable
          data={rules.data}
          columns={columns}
          getRowId={(r) => r.id}
          isLoading={rules.isLoading}
          error={rules.error as Error | null}
          onRetry={() => void rules.refetch()}
          caption="Commission rules for this lender"
          searchable={false}
          exportFileName="lender-commission-rules"
          emptyState={<EmptyState variant="first-run" size="sm" title="No commission rules for this lender"
            description="Rules that name this lender (lender-wise, product-wise or slab-wise) will appear here. They are created in Commission Management." />}
        />
      </section>
    </div>
  );
}
