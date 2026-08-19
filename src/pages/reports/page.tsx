/**
 * Reports — the report library.
 *
 * Rebuilt from a fully static shell to the eight `report_*()` functions
 * shipped in Phases 09/10 with no prior UI caller (BUG-06): four financial
 * (data/finance.ts) and four departmental (data/queues.ts). See
 * docs/RUNTIME_APPLICATION_AUDIT.md RC-4.
 */
import { useState } from "react";
import { ClipboardList, Download } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { cn } from "@/lib/utils.ts";
import {
  useCommissionReport, usePayoutReport, useRevenueReport, useOutstandingReport,
  type CommissionReportRow, type PayoutReportRow, type RevenueReportRow, type OutstandingReportRow,
} from "@/data/finance.ts";
import {
  useCreditReport, useBankSubmissionReport, useProductivityReport, usePendingApplicationsReport,
  type CreditReportRow, type BankSubmissionReportRow, type ProductivityReportRow, type PendingApplicationsReportRow,
} from "@/data/queues.ts";
import { formatCurrency, formatPercent } from "@/data/client.ts";

const REPORTS = [
  { id: "commission", label: "Commission" },
  { id: "payout", label: "Payout" },
  { id: "revenue", label: "Revenue" },
  { id: "outstanding", label: "Outstanding" },
  { id: "credit", label: "Credit" },
  { id: "bank", label: "Bank Submissions" },
  { id: "productivity", label: "Productivity" },
  { id: "pending", label: "Pending Applications" },
] as const;

type ReportId = (typeof REPORTS)[number]["id"];

function ReportTabs({ value, onChange }: { value: ReportId; onChange: (id: ReportId) => void }) {
  return (
    <div className="flex gap-1.5 flex-wrap">
      {REPORTS.map((r) => (
        <button
          key={r.id}
          onClick={() => onChange(r.id)}
          className={cn(
            "px-3 py-1.5 rounded-lg text-xs font-medium border transition-all cursor-pointer",
            value === r.id
              ? "text-white border-transparent"
              : "bg-white text-muted-foreground border-border hover:text-foreground hover:border-foreground/20",
          )}
          style={value === r.id ? { background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.30 0.12 255))" } : {}}
        >
          {r.label}
        </button>
      ))}
    </div>
  );
}

function CommissionTable() {
  const q = useCommissionReport();
  const columns: Column<CommissionReportRow>[] = [
    { id: "period", header: "Period", value: (r) => r.period, cell: (r) => <Cell value={r.period} /> },
    { id: "partner_name", header: "Partner", value: (r) => r.partner_name, cell: (r) => <Cell value={r.partner_name} /> },
    { id: "product_name", header: "Product", value: (r) => r.product_name, cell: (r) => <Cell value={r.product_name} /> },
    { id: "earned_count", header: "Count", align: "right", value: (r) => r.earned_count, cell: (r) => <Cell value={r.earned_count} /> },
    { id: "gross_amount", header: "Gross", align: "right", value: (r) => r.gross_amount, cell: (r) => <Cell value={formatCurrency(r.gross_amount)} /> },
    { id: "net_amount", header: "Net", align: "right", value: (r) => r.net_amount, cell: (r) => <span className="font-medium">{formatCurrency(r.net_amount)}</span> },
  ];
  return (
    <DataTable data={q.data} columns={columns} getRowId={(r) => String((q.data ?? []).indexOf(r))} isLoading={q.isLoading}
      error={q.error as Error | null} onRetry={() => void q.refetch()} caption="Commission report"
      searchPlaceholder="Search by partner or product…" exportFileName="commission-report"
      emptyState={<PresetEmptyState preset="reports" />} />
  );
}

