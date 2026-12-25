/**
 * Partners — admin management, not the onboarding form.
 *
 * `/partners` used to redirect to `UsersPage`. Built here for real: list,
 * search, filter by status, and the one write action staff actually need
 * from this screen — approve a pending partner into `active`, or
 * suspend/reactivate one. See docs/RUNTIME_APPLICATION_AUDIT.md RC-2.
 */
import { useNavigate } from "react-router-dom";
import { useState } from "react";
import { Handshake, Check, Ban, UserPlus, Mail } from "lucide-react";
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
import { useResendInvite } from "@/data/users.ts";
import { usePermissions } from "@/hooks/use-iam.ts";
import { toAppError } from "@/lib/errors.ts";
import { useRealtime } from "@/realtime/hooks.ts";
import PartnerProfileDialog from "./_components/PartnerProfileDialog.tsx";

import DeleteRecordButton from "@/components/DeleteRecordButton.tsx";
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
  const resendInvite = useResendInvite();
  const perms = usePermissions();

  const canDelete = perms.allow("partners.delete", false) && perms.wired;
  if (!perms.can("partners", "edit") && !perms.can("partners", "approve") && !perms.can("partners", "create") && !canDelete) {
    return null;
  }

  const set = (status: string) =>
    update.mutate(
      { id: row.id, status },
      {
        onSuccess: () => toast.success(`Partner ${status}`),
        onError: (e) => toast.error("Could not update", { description: toAppError(e).message }),
      },
    );

  const handleResend = () => {
    if (!row.user_id) return;
    resendInvite.mutate(row.user_id, {
      onSuccess: (result) => toast.success(`Invite re-sent to ${result.email}`),
      onError: (e) => toast.error("Could not resend invite", { description: toAppError(e).message }),
    });
  };

  const canActivate =
    row.status !== "active" && row.status !== "blacklisted" && row.status !== "expired";
  const canSuspend = row.status === "active";
  // Not yet activated, i.e. the invite either was never used or was burned
  // (a token used twice fails "invalid or expired" — confirmed live — most
  // often an email security scanner pre-fetching the single-use link before
  // the recipient's real click). The backend still verifies the underlying
  // account is genuinely pending before resending, so showing this a little
  // liberally (e.g. for a suspended partner) just surfaces a clear "already
  // activated" error rather than silently doing the wrong thing.
  const canResendInvite = canActivate && row.status !== "suspended" && perms.can("partners", "create");

  return (
    <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
      {canResendInvite && (
        <Button
          size="icon"
          variant="ghost"
          aria-label="Resend invite"
          title="Resend activation invite"
          disabled={resendInvite.isPending}
          onClick={handleResend}
        >
          <Mail className="size-4 text-muted-foreground" />
        </Button>
      )}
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
      {canDelete && <DeleteRecordButton table="partners" id={row.id} what="this partner" className="h-8 px-2 text-xs" />}
    </div>
  );
}

export default function PartnersPage() {
  useRealtime("partners");
  const [scope, setScope] = useState("All");
  const navigate = useNavigate();
  const [profileId, setProfileId] = useState<string | null>(null);
  const list = usePartners(scope);
  const stats = usePartnerStats();
  const perms = usePermissions();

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
        title="Channel Partners"
        subtitle="Channel partners only: DSAs, connectors, builders, CAs and referral partners. Click a partner to see everything about them, edit their details and documents, set their commission and approve them. Branch team partners (NSM, ZSM, RSM, BSM) are under Our Team Management."
        icon={Handshake}
        iconColor="oklch(0.65 0.14 65)"
        actions={
          perms.can("partners", "create") ? (
            <Button size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => navigate("/partners/new")}>
              <UserPlus className="w-3.5 h-3.5" /> Create Partner
            </Button>
          ) : undefined
        }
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

      <PartnerProfileDialog id={profileId} onClose={() => setProfileId(null)} />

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
        onRowClick={(r) => setProfileId(r.id)}
        rowActions={(row) => <RowActions row={row} />}
        emptyState={<PresetEmptyState preset="partners" filtered={scope !== "All"} />}
      />
    </div>
  );
}
