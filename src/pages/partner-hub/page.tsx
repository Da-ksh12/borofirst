import { useState } from "react";
import { HeartHandshake, Plus, Download } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { PageHeader, QueueStat, SearchFilterBar, OperationalTable, InfoCard, ActionButton } from "@/components/OperationalPage.tsx";

const FILTERS = ["All", "New", "In Progress", "Submitted to Finance", "Approved", "Rejected", "Disbursed"];

export default function PartnerHubPage() {
  const [filter, setFilter] = useState("All");
  const navigate = useNavigate();
  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <PageHeader title="My Leads" subtitle="Partner hub — all leads you have submitted on behalf of customers." icon={HeartHandshake} iconColor="oklch(0.65 0.14 65)" actions={<><ActionButton label="Export" icon={Download} /><ActionButton label="Submit Lead" icon={Plus} variant="primary" onClick={() => navigate("/onboarding/customer")} /></>} />
      <div className="flex gap-3 flex-wrap">
        <QueueStat label="Total Submitted"   count={0} color="oklch(0.38 0.12 245)"  delay={0.05} />
        <QueueStat label="In Progress"       count={0} color="oklch(0.65 0.18 30)"   delay={0.10} />
        <QueueStat label="Approved"          count={0} color="oklch(0.54 0.15 155)"  delay={0.15} />
        <QueueStat label="Commission Earned" count={0} color="oklch(0.65 0.14 65)"   delay={0.20} />
      </div>
      <SearchFilterBar placeholder="Search your submitted leads..." filters={FILTERS} activeFilter={filter} onFilterChange={setFilter} delay={0.22} />
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2">
          <OperationalTable title="My Submitted Leads" subtitle="All leads submitted through your partner account" columns={["Lead ID", "Customer", "Product", "Amount", "Submitted", "Commission", "Status"]} emptyTitle="No leads submitted yet" emptyDescription="Start by submitting a customer application to track your leads and commissions." emptyIcon={HeartHandshake} actions={<ActionButton label="Submit Lead" icon={Plus} variant="primary" onClick={() => navigate("/onboarding/customer")} />} delay={0.28} />
        </div>
        <InfoCard title="Partner Summary" items={[{ label: "Total Leads", value: "—" }, { label: "Conversion Rate", value: "—", color: "oklch(0.54 0.15 155)" }, { label: "Pending Commissions", value: "—" }, { label: "Partner Since", value: "—" }]} delay={0.30} />
      </div>
    </div>
  );
}
