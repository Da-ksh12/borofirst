/**
 * Applications — the staff-facing workspace for the central transaction
 * object, distinct from Leads (CRM intake, before conversion). Filters are
 * real server-side query params (`data/applications.ts`), not a client
 * re-filter of an over-fetched set — same discipline as every other queue
 * page in this app.
 */
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { FilePlus, Layers, X } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import { useRealtime } from "@/realtime/hooks.ts";
import {
  useApplicationsList, useLenderOptions, type ApplicationListRow, type ApplicationFilters,
} from "@/data/applications.ts";
import { useProducts } from "@/data/products.ts";
import { useBranches } from "@/data/branches.ts";
import { formatCurrency } from "@/data/client.ts";
import { usePermissions } from "@/hooks/use-iam.ts";
import ApplicationDetailDrawer from "./_components/ApplicationDetailDrawer.tsx";

const STAGES = [
  "draft", "customer_registered", "documents_pending", "documents_received",
  "credit_review", "credit_approved", "operations_review", "legal_review",
  "technical_review", "login_ready", "logged_in", "query_raised", "query_resolved",
  "under_lender_credit", "sanctioned", "sanction_accepted", "documentation_pending",
  "documentation_complete", "disbursement_initiated", "partially_disbursed",
  "fully_disbursed", "commission_processed", "customer_handover", "closed",
  "rejected", "cancelled", "on_hold",
];

const ALL = "__all__";

