/**
 * Partners — admin management, not the onboarding form.
 *
 * `/partners` used to redirect to `UsersPage`. Built here for real: list,
 * search, filter by status, and the one write action staff actually need
 * from this screen — approve a pending partner into `active`, or
 * suspend/reactivate one. See docs/RUNTIME_APPLICATION_AUDIT.md RC-2.
 */
import { useState } from "react";
import { Handshake, Check, Ban } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { Button } from "@/components/ui/button.tsx";
import { usePartners, usePartnerStats, useUpdatePartnerStatus, type Partner } from "@/data/partners.ts";
import { usePermissions } from "@/hooks/use-iam.ts";
import { toAppError } from "@/lib/errors.ts";
import { useRealtime } from "@/realtime/hooks.ts";

const SCOPES = [
  { id: "All", label: "All" },
  { id: "registered", label: "Registered" },
  { id: "kyc_pending", label: "KYC Pending" },
  { id: "agreement_pending", label: "Agreement Pending" },
  { id: "active", label: "Active" },
  { id: "suspended", label: "Suspended" },
];

function RowActions({ row }: { row: Partner }) {
  const update = useUpdatePartnerStatus();
  const perms = usePermissions();

  if (!perms.can("partners", "edit") && !perms.can("partners", "approve")) return null;

  const set = (status: string) =>
    update.mutate(
      { id: row.id, status },
      {
        onSuccess: () => toast.success(`Partner ${status}`),
        onError: (e) => toast.error("Could not update", { description: toAppError(e).message }),
      },
    );

  const canActivate =
    row.status !== "active" && row.status !== "blacklisted" && row.status !== "expired";
  const canSuspend = row.status === "active";

  return (
    <div className="flex gap-1">
      {canActivate && (
        <Button size="icon" variant="ghost" aria-label="Activate" onClick={() => set("active")}>
          <Check className="size-4 text-success" />
        </Button>
      )}
      {canSuspend && (
        <Button size="icon" variant="ghost" aria-label="Suspend" onClick={() => set("suspended")}>
          <Ban className="size-4 text-danger" />
        </Button>
      )}
    </div>
  );
}

export default function PartnersPage() {
  useRealtime("partners");
  const [scope, setScope] = useState("All");
  const list = usePartners(scope);
  const stats = usePartnerStats();

  const columns: Column<Partner>[] = [
    {
      id: "full_name",
      header: "Partner",
      sortable: true,
      value: (r) => r.full_name,
      cell: (r) => (
        <div>
          <p className="font-medium">{r.full_name}</p>
          {r.business_name && <p className="text-xs text-muted-foreground">{r.business_name}</p>}
        </div>
      ),
    },
    {
      id: "partner_code",
      header: "Code",
      hideOnMobile: true,
      value: (r) => r.partner_code,
      cell: (r) => <span className="font-mono text-xs">{r.partner_code}</span>,
    },
    {
      id: "category_name",
      header: "Category",
      hideOnMobile: true,
      value: (r) => r.category_name,
      cell: (r) => <Cell value={r.category_name} />,
    },
    {
      id: "tier",
      header: "Tier",
      sortable: true,
      value: (r) => r.tier,
      cell: (r) => <StatusChip status={r.tier} size="sm" hideDot />,
    },
    {
      id: "rm_name",
      header: "RM",
      hideOnMobile: true,
      value: (r) => r.rm_name,
      cell: (r) => <Cell value={r.rm_name} />,
    },
    {
      id: "phone",
      header: "Contact",
      value: (r) => r.phone,
      cell: (r) => (
        <div className="text-xs">
          <p>{r.phone}</p>
          {r.email && <p className="text-muted-foreground">{r.email}</p>}
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      sortable: true,
      value: (r) => r.status,
      cell: (r) => <StatusChip status={r.status} size="sm" />,
    },
  ];

  const s = stats.data;

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Partners"
        subtitle="Manage DSA, connector and channel partner accounts."
        icon={Handshake}
        iconColor="oklch(0.65 0.14 65)"
      />

      {stats.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Total Partners" value={s?.total ?? 0} tone="info" />
          <StatCard label="Active" value={s?.active ?? 0} tone="success" />
          <StatCard label="Pending" value={s?.pending ?? 0} tone="warning" />
          <StatCard label="Suspended" value={s?.suspended ?? 0} tone="danger" />
        </div>
      )}

      <ScopeTabs scopes={SCOPES} value={scope} onChange={setScope} />

      <DataTable
        data={list.data}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={list.isLoading}
        error={list.error as Error | null}
        onRetry={() => void list.refetch()}
        caption="Partners"
        searchPlaceholder="Search by name, business, code, phone or email…"
        exportFileName="partners"
        rowActions={(row) => <RowActions row={row} />}
        emptyState={<PresetEmptyState preset="partners" filtered={scope !== "All"} />}
      />
    </div>
  );
}