function PayoutTable() {
  const q = usePayoutReport();
  const columns: Column<PayoutReportRow>[] = [
    { id: "period", header: "Period", value: (r) => r.period, cell: (r) => <Cell value={r.period} /> },
    { id: "beneficiary", header: "Beneficiary", value: (r) => r.beneficiary, cell: (r) => <Cell value={r.beneficiary} /> },
    { id: "payout_count", header: "Count", align: "right", value: (r) => r.payout_count, cell: (r) => <Cell value={r.payout_count} /> },
    { id: "gross_amount", header: "Gross", align: "right", value: (r) => r.gross_amount, cell: (r) => <Cell value={formatCurrency(r.gross_amount)} /> },
    { id: "net_amount", header: "Net", align: "right", value: (r) => r.net_amount, cell: (r) => <span className="font-medium">{formatCurrency(r.net_amount)}</span> },
    { id: "status", header: "Status", value: (r) => r.status, cell: (r) => <StatusChip status={r.status ?? undefined} size="sm" /> },
  ];
  return (
    <DataTable data={q.data} columns={columns} getRowId={(r) => String((q.data ?? []).indexOf(r))} isLoading={q.isLoading}
      error={q.error as Error | null} onRetry={() => void q.refetch()} caption="Payout report"
      searchPlaceholder="Search by beneficiary…" exportFileName="payout-report"
      emptyState={<PresetEmptyState preset="reports" />} />
  );
}

function RevenueTable() {
  const [dimension, setDimension] = useState("product");
  const q = useRevenueReport(dimension);
  const columns: Column<RevenueReportRow>[] = [
    { id: "dimension_value", header: dimension[0].toUpperCase() + dimension.slice(1), value: (r) => r.dimension_value, cell: (r) => <Cell value={r.dimension_value} /> },
    { id: "disbursed_amount", header: "Disbursed", align: "right", value: (r) => r.disbursed_amount, cell: (r) => <Cell value={formatCurrency(r.disbursed_amount)} /> },
    { id: "revenue", header: "Revenue", align: "right", value: (r) => r.revenue, cell: (r) => <span className="font-medium">{formatCurrency(r.revenue)}</span> },
    { id: "commission_paid", header: "Commission Paid", align: "right", value: (r) => r.commission_paid, cell: (r) => <Cell value={formatCurrency(r.commission_paid)} /> },
    { id: "net_margin", header: "Net Margin", align: "right", value: (r) => r.net_margin, cell: (r) => <Cell value={formatCurrency(r.net_margin)} /> },
  ];
  return (
    <div className="space-y-3">
      <div className="flex gap-1.5">
        {["product", "lender", "partner", "branch"].map((d) => (
          <button key={d} onClick={() => setDimension(d)}
            className={cn("px-2.5 py-1 rounded-md text-[11px] font-medium border capitalize cursor-pointer",
              dimension === d ? "bg-secondary text-foreground border-foreground/20" : "text-muted-foreground border-border")}>
            By {d}
          </button>
        ))}
      </div>
      <DataTable data={q.data} columns={columns} getRowId={(r) => String((q.data ?? []).indexOf(r))} isLoading={q.isLoading}
        error={q.error as Error | null} onRetry={() => void q.refetch()} caption="Revenue report"
        searchPlaceholder={`Search by ${dimension}…`} exportFileName={`revenue-by-${dimension}`}
        emptyState={<PresetEmptyState preset="reports" />} />
    </div>
  );
}

function OutstandingTable() {
  const q = useOutstandingReport();
  const columns: Column<OutstandingReportRow>[] = [
    { id: "party_name", header: "Party", value: (r) => r.party_name, cell: (r) => (
      <div><p className="font-medium">{r.party_name ?? "—"}</p>{r.party_type && <p className="text-xs text-muted-foreground capitalize">{r.party_type}</p>}</div>
    ) },
    { id: "outstanding_amount", header: "Outstanding", align: "right", value: (r) => r.outstanding_amount, cell: (r) => <span className="font-medium">{formatCurrency(r.outstanding_amount)}</span> },
    { id: "overdue_amount", header: "Overdue", align: "right", value: (r) => r.overdue_amount, cell: (r) => <Cell value={formatCurrency(r.overdue_amount)} /> },
    { id: "oldest_days", header: "Oldest", align: "right", value: (r) => r.oldest_days, cell: (r) => (r.oldest_days === null ? <Cell value={null} /> : <span>{r.oldest_days.toFixed(0)}d</span>) },
  ];
  return (
    <DataTable data={q.data} columns={columns} getRowId={(r) => String((q.data ?? []).indexOf(r))} isLoading={q.isLoading}
      error={q.error as Error | null} onRetry={() => void q.refetch()} caption="Outstanding report"
      searchPlaceholder="Search by party…" exportFileName="outstanding-report"
      emptyState={<PresetEmptyState preset="reports" />} />
  );
}