export default function ApplicationsPage() {
  useRealtime("applications");

  const [filters, setFilters] = useState<{
    stage: string; productId: string; lenderId: string; branchId: string;
    dateFrom: string; dateTo: string; amountMin: string; amountMax: string;
  }>({ stage: "", productId: "", lenderId: "", branchId: "", dateFrom: "", dateTo: "", amountMin: "", amountMax: "" });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const navigate = useNavigate();
  const perms = usePermissions();
  const canCreate = perms.can("applications", "create");

  // "Open the application" from the New Application form lands here with ?open=<id>.
  const [params, setParams] = useSearchParams();
  const openParam = params.get("open");
  useEffect(() => {
    if (!openParam) return;
    setSelectedId(openParam);
    params.delete("open");
    setParams(params, { replace: true });
  }, [openParam]); // eslint-disable-line react-hooks/exhaustive-deps

  const queryFilters: ApplicationFilters = {
    stage: filters.stage || undefined,
    productId: filters.productId || undefined,
    lenderId: filters.lenderId || undefined,
    branchId: filters.branchId || undefined,
    dateFrom: filters.dateFrom || undefined,
    dateTo: filters.dateTo ? `${filters.dateTo}T23:59:59` : undefined,
    amountMin: filters.amountMin ? Number(filters.amountMin) : undefined,
    amountMax: filters.amountMax ? Number(filters.amountMax) : undefined,
  };

  const applications = useApplicationsList(queryFilters);
  const products = useProducts();
  const lenders = useLenderOptions();
  const branches = useBranches();

  const hasActiveFilters = Object.values(filters).some(Boolean);
  const clearFilters = () => setFilters({ stage: "", productId: "", lenderId: "", branchId: "", dateFrom: "", dateTo: "", amountMin: "", amountMax: "" });

  const columns: Column<ApplicationListRow>[] = [
    {
      id: "application_number",
      header: "Application",
      sortable: true,
      value: (r) => r.application_number,
      cell: (r) => (
        <div>
          <p className="font-medium font-mono">{r.application_number}</p>
          <p className="text-xs text-muted-foreground">{r.customer_name}</p>
        </div>
      ),
    },
    {
      id: "product_name",
      header: "Product",
      sortable: true,
      value: (r) => r.product_name,
      cell: (r) => <Cell value={r.product_name} />,
    },
    {
      id: "requested_amount",
      header: "Requested",
      sortable: true,
      align: "right",
      value: (r) => r.requested_amount,
      cell: (r) => <Cell value={formatCurrency(r.requested_amount)} />,
    },
    {
      id: "lender_name",
      header: "Lender",
      sortable: true,
      hideOnMobile: true,
      value: (r) => r.lender_name,
      cell: (r) => <Cell value={r.lender_name} />,
    },
    {
      id: "stage",
      header: "Stage",
      sortable: true,
      value: (r) => r.stage,
      cell: (r) => <StatusChip status={r.stage} size="sm" />,
    },
    {
      id: "assigned_to_name",
      header: "Owner",
      sortable: true,
      hideOnMobile: true,
      value: (r) => r.assigned_to_name,
      cell: (r) => <Cell value={r.assigned_to_name} />,
    },
    {
      id: "branch_name",
      header: "Branch",
      sortable: true,
      hideOnMobile: true,
      value: (r) => r.branch_name,
      cell: (r) => <Cell value={r.branch_name} />,
    },
    {
      id: "created_at",
      header: "Created",
      sortable: true,
      value: (r) => r.created_at,
      cell: (r) => <Cell value={new Date(r.created_at).toLocaleDateString("en-IN")} />,
    },
  ];

  const d = applications.data ?? [];
  const totalRequested = d.reduce((a, r) => a + r.requested_amount, 0);
  const activeCount = d.filter((r) => !["closed", "rejected", "cancelled"].includes(r.stage)).length;
  const sanctionedCount = d.filter((r) => r.status_group === "disbursement" || r.status_group === "closure").length;

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Applications"
        subtitle="Every loan file, as the central transaction object — from draft through disbursement."
        icon={Layers}
        iconColor="oklch(0.42 0.15 250)"
        actions={canCreate ? (
          <Button size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => navigate("/applications/new")}>
            <FilePlus className="size-3.5" /> New Application
          </Button>
        ) : undefined}
      />

      {applications.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Visible to you" value={d.length} tone="info" />
          <StatCard label="In progress" value={activeCount} tone="progress" />
          <StatCard label="Sanctioned+" value={sanctionedCount} tone="success" />
          <StatCard label="Total requested" value={formatCurrency(totalRequested)} tone="neutral" />
        </div>
      )}

      <div className="rounded-2xl border bg-card p-4 elevation-1">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <div className="space-y-1">
            <Label className="text-xs">Stage</Label>
            <Select value={filters.stage || ALL} onValueChange={(v) => setFilters({ ...filters, stage: v === ALL ? "" : v })}>
              <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="All stages" /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All stages</SelectItem>
                {STAGES.map((s) => <SelectItem key={s} value={s}>{s.replace(/_/g, " ")}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Product</Label>
            <Select value={filters.productId || ALL} onValueChange={(v) => setFilters({ ...filters, productId: v === ALL ? "" : v })}>
              <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="All products" /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All products</SelectItem>
                {(products.data ?? []).map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Lender</Label>
            <Select value={filters.lenderId || ALL} onValueChange={(v) => setFilters({ ...filters, lenderId: v === ALL ? "" : v })}>
              <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="All lenders" /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All lenders</SelectItem>
                {(lenders.data ?? []).map((l) => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Branch</Label>
            <Select value={filters.branchId || ALL} onValueChange={(v) => setFilters({ ...filters, branchId: v === ALL ? "" : v })}>
              <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="All branches" /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All branches</SelectItem>
                {(branches.data ?? []).map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Created from</Label>
            <Input type="date" value={filters.dateFrom} onChange={(e) => setFilters({ ...filters, dateFrom: e.target.value })} className="h-9 text-sm" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Created to</Label>
            <Input type="date" value={filters.dateTo} onChange={(e) => setFilters({ ...filters, dateTo: e.target.value })} className="h-9 text-sm" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Min amount</Label>
            <Input type="number" min="0" value={filters.amountMin} onChange={(e) => setFilters({ ...filters, amountMin: e.target.value })} placeholder="₹0" className="h-9 text-sm" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Max amount</Label>
            <Input type="number" min="0" value={filters.amountMax} onChange={(e) => setFilters({ ...filters, amountMax: e.target.value })} placeholder="No limit" className="h-9 text-sm" />
          </div>
        </div>
        {hasActiveFilters && (
          <Button variant="ghost" size="sm" className="mt-3 gap-1.5 text-xs cursor-pointer" onClick={clearFilters}>
            <X className="w-3.5 h-3.5" /> Clear filters
          </Button>
        )}
      </div>

      <DataTable
        data={applications.data}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={applications.isLoading}
        error={applications.error as Error | null}
        onRetry={() => void applications.refetch()}
        caption="Applications"
        searchPlaceholder="Search by application number, customer, owner…"
        exportFileName="applications"
        onRowClick={(row) => setSelectedId(row.id)}
        emptyState={<PresetEmptyState preset="search" />}
      />

      <ApplicationDetailDrawer applicationId={selectedId} onClose={() => setSelectedId(null)} />
    </div>
  );
}
