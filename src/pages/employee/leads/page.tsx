import { useState } from "react";
import { PackageCheck, Download } from "lucide-react";
import {
  PageHeader, QueueStat, SearchFilterBar, OperationalTable,
  InfoCard, ActionButton,
} from "@/components/OperationalPage.tsx";

const FILTERS = ["All", "New", "In Progress", "Pending Documents", "Submitted", "Completed"];

export default function EmployeeLeadsPage() {
  const [filter, setFilter] = useState("All");

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <PageHeader
        title="Assigned Leads"
        subtitle="Employee workspace — leads assigned to you for processing and follow-up."
        icon={PackageCheck}
        iconColor="oklch(0.60 0.10 220)"
        actions={
          <ActionButton label="Export My Leads" icon={Download} />
        }
      />

      <div className="flex gap-3 flex-wrap">
        <QueueStat label="Assigned"          count={0} color="oklch(0.38 0.12 245)"  delay={0.05} />
        <QueueStat label="In Progress"       count={0} color="oklch(0.65 0.18 30)"   delay={0.10} />
        <QueueStat label="Pending Docs"      count={0} color="oklch(0.60 0.10 220)"  delay={0.15} />
        <QueueStat label="Completed Today"   count={0} color="oklch(0.54 0.15 155)"  delay={0.20} />
      </div>

      <SearchFilterBar
        placeholder="Search assigned leads by name, ID, product..."
        filters={FILTERS}
        activeFilter={filter}
        onFilterChange={setFilter}
        delay={0.22}
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2">
          <OperationalTable
            title="Assigned Lead Queue"
            subtitle="Leads that require your attention and processing"
            columns={["Lead ID", "Customer", "Product", "Amount", "Source", "Priority", "Status"]}
            emptyTitle="No leads assigned to you"
            emptyDescription="Your manager will assign leads here. Check back later."
            emptyIcon={PackageCheck}
            delay={0.28}
          />
        </div>
        <InfoCard
          title="My Performance"
          items={[
            { label: "Leads Closed (MTD)",  value: "—", color: "oklch(0.54 0.15 155)" },
            { label: "Avg. Processing Time", value: "—" },
            { label: "Conversion Rate",      value: "—" },
            { label: "Active Leads",         value: "—" },
          ]}
          delay={0.30}
        />
      </div>
    </div>
  );
}