function CreditTable() {
  const q = useCreditReport();
  const columns: Column<CreditReportRow>[] = [
    { id: "application_number", header: "Application", value: (r) => r.application_number, cell: (r) => <span className="font-medium">{r.application_number}</span> },
    { id: "customer_name", header: "Customer", value: (r) => r.customer_name, cell: (r) => <Cell value={r.customer_name} /> },
    { id: "foir_percent", header: "FOIR", align: "right", value: (r) => r.foir_percent, cell: (r) => <Cell value={formatPercent(r.foir_percent)} /> },
    { id: "ltv_percent", header: "LTV", align: "right", value: (r) => r.ltv_percent, cell: (r) => <Cell value={formatPercent(r.ltv_percent)} /> },
    { id: "decision", header: "Decision", value: (r) => r.decision, cell: (r) => <StatusChip status={r.decision ?? undefined} size="sm" /> },
    { id: "turnaround_hours", header: "TAT", align: "right", value: (r) => r.turnaround_hours, cell: (r) => (r.turnaround_hours === null ? <Cell value={null} /> : <span>{r.turnaround_hours.toFixed(1)}h</span>) },
  ];
  return (
    <DataTable data={q.data} columns={columns} getRowId={(r) => r.application_number} isLoading={q.isLoading}
      error={q.error as Error | null} onRetry={() => void q.refetch()} caption="Credit report"
      searchPlaceholder="Search by application or customer…" exportFileName="credit-report"
      emptyState={<PresetEmptyState preset="reports" />} />
  );
}

function BankSubmissionsTable() {
  const q = useBankSubmissionReport();
  const columns: Column<BankSubmissionReportRow>[] = [
    { id: "application_number", header: "Application", value: (r) => r.application_number, cell: (r) => <span className="font-medium">{r.application_number}</span> },
    { id: "lender_name", header: "Lender", value: (r) => r.lender_name, cell: (r) => <Cell value={r.lender_name} /> },
    { id: "bank_status", header: "Status", value: (r) => r.bank_status, cell: (r) => <StatusChip status={r.bank_status ?? undefined} size="sm" /> },
    { id: "sanctioned_amount", header: "Sanctioned", align: "right", value: (r) => r.sanctioned_amount, cell: (r) => <Cell value={formatCurrency(r.sanctioned_amount)} /> },
    { id: "days_to_sanction", header: "Days to Sanction", align: "right", value: (r) => r.days_to_sanction, cell: (r) => (r.days_to_sanction === null ? <Cell value={null} /> : <span>{r.days_to_sanction.toFixed(1)}d</span>) },
    { id: "query_count", header: "Queries", align: "right", value: (r) => r.query_count, cell: (r) => <Cell value={r.query_count} /> },
  ];
  return (
    <DataTable data={q.data} columns={columns} getRowId={(r) => r.application_number} isLoading={q.isLoading}
      error={q.error as Error | null} onRetry={() => void q.refetch()} caption="Bank submissions report"
      searchPlaceholder="Search by application or lender…" exportFileName="bank-submissions-report"
      emptyState={<PresetEmptyState preset="reports" />} />
  );
}

