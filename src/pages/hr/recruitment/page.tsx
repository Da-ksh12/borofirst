/**
 * Recruitment — manpower approval and candidate-to-employee onboarding.
 *
 * Two connected lists on one page. "Requests" is the manpower approval chain
 * (BSM → RSM → NSM → Head Office); "Candidates" is the hiring pipeline that can
 * only exist against an approved vacancy. What each person can DO is decided
 * stage by stage in the side panels; what they can SEE is decided by RLS
 * (a branch manager sees their branch, an RSM their region, HR everything).
 */
import { useState } from "react";
import { Briefcase, Plus } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, type Column } from "@/components/ui/data-table.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { Button } from "@/components/ui/button.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { usePermissions } from "@/hooks/use-iam.ts";
import { useRealtime } from "@/realtime/hooks.ts";
import {
  ROLE_LABEL, useCandidates, useHrDashboard, useManpowerRequests, type Candidate, type ManpowerRequest,
} from "@/data/hr-recruitment.ts";
import { CandidateChip, RequestChip } from "./_components/hr-ui.tsx";
import NewRequestDialog from "./_components/NewRequestDialog.tsx";
import RequestSheet from "./_components/RequestSheet.tsx";
import CandidateSheet from "./_components/CandidateSheet.tsx";

const REQ_SCOPES = [
  { id: "all", label: "All" }, { id: "under_rsm_review", label: "RSM review" }, { id: "under_nsm_review", label: "NSM review" },
  { id: "pending_head_office", label: "Head Office" }, { id: "approved", label: "Approved" }, { id: "returned", label: "Returned" },
  { id: "filled", label: "Filled" }, { id: "rejected", label: "Rejected" },
];
const CAND_SCOPES = [
  { id: "all", label: "All" }, { id: "applied", label: "Applied" }, { id: "interview_scheduled", label: "Interviews" },
  { id: "shortlisted", label: "Shortlisted" }, { id: "selection_head_office", label: "Selection" }, { id: "verification", label: "Verification" },
  { id: "offer_sent", label: "Offer sent" }, { id: "joining", label: "Joining" }, { id: "ready_for_login", label: "Activation" }, { id: "active", label: "Active" },
];

