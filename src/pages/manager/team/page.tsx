import { Users, UserPlus, Download } from "lucide-react";
import {
  PageHeader, QueueStat, OperationalTable,
  InfoCard, ActionButton, EmptyQueue,
} from "@/components/OperationalPage.tsx";

export default function ManagerTeamPage() {
  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <PageHeader
        title="My Team"
        subtitle="Manager view — monitor your team's workload, assignments, and performance."
        icon={Users}
        iconColor="oklch(0.45 0.14 260)"
        actions={
          <>
            <ActionButton label="Export Report" icon={Download} />
            <ActionButton label="Add Employee" icon={UserPlus} variant="primary" />
          </>
        }
      />

      <div className="flex gap-3 flex-wrap">
        <QueueStat label="Team Members"     count={0} color="oklch(0.45 0.14 260)"  delay={0.05} />
        <QueueStat label="Active Leads"     count={0} color="oklch(0.38 0.12 245)"  delay={0.10} />
        <QueueStat label="Tasks Due Today"  count={0} color="oklch(0.65 0.18 30)"   delay={0.15} />
        <QueueStat label="Closed This Week" count={0} color="oklch(0.54 0.15 155)"  delay={0.20} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2">
          <OperationalTable
            title="Team Members"
            subtitle="All employees under your management"
            columns={["Employee", "Role", "Active Leads", "Tasks Today", "Performance", "Last Active", "Status"]}
            emptyTitle="No team members assigned"
            emptyDescription="Employees assigned to your team will appear here."
            emptyIcon={Users}
            delay={0.28}
          />
        </div>
        <div className="space-y-4">
          <InfoCard
            title="Team Performance"
            items={[
              { label: "Avg. Conversion",  value: "—" },
              { label: "Leads Closed (MTD)", value: "—", color: "oklch(0.54 0.15 155)" },
              { label: "Avg. Response Time", value: "—" },
              { label: "SLA Compliance",    value: "—" },
            ]}
            delay={0.30}
          />
          <InfoCard
            title="Workload Distribution"
            items={[
              { label: "Overloaded (> 20 leads)", value: "—", color: "oklch(0.62 0.20 25)" },
              { label: "Normal (10–20 leads)",    value: "—" },
              { label: "Light (< 10 leads)",      value: "—", color: "oklch(0.54 0.15 155)" },
            ]}
            delay={0.35}
          />
        </div>
      </div>
    </div>
  );
}
