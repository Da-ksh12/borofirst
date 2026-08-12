import { useState } from "react";
import { GitMerge, Download, Filter } from "lucide-react";
import {
  PageHeader, QueueStat, SearchFilterBar, OperationalTable,
  InfoCard, ActionButton,
} from "@/components/OperationalPage.tsx";

const FILTERS = ["All", "New", "Contacted", "In Progress", "Pending Docs", "Submitted", "Approved", "Rejected"];

export default function ManagerPipelinePage() {
  const [filter, setFilter] = useState("All");

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <PageHeader
        title="Lead Pipeline"
        subtitle="Manager view — complete pipeline of all leads assigned to your team."
        icon={GitMerge}
        iconColor="oklch(0.45 0.14 260)"
        actions={
          <>
            <ActionButton label="Export Pipeline" icon={Download} />
          </>
        }
      />

      <div className="flex gap-3 flex-wrap">
        <QueueStat label="Total Pipeline"   count={0} color="oklch(0.38 0.12 245)"  delay={0.05} />
        <QueueStat label="In Progress"      count={0} color="oklch(0.65 0.18 30)"   delay={0.10} />
        <QueueStat label="Pending Docs"     count={0} color="oklch(0.60 0.10 220)"  delay={0.15} />
        <QueueStat label="Closed (MTD)"     count={0} color="oklch(0.54 0.15 155)"  delay={0.20} />
      </div>

      <SearchFilterBar
        placeholder="Search pipeline by lead ID, customer, employee..."
        filters={FILTERS}
        activeFilter={filter}
        onFilterChange={setFilter}
        delay={0.22}
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2">
          <OperationalTable
            title="Team Pipeline"
            subtitle="All leads being managed by your team"
            columns={["Lead ID", "Customer", "Product", "Assigned To", "Amount", "Stage", "Status"]}
            emptyTitle="No leads in pipeline"
            emptyDescription="Leads assigned to your team members will appear in the pipeline here."
            emptyIcon={GitMerge}
            delay={0.28}
          />
        </div>
        <InfoCard
          title="Pipeline Health"
          items={[
            { label: "Conversion Rate",    value: "—" },
            { label: "Avg. Cycle Time",    value: "—" },
            { label: "Drop-off Rate",      value: "—", color: "oklch(0.62 0.20 25)"  },
            { label: "Target Progress",    value: "—", color: "oklch(0.54 0.15 155)" },
          ]}
          delay={0.30}
        />
      </div>
    </div>
  );
}
