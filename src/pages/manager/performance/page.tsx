import { UserCheck, Download, TrendingUp } from "lucide-react";
import {
  PageHeader, QueueStat, OperationalTable,
  InfoCard, ActionButton,
} from "@/components/OperationalPage.tsx";

export default function ManagerPerformancePage() {
  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <PageHeader
        title="Performance"
        subtitle="Track your team's key performance indicators and targets."
        icon={UserCheck}
        iconColor="oklch(0.45 0.14 260)"
        actions={
          <ActionButton label="Export Report" icon={Download} />
        }
      />

      <div className="flex gap-3 flex-wrap">
        <QueueStat label="Team Target (MTD)"  count={0} color="oklch(0.45 0.14 260)"  delay={0.05} />
        <QueueStat label="Achieved"           count={0} color="oklch(0.54 0.15 155)"  delay={0.10} />
        <QueueStat label="Behind Target"      count={0} color="oklch(0.62 0.20 25)"   delay={0.15} />
        <QueueStat label="Avg. Score"         count={0} color="oklch(0.38 0.12 245)"  delay={0.20} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2">
          <OperationalTable
            title="Team Performance Leaderboard"
            subtitle="Employee performance this month"
            columns={["Employee", "Leads Closed", "Conversion %", "Avg. Time", "KYC Done", "Score", "Rank"]}
            emptyTitle="No performance data yet"
            emptyDescription="Your team's performance metrics will appear here once leads are processed."
            emptyIcon={UserCheck}
            delay={0.28}
          />
        </div>
        <div className="space-y-4">
          <InfoCard
            title="Team KPIs"
            items={[
              { label: "Monthly Target",    value: "—" },
              { label: "Achieved (MTD)",    value: "—", color: "oklch(0.54 0.15 155)" },
              { label: "Achievement %",     value: "—" },
              { label: "Forecast (EOM)",    value: "—" },
            ]}
            delay={0.30}
          />
          <InfoCard
            title="Quality Metrics"
            items={[
              { label: "Avg. Turnaround",   value: "—" },
              { label: "Customer NPS",      value: "—" },
              { label: "Error Rate",        value: "—", color: "oklch(0.62 0.20 25)"  },
              { label: "Escalations",       value: "—" },
            ]}
            delay={0.35}
          />
        </div>
      </div>
    </div>
  );
}
