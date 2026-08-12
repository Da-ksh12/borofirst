import { useState } from "react";
import { FileSearch, Download, CheckCircle } from "lucide-react";
import {
  PageHeader, QueueStat, SearchFilterBar, OperationalTable,
  InfoCard, ActionButton,
} from "@/components/OperationalPage.tsx";

const FILTERS = ["All", "New", "Under Review", "Approved", "Rejected", "On Hold"];

export default function FinanceEligibilityPage() {
  const [filter, setFilter] = useState("All");

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <PageHeader
        title="Eligibility Review"
        subtitle="Finance department — assess loan eligibility based on credit profile and financials."
        icon={FileSearch}
        iconColor="oklch(0.38 0.12 245)"
        actions={
          <>
            <ActionButton label="Export" icon={Download} />
            <ActionButton label="Start Review" icon={CheckCircle} variant="primary" />
          </>
        }
      />

      <div className="flex gap-3 flex-wrap">
        <QueueStat label="Awaiting Review"  count={0} color="oklch(0.38 0.12 245)"  delay={0.05} />
        <QueueStat label="Under Assessment" count={0} color="oklch(0.54 0.15 155)"  delay={0.10} />
        <QueueStat label="Approved"         count={0} color="oklch(0.60 0.10 220)"  delay={0.15} />
        <QueueStat label="Rejected Today"   count={0} color="oklch(0.65 0.18 30)"   delay={0.20} />
      </div>

      <SearchFilterBar
        placeholder="Search by customer name, loan amount, credit score..."
        filters={FILTERS}
        activeFilter={filter}
        onFilterChange={setFilter}
        delay={0.22}
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2">
          <OperationalTable
            title="Eligibility Review Queue"
            subtitle="Applications awaiting eligibility assessment"
            columns={["Customer", "Loan Amount", "Credit Score", "Income", "Requested Product", "Age", "Status"]}
            emptyTitle="No applications awaiting eligibility review"
            emptyDescription="Applications that pass initial verification will appear here for eligibility assessment."
            emptyIcon={FileSearch}
            delay={0.28}
          />
        </div>
        <div className="space-y-4">
          <InfoCard
            title="Eligibility Criteria"
            items={[
              { label: "Min Credit Score",  value: "650+" },
              { label: "Min Income",        value: "₹25,000/mo" },
              { label: "Max Debt Ratio",    value: "40%" },
              { label: "Employment Min",    value: "6 months" },
            ]}
            delay={0.30}
          />
          <InfoCard
            title="Review Performance"
            items={[
              { label: "Avg. Decision Time", value: "—" },
              { label: "Approval Rate",       value: "—", color: "oklch(0.54 0.15 155)" },
              { label: "Rejection Rate",      value: "—", color: "oklch(0.65 0.18 30)"  },
              { label: "Pending > 48hrs",     value: "—" },
            ]}
            delay={0.35}
          />
        </div>
      </div>
    </div>
  );
}
