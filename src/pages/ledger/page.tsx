import { BookOpen, Download } from "lucide-react";
import { PageHeader, QueueStat, OperationalTable, ActionButton } from "@/components/OperationalPage.tsx";

export default function LedgerPage() {
  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <PageHeader title="Ledger" subtitle="Double-entry accounting ledger and account reconciliation." icon={BookOpen} iconColor="oklch(0.45 0.14 175)" actions={<ActionButton label="Export Ledger" icon={Download} />} />
      <div className="flex gap-3 flex-wrap">
        <QueueStat label="Total Entries"   count={0} color="oklch(0.38 0.12 245)"  delay={0.05} />
        <QueueStat label="Unreconciled"    count={0} color="oklch(0.65 0.18 30)"   delay={0.10} />
        <QueueStat label="This Month"      count={0} color="oklch(0.54 0.15 155)"  delay={0.15} />
        <QueueStat label="Pending Review"  count={0} color="oklch(0.60 0.10 220)"  delay={0.20} />
      </div>
      <OperationalTable title="General Ledger" subtitle="Full accounting ledger entries" columns={["Date", "Account", "Description", "Debit", "Credit", "Balance", "Status"]} emptyTitle="No ledger entries" emptyDescription="Accounting entries will appear here once transactions are recorded." emptyIcon={BookOpen} delay={0.25} />
    </div>
  );
}
