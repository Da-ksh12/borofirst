import { useState } from "react";
import { DollarSign, Download, CheckCircle } from "lucide-react";
import {
  PageHeader, QueueStat, SearchFilterBar, OperationalTable,
  InfoCard, ActionButton,
} from "@/components/OperationalPage.tsx";

const FILTERS = ["All", "Scheduled", "Processing", "Disbursed", "Failed", "On Hold"];

export default function BankDisbursementPage() {
  const [filter, setFilter] = useState("All");

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <PageHeader
        title="Disbursement"
        subtitle="Bank department — manage fund disbursement for approved loan applications."
        icon={DollarSign}
        iconColor="oklch(0.42 0.18 245)"
        actions={
          <>
            <ActionButton label="Export" icon={Download} />
            <ActionButton label="Process Disbursement" icon={CheckCircle} variant="primary" />
          </>
        }
      />

      <div className="flex gap-3 flex-wrap">
        <QueueStat label="Scheduled"      count={0} color="oklch(0.38 0.12 245)"  delay={0.05} />
        <QueueStat label="Processing"     count={0} color="oklch(0.65 0.18 30)"   delay={0.10} />
        <QueueStat label="Disbursed Today" count={0} color="oklch(0.54 0.15 155)" delay={0.15} />
        <QueueStat label="Failed/On Hold" count={0} color="oklch(0.62 0.20 25)"   delay={0.20} />
      </div>

      <SearchFilterBar
        placeholder="Search disbursements by loan ID, customer, amount..."
        filters={FILTERS}
        activeFilter={filter}
        onFilterChange={setFilter}
        delay={0.22}
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2">
          <OperationalTable
            title="Disbursement Queue"
            subtitle="Approved loans scheduled for fund disbursement"
            columns={["Loan ID", "Customer", "Amount", "Bank Account", "Mode", "Scheduled Date", "Status"]}
            emptyTitle="No disbursements scheduled"
            emptyDescription="Approved loans ready for fund disbursement will appear here."
            emptyIcon={DollarSign}
            delay={0.28}
          />
        </div>
        <div className="space-y-4">
          <InfoCard
            title="Disbursement Summary"
            items={[
              { label: "Total Disbursed (MTD)", value: "—", color: "oklch(0.54 0.15 155)" },
              { label: "Pending Amount",        value: "—" },
              { label: "Failed Today",          value: "—", color: "oklch(0.62 0.20 25)"  },
              { label: "Avg. Processing Time",  value: "—" },
            ]}
            delay={0.30}
          />
          <InfoCard
            title="Channel Split"
            items={[
              { label: "NEFT",   value: "—" },
              { label: "RTGS",   value: "—" },
              { label: "IMPS",   value: "—" },
              { label: "Cheque", value: "—" },
            ]}
            delay={0.35}
          />
        </div>
      </div>
    </div>
  );
}
