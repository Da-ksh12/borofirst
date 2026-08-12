import { useState } from "react";
import { GitMerge, Download, AlertCircle } from "lucide-react";
import {
  PageHeader, QueueStat, SearchFilterBar, OperationalTable,
  InfoCard, ActionButton,
} from "@/components/OperationalPage.tsx";

const FILTERS = ["All", "Active", "Stalled", "Completed", "Failed", "Escalated"];

export default function AdminWorkflowPage() {
  const [filter, setFilter] = useState("All");

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <PageHeader
        title="Workflow Monitor"
        subtitle="Admin view — monitor all active workflows, stalled cases, and system health."
        icon={GitMerge}
        iconColor="oklch(0.45 0.14 260)"
        actions={
          <>
            <ActionButton label="Export" icon={Download} />
            <ActionButton label="Flag Stalled" icon={AlertCircle} variant="primary" />
          </>
        }
      />

      <div className="flex gap-3 flex-wrap">
        <QueueStat label="Active Workflows"  count={0} color="oklch(0.38 0.12 245)"  delay={0.05} />
        <QueueStat label="Stalled"           count={0} color="oklch(0.62 0.20 25)"   delay={0.10} />
        <QueueStat label="Completed Today"   count={0} color="oklch(0.54 0.15 155)"  delay={0.15} />
        <QueueStat label="Escalated"         count={0} color="oklch(0.65 0.18 30)"   delay={0.20} />
      </div>

      <SearchFilterBar
        placeholder="Search workflows by ID, team, status..."
        filters={FILTERS}
        activeFilter={filter}
        onFilterChange={setFilter}
        delay={0.22}
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2">
          <OperationalTable
            title="Active Workflows"
            subtitle="All workflows across departments"
            columns={["Workflow ID", "Lead/Case", "Department", "Stage", "Assigned", "Started", "Status"]}
            emptyTitle="No active workflows"
            emptyDescription="Active workflows across all departments will be monitored here."
            emptyIcon={GitMerge}
            delay={0.28}
          />
        </div>
        <div className="space-y-4">
          <InfoCard
            title="System Health"
            items={[
              { label: "SLA Compliance",  value: "—" },
              { label: "Avg. Cycle Time", value: "—" },
              { label: "Stall Rate",      value: "—", color: "oklch(0.62 0.20 25)" },
              { label: "Success Rate",    value: "—", color: "oklch(0.54 0.15 155)" },
            ]}
            delay={0.30}
          />
          <InfoCard
            title="Department Load"
            items={[
              { label: "Finance",   value: "—" },
              { label: "Bank",      value: "—" },
              { label: "Operations", value: "—" },
              { label: "Accounts",  value: "—" },
            ]}
            delay={0.35}
          />
        </div>
      </div>
    </div>
  );
}
