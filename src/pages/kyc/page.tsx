/**
 * KYC Verification (staff queue).
 *
 * Rebuilt from a fully static shell to `customer_kyc` — real RLS already in
 * production (`kyc.view` permission), never queried from any client before
 * this. See docs/RUNTIME_APPLICATION_AUDIT.md RC-4.
 */
import { useMemo, useState } from "react";
import { FileCheck } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { useKycQueue, useKycRejectionReasons, useSetKycStatus, type KycQueueRow } from "@/data/kyc.ts";
import { usePermissions } from "@/hooks/use-iam.ts";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Combobox } from "@/components/ui/combobox.tsx";
import { FormModal, FormFooter, Field } from "@/components/ui/form-modal.tsx";
import { notify } from "@/lib/toast.ts";

const SCOPES = [
  { id: "All", label: "All" },
  { id: "submitted", label: "Submitted" },
  { id: "under_review", label: "Under Review" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
];

export default function KycPage() {
  const [scope, setScope] = useState("All");
  const list = useKycQueue(scope);
  const perms = usePermissions();
  const setStatus = useSetKycStatus();
  const reasons = useKycRejectionReasons();
  const [rejecting, setRejecting] = useState<KycQueueRow | null>(null);
  const [reasonId, setReasonId] = useState("");
  const [notes, setNotes] = useState("");
  const canReview = perms.can("kyc", "edit");
  const canApprove = perms.allow("kyc.approve", "kyc.edit");
  const canReject = perms.allow("kyc.reject", "kyc.edit");
  const decide = (r: KycQueueRow, status: "under_review" | "approved", done: string) =>
    setStatus.mutate({ id: r.id, status }, { onSuccess: () => notify.success(done), onError: (e) => notify.error(e, "Could not update KYC") });

  const stats = useMemo(() => {
    const rows = list.data ?? [];
    return {
      pending: rows.filter((r) => r.status === "not_started" || r.status === "in_progress").length,
      underReview: rows.filter((r) => r.status === "submitted" || r.status === "under_review").length,
      approved: rows.filter((r) => r.status === "approved").length,
      failedExpired: rows.filter((r) => r.status === "rejected" || r.status === "expired").length,
    };
  }, [list.data]);

  const columns: Column<KycQueueRow>[] = [
    {
      id: "customer_name",
      header: "Customer",
      sortable: true,
      value: (r) => r.customer_name,
      cell: (r) => (
        <div>
          <p className="font-medium">{r.customer_name}</p>
          <p className="text-xs text-muted-foreground font-mono">{r.customer_code}</p>
        </div>
      ),
    },
    {
      id: "aadhaar_status",
      header: "Aadhaar",
      hideOnMobile: true,
      value: (r) => r.aadhaar_status,
      cell: (r) => <StatusChip status={r.aadhaar_status} size="sm" />,
    },
    {
      id: "pan_status",
      header: "PAN",
      hideOnMobile: true,
      value: (r) => r.pan_status,
      cell: (r) => <StatusChip status={r.pan_status} size="sm" />,
    },
    {
      id: "address_status",
      header: "Address",
      hideOnMobile: true,
      value: (r) => r.address_status,
      cell: (r) => <StatusChip status={r.address_status} size="sm" />,
    },
    {
      id: "created_at",
      header: "Submitted",
      sortable: true,
      value: (r) => r.created_at,
      cell: (r) => <span className="text-xs">{new Date(r.created_at).toLocaleDateString("en-IN", { dateStyle: "medium" })}</span>,
    },
    {
      id: "status",
      header: "Status",
      sortable: true,
      value: (r) => r.status,
      cell: (r) => <StatusChip status={r.status} size="sm" />,
    },
  ];

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="KYC Verification"
        subtitle="Manage customer Know Your Customer verification across all applications."
        icon={FileCheck}
        iconColor="oklch(0.54 0.15 155)"
      />

      {list.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Pending KYC" value={stats.pending} tone="warning" />
          <StatCard label="Under Review" value={stats.underReview} tone="progress" />
          <StatCard label="Approved" value={stats.approved} tone="success" />
          <StatCard label="Rejected/Expired" value={stats.failedExpired} tone="danger" />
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
        caption="KYC records"
        searchPlaceholder="Search KYC records by customer…"
        exportFileName="kyc-records"
        emptyState={<PresetEmptyState preset="queue" filtered={scope !== "All"} />}
        rowActions={(r) => {
          const open = r.status === "submitted" || r.status === "under_review" || r.status === "in_progress";
          if (!open || !(canReview || canApprove || canReject)) return null;
          return (
            <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
              {canReview && r.status === "submitted" && <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs cursor-pointer" disabled={setStatus.isPending} onClick={() => decide(r, "under_review", "KYC moved to review")}>Start review</Button>}
              {canApprove && <Button size="sm" className="h-7 px-2.5 text-xs cursor-pointer" disabled={setStatus.isPending} onClick={() => decide(r, "approved", "KYC approved")}>Approve</Button>}
              {canReject && <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs cursor-pointer text-danger hover:text-danger" disabled={setStatus.isPending} onClick={() => { setRejecting(r); setReasonId(""); setNotes(""); }}>Reject</Button>}
            </div>
          );
        }}
      />

      <FormModal open={!!rejecting} onClose={() => setRejecting(null)} size="sm" title="Reject KYC" subtitle={rejecting?.customer_name ?? ""}>
        <form className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5" onSubmit={(e) => {
          e.preventDefault();
          if (!rejecting || !reasonId) return;
          setStatus.mutate({ id: rejecting.id, status: "rejected", reasonId, notes: notes.trim() || undefined }, {
            onSuccess: () => { notify.success("KYC rejected"); setRejecting(null); },
            onError: (err) => notify.error(err, "Could not reject KYC"),
          });
        }}>
          <Field label="Reason" required>
            <Combobox options={(reasons.data ?? []).map((x) => ({ value: x.id, label: x.name }))} value={reasonId} onChange={setReasonId} loading={reasons.isLoading} searchPlaceholder="Search reasons…" emptyText="No reasons found." />
          </Field>
          <Field label="Notes">
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-20 text-sm" placeholder="What was wrong" />
          </Field>
          <FormFooter>
            <Button type="button" variant="outline" className="flex-1 cursor-pointer" onClick={() => setRejecting(null)}>Cancel</Button>
            <Button type="submit" className="flex-1 cursor-pointer" disabled={!reasonId || setStatus.isPending}>Reject KYC</Button>
          </FormFooter>
        </form>
      </FormModal>
    </div>
  );
}
