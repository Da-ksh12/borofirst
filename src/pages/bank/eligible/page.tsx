import { useState } from "react";
import { ListChecks, Download, BadgeCheck } from "lucide-react";
import {
  PageHeader, QueueStat, SearchFilterBar, OperationalTable,
  InfoCard, ActionButton,
} from "@/components/OperationalPage.tsx";

const FILTERS = ["All", "New", "Under Review", "Approved", "Rejected", "Disbursed"];

export default function BankEligiblePage() {
  const [filter, setFilter] = useState("All");

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <PageHeader
        title="Eligible Leads"
        subtitle="Bank department — leads that have passed finance verification and are ready for bank processing."
        icon={ListChecks}
        iconColor="oklch(0.42 0.18 245)"
        actions={
          <>
            <ActionButton label="Export" icon={Download} />
            <ActionButton label="Process Selected" icon={BadgeCheck} variant="primary" />
          </>
        }
      />

      <div className="flex gap-3 flex-wrap">
        <QueueStat label="Ready for Bank"   count={0} color="oklch(0.42 0.18 245)"  delay={0.05} />
        <QueueStat label="Under Bank Review" count={0} color="oklch(0.54 0.15 155)" delay={0.10} />
        <QueueStat label="Sanctioned"        count={0} color="oklch(0.60 0.10 220)" delay={0.15} />
        <QueueStat label="Rejected by Bank"  count={0} color="oklch(0.65 0.18 30)"  delay={0.20} />
      </div>

      <SearchFilterBar
        placeholder="Search eligible leads by customer, amount, product..."
        filters={FILTERS}
        activeFilter={filter}
        onFilterChange={setFilter}
        delay={0.22}
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2">
          <OperationalTable
            title="Eligible Leads Queue"
            subtitle="Finance-verified leads awaiting bank decision"
            columns={["Lead ID", "Customer", "Amount", "Product", "Finance Score", "Submitted", "Status"]}
            emptyTitle="No eligible leads in queue"
            emptyDescription="Leads that pass finance verification will be forwarded here for bank review."
            emptyIcon={ListChecks}
            delay={0.28}
          />
        </div>
        <div className="space-y-4">
          <InfoCard
            title="Bank Processing Stats"
            items={[
              { label: "New This Week",    value: "—" },
              { label: "Avg. Sanction Time", value: "—" },
              { label: "Sanction Rate",    value: "—", color: "oklch(0.54 0.15 155)" },
              { label: "Rejection Rate",   value: "—", color: "oklch(0.65 0.18 30)"  },
            ]}
            delay={0.30}
          />
          <InfoCard
            title="Product Mix"
            items={[
              { label: "Personal Loan",   value: "—" },
              { label: "Business Loan",   value: "—" },
              { label: "Insurance",       value: "—" },
              { label: "Home Loan",       value: "—" },
            ]}
            delay={0.35}
          />
        </div>
      </div>
    </div>
  );
}