function ProductivityTable() {
  const q = useProductivityReport();
  const columns: Column<ProductivityReportRow>[] = [
    { id: "employee_name", header: "Employee", value: (r) => r.employee_name, cell: (r) => (
      <div><p className="font-medium">{r.employee_name}</p><p className="text-xs text-muted-foreground">{r.department_name ?? "—"}</p></div>
    ) },
    { id: "credit_assessed", header: "Assessed", align: "right", value: (r) => r.credit_assessed, cell: (r) => <Cell value={r.credit_assessed} /> },
    { id: "credit_approved", header: "Approved", align: "right", value: (r) => r.credit_approved, cell: (r) => <Cell value={r.credit_approved} /> },
    { id: "bank_logins", header: "Bank Logins", align: "right", value: (r) => r.bank_logins, cell: (r) => <Cell value={r.bank_logins} /> },
    { id: "queries_resolved", header: "Queries Resolved", align: "right", value: (r) => r.queries_resolved, cell: (r) => <Cell value={r.queries_resolved} /> },
    { id: "avg_credit_tat_hours", header: "Avg TAT", align: "right", value: (r) => r.avg_credit_tat_hours, cell: (r) => (r.avg_credit_tat_hours === null ? <Cell value={null} /> : <span>{r.avg_credit_tat_hours.toFixed(1)}h</span>) },
  ];
  return (
    <DataTable data={q.data} columns={columns} getRowId={(r) => r.employee_code} isLoading={q.isLoading}
      error={q.error as Error | null} onRetry={() => void q.refetch()} caption="Employee productivity report"
      searchPlaceholder="Search by employee…" exportFileName="productivity-report"
      emptyState={<PresetEmptyState preset="reports" />} />
  );
}

function PendingApplicationsTable() {
  const q = usePendingApplicationsReport();
  const columns: Column<PendingApplicationsReportRow>[] = [
    { id: "department_name", header: "Department", value: (r) => r.department_name, cell: (r) => <span className="font-medium">{r.department_name}</span> },
    { id: "stage", header: "Stage", value: (r) => r.stage, cell: (r) => <StatusChip status={r.stage} size="sm" /> },
    { id: "application_count", header: "Count", align: "right", value: (r) => r.application_count, cell: (r) => <span className="font-medium">{r.application_count}</span> },
    { id: "overdue_count", header: "Overdue", align: "right", value: (r) => r.overdue_count, cell: (r) => <span className={r.overdue_count > 0 ? "font-medium text-danger" : undefined}>{r.overdue_count}</span> },
    { id: "avg_days", header: "Avg Age", align: "right", value: (r) => r.avg_days, cell: (r) => (r.avg_days === null ? <Cell value={null} /> : <span>{r.avg_days.toFixed(1)}d</span>) },
    { id: "total_amount", header: "Total Amount", align: "right", value: (r) => r.total_amount, cell: (r) => <Cell value={formatCurrency(r.total_amount)} /> },
  ];
  return (
    <DataTable data={q.data} columns={columns} getRowId={(r) => String((q.data ?? []).indexOf(r))} isLoading={q.isLoading}
      error={q.error as Error | null} onRetry={() => void q.refetch()} caption="Pending applications report"
      searchPlaceholder="Search by department or stage…" exportFileName="pending-applications-report"
      emptyState={<PresetEmptyState preset="reports" />} />
  );
}

export default function ReportsPage() {
  const [active, setActive] = useState<ReportId>("commission");

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Reports"
        subtitle="Financial and departmental reports — last 30 days unless noted."
        icon={ClipboardList}
        iconColor="oklch(0.38 0.12 245)"
        actions={
          <button
            type="button"
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg px-3 py-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export
          </button>
        }
      />

      <ReportTabs value={active} onChange={setActive} />

      {active === "commission" && <CommissionTable />}
      {active === "payout" && <PayoutTable />}
      {active === "revenue" && <RevenueTable />}
      {active === "outstanding" && <OutstandingTable />}
      {active === "credit" && <CreditTable />}
      {active === "bank" && <BankSubmissionsTable />}
      {active === "productivity" && <ProductivityTable />}
      {active === "pending" && <PendingApplicationsTable />}
    </div>
  );
}
