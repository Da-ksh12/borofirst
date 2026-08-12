import { useState } from "react";
import { FileClock, Download, CheckCircle, Clock, AlertCircle, FileSearch } from "lucide-react";
import {
  PageHeader, QueueStat, SearchFilterBar, OperationalTable,
  InfoCard, ActionButton, StatusBadge,
} from "@/components/OperationalPage.tsx";
import { motion } from "motion/react";

const FILTERS = ["All", "Pending Review", "In Progress", "Escalated", "Completed"];

export default function FinanceVerificationPage() {
  const [filter, setFilter] = useState("All");

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <PageHeader
        title="Verification Queue"
        subtitle="Finance department — review and verify loan applications awaiting approval."
        icon={FileClock}
        iconColor="oklch(0.54 0.15 155)"
        actions={
          <>
            <ActionButton label="Export" icon={Download} />
            <ActionButton label="Bulk Approve" icon={CheckCircle} variant="primary" />
          </>
        }
      />

      {/* Queue Stats */}
      <div className="flex gap-3 flex-wrap">
        <QueueStat label="Pending Review"  count={0} color="oklch(0.54 0.15 155)" delay={0.05} />
        <QueueStat label="In Progress"     count={0} color="oklch(0.38 0.12 245)"  delay={0.10} />
        <QueueStat label="Escalated"       count={0} color="oklch(0.65 0.18 30)"   delay={0.15} />
        <QueueStat label="Completed Today" count={0} color="oklch(0.60 0.10 220)"  delay={0.20} />
      </div>

      <SearchFilterBar
        placeholder="Search by application ID, customer name..."
        filters={FILTERS}
        activeFilter={filter}
        onFilterChange={setFilter}
        delay={0.22}
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2">
          <OperationalTable
            title="Verification Queue"
            subtitle="Applications pending finance verification"
            columns={["Application ID", "Customer", "Amount", "Type", "Submitted", "Priority", "Status"]}
            emptyTitle="No items in verification queue"
            emptyDescription="Loan applications requiring finance verification will appear here once submitted."
            emptyIcon={FileClock}
            actions={<ActionButton label="Export" icon={Download} />}
            delay={0.28}
          />
        </div>

        <div className="space-y-4">
          <InfoCard
            title="Queue Summary"
            items={[
              { label: "New Today",        value: "—" },
              { label: "Avg. Review Time", value: "—" },
              { label: "SLA Compliance",   value: "—", color: "oklch(0.54 0.15 155)" },
              { label: "Escalation Rate",  value: "—" },
            ]}
            delay={0.30}
          />
          <InfoCard
            title="Verification Checklist"
            items={[
              { label: "Income Verification",   value: "—" },
              { label: "Employment Proof",       value: "—" },
              { label: "Bank Statement",         value: "—" },
              { label: "Credit Assessment",      value: "—" },
            ]}
            delay={0.35}
          />
        </div>
      </div>

      {/* Workflow steps indicator */}
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, delay: 0.40 }}
        className="rounded-2xl p-5"
        style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)" }}
      >
        <p className="text-sm font-semibold text-foreground mb-4">Finance Verification Workflow</p>
        <div className="flex items-center gap-0 overflow-x-auto pb-2">
          {[
            { step: "1", label: "Application Received", icon: FileSearch,  color: "oklch(0.38 0.12 245)" },
            { step: "2", label: "Document Review",       icon: FileClock,   color: "oklch(0.54 0.15 155)" },
            { step: "3", label: "Eligibility Check",     icon: AlertCircle, color: "oklch(0.65 0.18 30)"  },
            { step: "4", label: "Finance Approval",      icon: CheckCircle, color: "oklch(0.54 0.15 155)" },
            { step: "5", label: "Send to Bank",          icon: Clock,       color: "oklch(0.60 0.10 220)" },
          ].map((step, i, arr) => (
            <div key={step.step} className="flex items-center flex-shrink-0">
              <div className="flex flex-col items-center gap-1.5">
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center"
                  style={{ background: `${step.color}15`, border: `1.5px solid ${step.color}30` }}
                >
                  <step.icon className="w-4 h-4" style={{ color: step.color }} />
                </div>
                <span className="text-[10px] text-muted-foreground text-center w-20 leading-tight">{step.label}</span>
              </div>
              {i < arr.length - 1 && (
                <div className="w-8 h-px mx-1 mb-5 flex-shrink-0" style={{ background: "oklch(0.89 0.015 230)" }} />
              )}
            </div>
          ))}
        </div>
      </motion.div>
    </div>
  );
}
