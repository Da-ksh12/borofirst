/**
 * Partner onboarding — staff console.
 *
 * One queue for every person moving through partner onboarding (branch-team
 * NSM/ZSM/RSM/BSM partners and channel partners). What a person can DO from
 * here depends on their role — see ActionPanel — but what they can SEE is set
 * by row level security: Admin and Head Office see everything, a reviewing
 * partner sees the applications routed to them or that they have acted on.
 */
import { useState } from "react";
import { ClipboardCheck, Settings2 } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, type Column } from "@/components/ui/data-table.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { Button } from "@/components/ui/button.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { usePermissions } from "@/hooks/use-iam.ts";
import { useRealtime } from "@/realtime/hooks.ts";
import {
  PARTNER_TYPE_LABEL, REVIEWER_LABEL, useOnboardingDashboard, useOnboardingList, type OnboardingApp,
} from "@/data/onboarding.ts";
import { StageChip } from "@/pages/onboarding/application/_components/shared.tsx";
import AppDetailSheet from "./_components/AppDetailSheet.tsx";
import FeeSettingsDialog from "./_components/FeeSettingsDialog.tsx";

const SCOPES = [
  { id: "all", label: "All" },
  { id: "fee", label: "Fee" },
  { id: "document_verification", label: "Documents" },
  { id: "background_verification", label: "Background" },
  { id: "higher_review", label: "Partner review" },
  { id: "admin_review", label: "Admin review" },
  { id: "final_approval", label: "Head Office" },
  { id: "agreement", label: "Agreement" },
  { id: "joining", label: "Joining" },
  { id: "active", label: "Active" },
  { id: "rejected", label: "Rejected" },
];

function daysSince(iso: string) {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
}

export default function PartnerOnboardingPage() {
  useRealtime("onboarding");
  const [scope, setScope] = useState("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [feeOpen, setFeeOpen] = useState(false);
  const list = useOnboardingList(scope);
  const dash = useOnboardingDashboard();
  const p = usePermissions();
  const d = dash.data;

  const columns: Column<OnboardingApp>[] = [
    {
      id: "full_name", header: "Applicant", sortable: true, value: (r) => r.full_name,
      cell: (r) => (
        <div>
          <p className="font-medium">{r.full_name}</p>
          <p className="font-mono text-xs text-muted-foreground">{r.registration_id}</p>
        </div>
      ),
    },
    {
      id: "partner_type", header: "Type", sortable: true, value: (r) => r.partner_type,
      cell: (r) => <span className="text-sm">{PARTNER_TYPE_LABEL[r.partner_type] ?? r.partner_type}</span>,
    },
    {
      id: "location", header: "Location", hideOnMobile: true, value: (r) => `${r.city ?? ""} ${r.state ?? ""}`,
      cell: (r) => <span className="text-sm">{[r.city, r.state].filter(Boolean).join(", ") || "—"}</span>,
    },
    {
      id: "stage", header: "Stage", sortable: true, value: (r) => r.stage,
      cell: (r) => <StageChip app={r} size="sm" />,
    },
    {
      id: "reviewer", header: "Reviewer", hideOnMobile: true, value: (r) => r.higher_reviewer_role,
      cell: (r) => <span className="text-sm">{REVIEWER_LABEL[r.higher_reviewer_role ?? ""] ?? "—"}</span>,
    },
    {
      id: "pending", header: "Days pending", sortable: true, hideOnMobile: true,
      value: (r) => daysSince(r.updated_at),
      cell: (r) => (["active", "rejected", "withdrawn"].includes(r.stage) ? <span className="text-muted-foreground">—</span> : <span className="tabular-nums">{daysSince(r.updated_at)}d</span>),
    },
    {
      id: "flags", header: "Flags", hideOnMobile: true, value: (r) => (r.has_adverse_finding ? "adverse" : r.duplicate_flag ? "duplicate" : ""),
      cell: (r) => (
        <div className="flex gap-1 text-[11px]">
          {r.has_adverse_finding && <span className="rounded-full bg-danger-bg px-2 py-0.5 text-danger-fg">Adverse</span>}
          {r.duplicate_flag && <span className="rounded-full bg-warning-bg px-2 py-0.5 text-warning-fg">Duplicate?</span>}
        </div>
      ),
    },
  ];

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Partner onboarding"
        subtitle="Verify, review, approve and activate branch-team and channel partners."
        icon={ClipboardCheck}
        iconColor="oklch(0.55 0.15 160)"
        actions={
          (p.isSuperAdmin || p.can("onboarding", "configure")) ? (
            <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setFeeOpen(true)}>
              <Settings2 className="size-4" aria-hidden="true" /> Application fee settings
            </Button>
          ) : undefined
        }
      />

      {dash.isLoading ? <StatGridSkeleton /> : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Total applications" value={d?.total ?? 0} tone="info" />
          <StatCard label="Reviews & approvals pending" value={d?.pending_reviews ?? 0} tone="warning" />
          <StatCard label="Agreements & joining" value={d?.pending_agreements ?? 0} tone="progress" />
          <StatCard label="Active partners" value={d?.active ?? 0} tone="success" />
        </div>
      )}
      {!!d && (d.clarification > 0 || d.on_hold > 0 || d.in_verification > 0) && (
        <p className="text-sm text-muted-foreground">
          {d.in_verification} in verification · {d.clarification} awaiting applicant clarification · {d.on_hold} on hold · {d.rejected} rejected
        </p>
      )}

      <ScopeTabs scopes={SCOPES} value={scope} onChange={setScope} />

      <DataTable
        data={list.data}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={list.isLoading}
        error={list.error as Error | null}
        onRetry={() => void list.refetch()}
        caption="Partner onboarding applications"
        searchPlaceholder="Search by name, registration ID, type or city…"
        exportFileName="partner-onboarding"
        onRowClick={(r) => setOpenId(r.id)}
        emptyState={
          <div className="py-12 text-center text-sm text-muted-foreground">
            {scope === "all" ? "No onboarding applications yet. They appear here when someone registers as a partner." : "Nothing at this stage right now."}
          </div>
        }
      />

      <AppDetailSheet id={openId} onClose={() => setOpenId(null)} />
      <FeeSettingsDialog open={feeOpen} onClose={() => setFeeOpen(false)} />
    </div>
  );
}
