import { useState } from "react";
import { Building2, Download, CheckCircle } from "lucide-react";
import { PageHeader, QueueStat, SearchFilterBar, OperationalTable, ActionButton } from "@/components/OperationalPage.tsx";

const FILTERS = ["All", "Pending", "Sanctioned", "Approved", "Rejected", "Disbursed"];

export default function BankProcessPage() {
  const [filter, setFilter] = useState("All");
  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <PageHeader
        title="Bank Queue"
        subtitle="Complete bank processing queue for loan applications."
        icon={Building2}
        iconColor="oklch(0.42 0.18 245)"
        actions={
          <>
            <ActionButton label="Export" icon={Download} />
            <ActionButton label="Process Selected" icon={CheckCircle} variant="primary" />
          </>
        }
      />
      <div className="flex gap-3 flex-wrap">
        <QueueStat label="In Queue"    count={0} color="oklch(0.38 0.12 245)"  delay={0.05} />
        <QueueStat label="Sanctioned"  count={0} color="oklch(0.65 0.18 30)"   delay={0.10} />
        <QueueStat label="Approved"    count={0} color="oklch(0.54 0.15 155)"  delay={0.15} />
        <QueueStat label="Disbursed"   count={0} color="oklch(0.60 0.10 220)"  delay={0.20} />
      </div>
      <SearchFilterBar placeholder="Search bank queue..." filters={FILTERS} activeFilter={filter} onFilterChange={setFilter} delay={0.22} />
      <OperationalTable
        title="Bank Processing Queue"
        subtitle="All applications in bank processing pipeline"
        columns={["Application", "Customer", "Amount", "Product", "Bank", "Stage", "Status"]}
        emptyTitle="No applications in bank queue"
        emptyDescription="Applications forwarded to bank processing will appear here."
        emptyIcon={Building2}
        delay={0.28}
      />
    </div>
  );
}
