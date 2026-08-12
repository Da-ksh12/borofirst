import { useState } from "react";
import { ListChecks, UserPlus, Download } from "lucide-react";
import {
  PageHeader, QueueStat, SearchFilterBar, OperationalTable,
  InfoCard, ActionButton,
} from "@/components/OperationalPage.tsx";

const FILTERS = ["All", "Unassigned", "Assigned", "Reassigned", "Escalated"];

export default function AdminAssignmentsPage() {
  const [filter, setFilter] = useState("Unassigned");

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <PageHeader
        title="Assignments"
        subtitle="Admin view — assign, reassign, and balance workload across teams and employees."
        icon={ListChecks}
        iconColor="oklch(0.45 0.14 260)"
        actions={
          <>
            <ActionButton label="Export" icon={Download} />
            <ActionButton label="Auto-Assign" icon={UserPlus} variant="primary" />
          </>
        }
      />

      <div className="flex gap-3 flex-wrap">
        <QueueStat label="Unassigned Leads"  count={0} color="oklch(0.62 0.20 25)"   delay={0.05} />
        <QueueStat label="Assigned Today"    count={0} color="oklch(0.54 0.15 155)"  delay={0.10} />
        <QueueStat label="Reassignments"     count={0} color="oklch(0.65 0.18 30)"   delay={0.15} />
        <QueueStat label="Total Assigned"    count={0} color="oklch(0.38 0.12 245)"  delay={0.20} />
      </div>

      <SearchFilterBar
        placeholder="Search by lead ID, employee, status..."
        filters={FILTERS}
        activeFilter={filter}
        onFilterChange={setFilter}
        delay={0.22}
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2">
          <OperationalTable
            title="Assignment Queue"
            subtitle="Leads and cases pending assignment or reassignment"
            columns={["Lead ID", "Customer", "Product", "Source", "Created", "Assigned To", "Status"]}
            emptyTitle="No unassigned items"
            emptyDescription="Leads requiring assignment will appear here."
            emptyIcon={ListChecks}
            delay={0.28}
          />
        </div>
        <div className="space-y-4">
          <InfoCard
            title="Team Capacity"
            items={[
              { label: "Available Capacity", value: "—", color: "oklch(0.54 0.15 155)" },
              { label: "Overloaded Staff",   value: "—", color: "oklch(0.62 0.20 25)"  },
              { label: "Avg. Lead/Employee", value: "—" },
              { label: "Total Employees",    value: "—" },
            ]}
            delay={0.30}
          />
        </div>
      </div>
    </div>
  );
}