export default function RecruitmentPage() {
  useRealtime("hrRecruitment");
  const p = usePermissions();
  const dash = useHrDashboard();
  const [tab, setTab] = useState("requests");
  const [reqScope, setReqScope] = useState("all");
  const [candScope, setCandScope] = useState("all");
  const [newOpen, setNewOpen] = useState(false);
  const [reqId, setReqId] = useState<string | null>(null);
  const [candId, setCandId] = useState<string | null>(null);
  const reqs = useManpowerRequests(reqScope);
  const cands = useCandidates(candScope);
  const d = dash.data;

  const reqCols: Column<ManpowerRequest>[] = [
    { id: "code", header: "Request", sortable: true, value: (r) => r.request_code, cell: (r) => <span className="font-mono text-xs">{r.request_code}</span> },
    { id: "branch", header: "Branch", sortable: true, value: (r) => r.org_units?.name ?? null, cell: (r) => <span className="text-sm">{r.org_units?.name ?? "—"}</span> },
    { id: "role", header: "Role", sortable: true, value: (r) => r.role_type, cell: (r) => <span className="text-sm">{ROLE_LABEL[r.role_type]}</span> },
    { id: "hc", header: "Headcount", hideOnMobile: true, value: (r) => r.headcount, cell: (r) => <span className="tabular-nums text-sm">{r.positions_filled}/{r.approved_headcount ?? r.headcount}</span> },
    { id: "by", header: "Requested by", hideOnMobile: true, value: (r) => r.users?.full_name ?? null, cell: (r) => <span className="text-sm">{r.users?.full_name ?? "—"}</span> },
    { id: "status", header: "Status", sortable: true, value: (r) => r.status, cell: (r) => <RequestChip status={r.status} /> },
  ];
  const candCols: Column<Candidate>[] = [
    { id: "name", header: "Candidate", sortable: true, value: (c) => c.full_name, cell: (c) => (<div><p className="font-medium">{c.full_name}</p><p className="font-mono text-xs text-muted-foreground">{c.candidate_code}</p></div>) },
    { id: "role", header: "Role / branch", hideOnMobile: true, value: (c) => c.hr_manpower_requests?.role_type ?? null, cell: (c) => (<div className="text-sm"><p>{ROLE_LABEL[c.hr_manpower_requests?.role_type ?? ""]}</p><p className="text-xs text-muted-foreground">{c.hr_manpower_requests?.org_units?.name}</p></div>) },
    { id: "phone", header: "Mobile", hideOnMobile: true, value: (c) => c.phone, cell: (c) => <span className="text-sm">{c.phone}</span> },
    { id: "emp", header: "Employee ID", hideOnMobile: true, value: (c) => c.employee_code, cell: (c) => <span className="font-mono text-xs">{c.employee_code ?? "—"}</span> },
    { id: "status", header: "Status", sortable: true, value: (c) => c.status, cell: (c) => <CandidateChip status={c.status} /> },
  ];

  const canRaise = p.isSuperAdmin || p.can("hr_recruit", "create");

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Recruitment"
        subtitle="Manpower requests, candidates, selection, verification, offers and activation."
        icon={Briefcase}
        iconColor="oklch(0.55 0.15 300)"
        actions={canRaise ? <Button size="sm" className="gap-1.5" onClick={() => setNewOpen(true)}><Plus className="size-4" aria-hidden="true" /> New manpower request</Button> : undefined}
      />

      {dash.isLoading ? <StatGridSkeleton /> : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Requests in approval" value={d?.requests_open ?? 0} tone="warning" />
          <StatCard label="Open vacancies" value={d?.vacancies_open ?? 0} tone="info" />
          <StatCard label="Candidates in pipeline" value={d?.in_pipeline ?? 0} tone="progress" />
          <StatCard label="Active hires" value={d?.active ?? 0} tone="success" />
        </div>
      )}
      {!!d && <p className="text-sm text-muted-foreground">{d.selections_pending} selection(s) awaiting approval · {d.in_verification} in verification / offer · {d.joining} joining or awaiting activation</p>}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList><TabsTrigger value="requests">Manpower requests</TabsTrigger><TabsTrigger value="candidates">Candidates</TabsTrigger></TabsList>
        <TabsContent value="requests" className="mt-4 space-y-4">
          <ScopeTabs scopes={REQ_SCOPES} value={reqScope} onChange={setReqScope} />
          <DataTable data={reqs.data} columns={reqCols} getRowId={(r) => r.id} isLoading={reqs.isLoading} error={reqs.error as Error | null}
            onRetry={() => void reqs.refetch()} caption="Manpower requests" searchPlaceholder="Search by code, branch or role…" exportFileName="manpower-requests"
            onRowClick={(r) => setReqId(r.id)}
            emptyState={<div className="py-12 text-center text-sm text-muted-foreground">{reqScope === "all" ? (canRaise ? "No requests yet — raise one with “New manpower request”." : "No manpower requests to show.") : "Nothing at this stage."}</div>} />
        </TabsContent>
        <TabsContent value="candidates" className="mt-4 space-y-4">
          <ScopeTabs scopes={CAND_SCOPES} value={candScope} onChange={setCandScope} />
          <DataTable data={cands.data} columns={candCols} getRowId={(c) => c.id} isLoading={cands.isLoading} error={cands.error as Error | null}
            onRetry={() => void cands.refetch()} caption="Candidates" searchPlaceholder="Search by name, code or mobile…" exportFileName="candidates"
            onRowClick={(c) => setCandId(c.id)}
            emptyState={<div className="py-12 text-center text-sm text-muted-foreground">Candidates appear here once they're registered against an approved vacancy (open a request to register one).</div>} />
        </TabsContent>
      </Tabs>

      <NewRequestDialog open={newOpen} onClose={() => setNewOpen(false)} />
      <RequestSheet id={reqId} onClose={() => setReqId(null)} onOpenCandidate={(id) => { setReqId(null); setTab("candidates"); setCandId(id); }} />
      <CandidateSheet id={candId} onClose={() => setCandId(null)} />
    </div>
  );
}
