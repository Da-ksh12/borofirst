import { useState } from "react";
import { FileCheck, Download, CheckCircle } from "lucide-react";
import { PageHeader, QueueStat, SearchFilterBar, OperationalTable, ActionButton } from "@/components/OperationalPage.tsx";

const FILTERS = ["All", "Pending", "Under Review", "Verified", "Failed", "Expired"];

export default function KycPage() {
  const [filter, setFilter] = useState("All");
  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <PageHeader
        title="KYC Verification"
        subtitle="Manage customer Know Your Customer verification across all applications."
        icon={FileCheck}
        iconColor="oklch(0.54 0.15 155)"
        actions={
          <>
            <ActionButton label="Export" icon={Download} />
            <ActionButton label="Bulk Verify" icon={CheckCircle} variant="primary" />
          </>
        }
      />
      <div className="flex gap-3 flex-wrap">
        <QueueStat label="Pending KYC"    count={0} color="oklch(0.65 0.18 30)"   delay={0.05} />
        <QueueStat label="Under Review"   count={0} color="oklch(0.38 0.12 245)"  delay={0.10} />
        <QueueStat label="Verified"       count={0} color="oklch(0.54 0.15 155)"  delay={0.15} />
        <QueueStat label="Failed/Expired" count={0} color="oklch(0.62 0.20 25)"   delay={0.20} />
      </div>
      <SearchFilterBar placeholder="Search KYC records by customer, ID..." filters={FILTERS} activeFilter={filter} onFilterChange={setFilter} delay={0.22} />
      <OperationalTable
        title="KYC Records"
        subtitle="All customer KYC verification records"
        columns={["Customer", "Aadhaar", "PAN", "Address", "Income", "Submitted", "Status"]}
        emptyTitle="No KYC records"
        emptyDescription="Customer KYC verification records will appear here."
        emptyIcon={FileCheck}
        delay={0.28}
      />
    </div>
  );
}
