import { BarChart3, Download, TrendingUp } from "lucide-react";
import { PageHeader, QueueStat, InfoCard, ActionButton } from "@/components/OperationalPage.tsx";
import { ChartPlaceholder } from "@/components/dashboard/DashboardPrimitives.tsx";

export default function AnalyticsPage() {
  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <PageHeader
        title="Analytics"
        subtitle="Platform-wide analytics, trends, and performance insights."
        icon={BarChart3}
        iconColor="oklch(0.38 0.12 245)"
        actions={<ActionButton label="Export Report" icon={Download} />}
      />
      <div className="flex gap-3 flex-wrap">
        <QueueStat label="Total Leads (MTD)"    count={0} color="oklch(0.38 0.12 245)"  delay={0.05} />
        <QueueStat label="Conversion Rate"      count={0} color="oklch(0.54 0.15 155)"  delay={0.10} />
        <QueueStat label="Revenue (MTD)"        count={0} color="oklch(0.65 0.14 65)"   delay={0.15} />
        <QueueStat label="Active Applications"  count={0} color="oklch(0.60 0.10 220)"  delay={0.20} />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartPlaceholder title="Lead Volume Trend" subtitle="New leads over time" type="area" height="h-52" delay={0.25} />
        <ChartPlaceholder title="Conversion Funnel" subtitle="Stage-wise conversion" type="bar" height="h-52" delay={0.30} />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <ChartPlaceholder title="Revenue by Product" subtitle="Product-wise breakdown" type="donut" height="h-44" delay={0.35} />
        <ChartPlaceholder title="Monthly Comparison" subtitle="YoY performance" type="bar" height="h-44" delay={0.40} />
        <InfoCard title="Top Performers" items={[
          { label: "Top Product",  value: "—" },
          { label: "Top Partner",  value: "—" },
          { label: "Top Employee", value: "—" },
          { label: "Top Region",   value: "—" },
        ]} delay={0.42} />
      </div>
    </div>
  );
}
