import { useState } from "react";
import { CheckCircle2, Loader2, Send, Undo2, UserPlus, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useAuthContext, usePermissions } from "@/hooks/use-iam.ts";
import {
  REASON_LABEL, ROLE_LABEL, useCancelRequest, useCandidates, useDecideRequest, useHrEvents, useRequest,
  useSubmitRequest, waitingAt, type ManpowerRequest,
} from "@/data/hr-recruitment.ts";
import { KeyValue } from "@/pages/onboarding/application/_components/shared.tsx";
import { Box, CandidateChip, Remarks, RequestChip, Timeline, useOk } from "./hr-ui.tsx";
import CandidateFormDialog from "./CandidateFormDialog.tsx";

export default function RequestSheet({ id, onClose, onOpenCandidate }: { id: string | null; onClose: () => void; onOpenCandidate: (id: string) => void }) {
  const q = useRequest(id ?? undefined);
  return (
    <Sheet open={!!id} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="center" className="sm:max-w-2xl">
        {!q.data ? (
          <div className="space-y-3 p-6"><SheetHeader className="p-0"><SheetTitle>Manpower request</SheetTitle><SheetDescription>Loading…</SheetDescription></SheetHeader><Skeleton className="h-40 w-full" /></div>
        ) : <Detail req={q.data} onOpenCandidate={onOpenCandidate} />}
      </SheetContent>
    </Sheet>
  );
}

function Detail({ req, onOpenCandidate }: { req: ManpowerRequest; onOpenCandidate: (id: string) => void }) {
  const events = useHrEvents("request", req.id);
  const cands = useCandidates(undefined, req.id);
  const [regOpen, setRegOpen] = useState(false);
  const p = usePermissions();
  const open = req.status === "approved" && (!req.vacancy_expires_on || req.vacancy_expires_on >= new Date().toISOString().slice(0, 10))
    && req.positions_filled < (req.approved_headcount ?? req.headcount);
  const canRegister = open && (p.isSuperAdmin || p.can("hr_recruit", "create") || p.can("hr_recruit", "edit"));

  return (
    <div className="flex flex-col">
      <SheetHeader className="space-y-2 border-b p-5 pr-12">
        <div className="flex flex-wrap items-center gap-2"><SheetTitle className="text-lg">{ROLE_LABEL[req.role_type]}</SheetTitle><RequestChip status={req.status} size="md" /></div>
        <SheetDescription><span className="font-mono">{req.request_code}</span> · {req.org_units?.name} · requested by {req.users?.full_name}</SheetDescription>
      </SheetHeader>
      <div className="p-5">
        <Tabs defaultValue="action">
          <TabsList><TabsTrigger value="action">Action</TabsTrigger><TabsTrigger value="details">Details</TabsTrigger><TabsTrigger value="candidates">Candidates ({cands.data?.length ?? 0})</TabsTrigger><TabsTrigger value="timeline">Timeline</TabsTrigger></TabsList>

          <TabsContent value="action" className="mt-4 space-y-4">
            <Decision req={req} />
            {canRegister && (
              <Box title="Authorised vacancy" hint={`${(req.approved_headcount ?? req.headcount) - req.positions_filled} position(s) open${req.vacancy_expires_on ? ` until ${new Date(req.vacancy_expires_on).toLocaleDateString("en-IN", { dateStyle: "medium" })}` : ""}.`}>
                <Button size="sm" onClick={() => setRegOpen(true)}><UserPlus className="size-4" aria-hidden="true" /> Register a candidate</Button>
              </Box>
            )}
            {req.status === "filled" && <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">All authorised positions are filled — this request is closed.</p>}
          </TabsContent>

          <TabsContent value="details" className="mt-4">
            <dl className="grid gap-4 rounded-xl border p-4 sm:grid-cols-2">
              <KeyValue label="Role" value={ROLE_LABEL[req.role_type]} />
              <KeyValue label="Requested / approved headcount" value={`${req.headcount}${req.approved_headcount != null ? ` / ${req.approved_headcount}` : ""}`} />
              <KeyValue label="Reason" value={REASON_LABEL[req.reason]} />
              <KeyValue label="Employment type" value={req.employment_type.replace(/_/g, " ")} />
              <KeyValue label="Proposed joining" value={req.proposed_joining_date} />
              <KeyValue label="Proposed compensation" value={req.proposed_compensation} />
              <KeyValue label="Approved compensation" value={req.approved_compensation} />
              <KeyValue label="Vacancy valid until" value={req.vacancy_expires_on} />
              <div className="sm:col-span-2"><KeyValue label="Business justification" value={req.justification} /></div>
              {req.last_remarks && <div className="sm:col-span-2"><KeyValue label="Latest remarks" value={req.last_remarks} /></div>}
            </dl>
          </TabsContent>

          <TabsContent value="candidates" className="mt-4">
            <ul className="space-y-2">
              {(cands.data ?? []).map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => onOpenCandidate(c.id)} className="flex w-full items-center justify-between gap-2 rounded-xl border p-3 text-left hover:bg-muted/50">
                    <span><span className="block text-sm font-medium">{c.full_name}</span><span className="font-mono text-xs text-muted-foreground">{c.candidate_code}</span></span>
                    <CandidateChip status={c.status} />
                  </button>
                </li>
              ))}
              {!(cands.data ?? []).length && <li className="text-sm text-muted-foreground">No candidates registered yet.</li>}
            </ul>
          </TabsContent>

          <TabsContent value="timeline" className="mt-4"><Timeline events={events.data} /></TabsContent>
        </Tabs>
      </div>
      <CandidateFormDialog open={regOpen} onClose={() => setRegOpen(false)} requestId={req.id} />
    </div>
  );
}

