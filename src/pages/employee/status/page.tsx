import { useState } from "react";
import { GitMerge } from "lucide-react";
import {
  PageHeader, QueueStat, SearchFilterBar, OperationalTable,
  ActionButton,
} from "@/components/OperationalPage.tsx";

const FILTERS = ["All", "Pending Update", "Updated Today", "Escalated", "Resolved"];

export default function EmployeeStatusPage() {
  const [filter, setFilter] = useState("All");

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <PageHeader
        title="Status Updates"
        subtitle="Log status changes and progress updates for your assigned leads and cases."
        icon={GitMerge}
        iconColor="oklch(0.60 0.10 220)"
        actions={
          <ActionButton label="Log Update" icon={GitMerge} variant="primary" />
        }
      />

      <div className="flex gap-3 flex-wrap">
        <QueueStat label="Pending Update"   count={0} color="oklch(0.65 0.18 30)"   delay={0.05} />
        <QueueStat label="Updated Today"    count={0} color="oklch(0.54 0.15 155)"  delay={0.10} />
        <QueueStat label="Escalated"        count={0} color="oklch(0.62 0.20 25)"   delay={0.15} />
        <QueueStat label="Total Updates"    count={0} color="oklch(0.38 0.12 245)"  delay={0.20} />
      </div>

      <SearchFilterBar
        placeholder="Search status updates..."
        filters={FILTERS}
        activeFilter={filter}
        onFilterChange={setFilter}
        delay={0.22}
      />

      <OperationalTable
        title="Status Update Log"
        subtitle="History of all status changes you have recorded"
        columns={["Lead ID", "Customer", "Previous Status", "New Status", "Updated On", "Note"]}
        emptyTitle="No status updates recorded"
        emptyDescription="Status updates you log for assigned leads and cases will appear here."
        emptyIcon={GitMerge}
        delay={0.28}
      />
    </div>
  );
}
