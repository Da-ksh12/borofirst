import { useState } from "react";
import { CheckSquare, Plus, Clock, AlertCircle } from "lucide-react";
import {
  PageHeader, QueueStat, SearchFilterBar, OperationalTable,
  InfoCard, ActionButton,
} from "@/components/OperationalPage.tsx";

const FILTERS = ["All", "Assigned", "In Progress", "Pending Info", "Completed", "Overdue"];

export default function EmployeeTasksPage() {
  const [filter, setFilter] = useState("Assigned");

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <PageHeader
        title="Task Queue"
        subtitle="Employee workspace — manage and complete your assigned tasks and follow-ups."
        icon={CheckSquare}
        iconColor="oklch(0.60 0.10 220)"
        actions={
          <>
            <ActionButton label="New Task" icon={Plus} variant="primary" />
          </>
        }
      />

      <div className="flex gap-3 flex-wrap">
        <QueueStat label="Assigned"    count={0} color="oklch(0.38 0.12 245)"  delay={0.05} />
        <QueueStat label="In Progress" count={0} color="oklch(0.65 0.18 30)"   delay={0.10} />
        <QueueStat label="Overdue"     count={0} color="oklch(0.62 0.20 25)"   delay={0.15} />
        <QueueStat label="Completed"   count={0} color="oklch(0.54 0.15 155)"  delay={0.20} />
      </div>

      <SearchFilterBar
        placeholder="Search tasks..."
        filters={FILTERS}
        activeFilter={filter}
        onFilterChange={setFilter}
        delay={0.22}
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2">
          <OperationalTable
            title="My Task Queue"
            subtitle="Tasks assigned to you — sorted by priority and due date"
            columns={["Task", "Lead", "Priority", "Due Date", "Type", "Status"]}
            emptyTitle="No tasks assigned"
            emptyDescription="Tasks assigned to you by your manager will appear here."
            emptyIcon={CheckSquare}
            delay={0.28}
          />
        </div>
        <div className="space-y-4">
          <InfoCard
            title="Today's Summary"
            items={[
              { label: "Due Today",     value: "—" },
              { label: "Completed",     value: "—", color: "oklch(0.54 0.15 155)" },
              { label: "Overdue",       value: "—", color: "oklch(0.62 0.20 25)"  },
              { label: "New Today",     value: "—" },
            ]}
            delay={0.30}
          />
          <InfoCard
            title="Priority Breakdown"
            items={[
              { label: "Urgent",  value: "—", color: "oklch(0.62 0.20 25)"   },
              { label: "High",    value: "—", color: "oklch(0.65 0.18 30)"   },
              { label: "Normal",  value: "—" },
              { label: "Low",     value: "—" },
            ]}
            delay={0.35}
          />
        </div>
      </div>
    </div>
  );
}
