import { useState } from "react";
import { Clock, Download, AlertCircle } from "lucide-react";
import {
  PageHeader, QueueStat, SearchFilterBar, OperationalTable,
  InfoCard, ActionButton,
} from "@/components/OperationalPage.tsx";

const FILTERS = ["All", "Overdue", "Due Today", "Due This Week", "On Hold", "Escalated"];

export default function FinancePendingPage() {
  const [filter, setFilter] = useState("All");

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <PageHeader
        title="Pending Cases"
        subtitle="Finance department — cases requiring action, follow-up, or escalation."
        icon={Clock}
        iconColor="oklch(0.65 0.18 30)"
        actions={
          <>
            <ActionButton label="Export" icon={Download} />
            <ActionButton label="Flag Overdue" icon={AlertCircle} variant="primary" />
          </>
        }
      />

      <div className="flex gap-3 flex-wrap">
        <QueueStat label="Overdue"      count={0} color="oklch(0.62 0.20 25)"   delay={0.05} />
        <QueueStat label="Due Today"    count={0} color="oklch(0.65 0.18 30)"   delay={0.10} />
        <QueueStat label="This Week"    count={0} color="oklch(0.38 0.12 245)"  delay={0.15} />
        <QueueStat label="On Hold"      count={0} color="oklch(0.60 0.10 220)"  delay={0.20} />
      </div>

      <SearchFilterBar
        placeholder="Search pending cases..."
        filters={FILTERS}
        activeFilter={filter}
        onFilterChange={setFilter}
        delay={0.22}
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2">
          <OperationalTable
            title="Pending Cases"
            subtitle="All cases requiring follow-up or action"
            columns={["Case ID", "Customer", "Type", "Assigned To", "Due Date", "Priority", "Status"]}
            emptyTitle="No pending cases"
            emptyDescription="Cases requiring finance team action or follow-up will appear here."
            emptyIcon={Clock}
            delay={0.28}
          />
        </div>
        <div className="space-y-4">
          <InfoCard
            title="SLA Overview"
            items={[
              { label: "SLA Breached",       value: "—", color: "oklch(0.62 0.20 25)"  },
              { label: "At Risk (< 24hrs)",  value: "—", color: "oklch(0.65 0.18 30)"  },
              { label: "Within SLA",         value: "—", color: "oklch(0.54 0.15 155)" },
              { label: "Avg. Resolution",    value: "—" },
            ]}
            delay={0.30}
          />
          <InfoCard
            title="Escalation Summary"
            items={[
              { label: "Escalated to Manager", value: "—" },
              { label: "Awaiting Documents",   value: "—" },
              { label: "On Hold by Customer",  value: "—" },
              { label: "Pending Bank Reply",   value: "—" },
            ]}
            delay={0.35}
          />
        </div>
      </div>
    </div>
  );
}
