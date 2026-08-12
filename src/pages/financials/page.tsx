import { TrendingUp, Download } from "lucide-react";
import { PageHeader, QueueStat, InfoCard, ActionButton } from "@/components/OperationalPage.tsx";
import { ChartPlaceholder, TablePlaceholder } from "@/components/dashboard/DashboardPrimitives.tsx";

export default function FinancialsPage() {
  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <PageHeader
        title="Financials"
        subtitle="Financial overview — revenue, expenses, disbursements, and projections."
        icon={TrendingUp}
        iconColor="oklch(0.54 0.15 155)"
        actions={<ActionButton label="Export" icon={Download} />}
      />
      <div className="flex gap-3 flex-wrap">
        <QueueStat label="Total Revenue (MTD)" count={0} color="oklch(0.54 0.15 155)"  delay={0.05} />
        <QueueStat label="Disbursed"           count={0} color="oklch(0.38 0.12 245)"  delay={0.10} />
        <QueueStat label="Commissions"         count={0} color="oklch(0.65 0.14 65)"   delay={0.15} />
        <QueueStat label="Pending Payouts"     count={0} color="oklch(0.65 0.18 30)"   delay={0.20} />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <ChartPlaceholder title="Revenue Trend" subtitle="Monthly financial performance" type="area" height="h-52" delay={0.25} />
        </div>
        <InfoCard title="Financial Summary" items={[
          { label: "YTD Revenue",   value: "—", color: "oklch(0.54 0.15 155)" },
          { label: "YTD Expenses",  value: "—" },
          { label: "Net Profit",    value: "—" },
          { label: "Growth Rate",   value: "—" },
        ]} delay={0.30} />
      </div>
      <TablePlaceholder title="Financial Records" subtitle="Detailed financial transactions" columns={["Date", "Type", "Description", "Amount", "Category", "Status"]} emptyMessage="No financial records" emptyDetail="Financial records will appear here." delay={0.35} />
    </div>
  );
}