function Decision({ req }: { req: ManpowerRequest }) {
  const p = usePermissions();
  const ctx = useAuthContext();
  const roles = ctx?.roles.map((r) => r.code) ?? [];
  const decide = useDecideRequest();
  const submit = useSubmitRequest();
  const cancel = useCancelRequest();
  const ok = useOk();
  const [remarks, setRemarks] = useState("");
  const [hc, setHc] = useState(String(req.headcount));
  const [comp, setComp] = useState(req.proposed_compensation ?? "");
  const [exp, setExp] = useState("");

  const isMine = ctx?.user.id === req.requested_by;
  const canDecide =
    (req.status === "under_rsm_review" && (p.isSuperAdmin || roles.includes("rsm"))) ||
    (req.status === "under_nsm_review" && (p.isSuperAdmin || roles.includes("nsm"))) ||
    (req.status === "pending_head_office" && (p.isSuperAdmin || p.can("hr_recruit", "approve")));
  const isHo = req.status === "pending_head_office";

  const run = (decision: string) => {
    if (!remarks.trim()) { toast.error("Remarks are required for every decision"); return; }
    decide.mutate({ id: req.id, decision, remarks, headcount: decision === "approve" ? Number(hc) : undefined, compensation: decision === "approve" ? comp : undefined, expires: decision === "approve" ? exp : undefined }, ok("Decision recorded", () => setRemarks("")));
  };

  const blocks: React.ReactNode[] = [];
  if (canDecide) {
    blocks.push(
      <Box key="dec" title={isHo ? "Head Office decision" : `Your review (${req.status === "under_rsm_review" ? "RSM" : "NSM"})`}
        hint={isHo ? "Authorise the position, headcount, compensation and how long the vacancy stays open." : "Check the branch's need, workload and the proposed pay against approved limits, then recommend, return or reject."}>
        {isHo && (
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5"><Label htmlFor="d-hc">Approved headcount</Label><Input id="d-hc" type="number" min={1} max={req.headcount} value={hc} onChange={(e) => setHc(e.target.value)} /></div>
            <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="d-comp">Approved compensation</Label><Input id="d-comp" value={comp} onChange={(e) => setComp(e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="d-exp">Vacancy valid until</Label><Input id="d-exp" type="date" value={exp} onChange={(e) => setExp(e.target.value)} /></div>
          </div>
        )}
        <Remarks id="d-rem" value={remarks} onChange={setRemarks} />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={decide.isPending} onClick={() => run(isHo ? "approve" : "recommend")}>
            {decide.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="size-4" aria-hidden="true" />} {isHo ? "Approve & authorise recruitment" : "Recommend"}
          </Button>
          <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => run("return")}><Undo2 className="size-4" aria-hidden="true" /> Return for correction</Button>
          <Button size="sm" variant="destructive" disabled={decide.isPending} onClick={() => run("reject")}><XCircle className="size-4" aria-hidden="true" /> Reject</Button>
        </div>
      </Box>,
    );
  }
  if (isMine && ["draft", "returned"].includes(req.status)) {
    blocks.push(
      <Box key="sub" title={req.status === "returned" ? "Returned for correction" : "Draft"} hint={req.last_remarks ?? undefined}>
        <Button size="sm" disabled={submit.isPending} onClick={() => submit.mutate({ id: req.id }, {
          onSuccess: () => void waitingAt("hr_manpower_requests", req.id).then((where) => toast.success("Request submitted", { description: where })),
          onError: ok("").onError,
        })}><Send className="size-4" aria-hidden="true" /> Submit</Button>
      </Box>,
    );
  }
  if ((isMine || p.can("hr_recruit", "approve")) && !["cancelled", "filled", "rejected"].includes(req.status)) {
    blocks.push(
      <div key="cancel" className="flex justify-end">
        <Button size="sm" variant="ghost" className="text-muted-foreground" disabled={cancel.isPending} onClick={() => cancel.mutate({ id: req.id, reason: "Cancelled by requester" }, ok("Request cancelled"))}>Cancel this request</Button>
      </div>,
    );
  }
  if (!blocks.length) {
    return <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">{["approved", "filled", "rejected", "cancelled"].includes(req.status) ? "No further action on this request." : "Waiting for the next reviewer."}</p>;
  }
  return <div className="space-y-4">{blocks}</div>;
}
