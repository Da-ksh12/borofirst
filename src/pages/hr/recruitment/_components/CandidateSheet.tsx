import { useState } from "react";
import { CalendarClock, CheckCircle2, Loader2, Pencil, Rocket, Send, Star, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { useAuthContext, usePermissions } from "@/hooks/use-iam.ts";
import { toAppError } from "@/lib/errors.ts";
import {
  JOINING_ITEMS, ROLE_LABEL, VERIFICATION_ITEMS, useCandidate, useCandidateSensitive, useCloseCandidate,
  useCompleteJoining, useDecideSelection, useHrEvents, useInterviews, useIssueOffer, useJoiningItem,
  useProbationReview, useRecommendSelection, useRecordInterview, useRespondOffer, useScheduleInterview,
  useScreenCandidate, useShortlist, useVerifyItem, type Candidate, type Interview, waitingAt
} from "@/data/hr-recruitment.ts";
import { FieldValue, KeyValue } from "@/pages/onboarding/application/_components/shared.tsx";
import { fieldHasValue } from "@/pages/onboarding/application/fields.ts";
import { EMPLOYEE_SECTIONS } from "../fields.ts";
import { Box, CandidateChip, Remarks, Timeline, useOk } from "./hr-ui.tsx";
import CandidateFormDialog from "./CandidateFormDialog.tsx";
import ActivationDialog from "./ActivationDialog.tsx";

export default function CandidateSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useCandidate(id ?? undefined);
  return (
    <Sheet open={!!id} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="center" className="sm:max-w-3xl">
        {!q.data ? (
          <div className="space-y-3 p-6"><SheetHeader className="p-0"><SheetTitle>Candidate</SheetTitle><SheetDescription>Loading…</SheetDescription></SheetHeader><Skeleton className="h-40 w-full" /></div>
        ) : <Detail c={q.data} />}
      </SheetContent>
    </Sheet>
  );
}

function Detail({ c }: { c: Candidate }) {
  const events = useHrEvents("candidate", c.id);
  const interviews = useInterviews(c.id);
  const p = usePermissions();
  const [editOpen, setEditOpen] = useState(false);
  const canEdit = !["active", "rejected", "withdrawn"].includes(c.status) && (p.isSuperAdmin || p.can("hr_recruit", "edit") || p.can("hr_recruit", "create"));
  const canSensitive = p.isSuperAdmin || p.can("hr_recruit", "edit");
  const sens = useCandidateSensitive(c.id, canSensitive);
  const done = ["active", "rejected", "withdrawn", "offer_declined"].includes(c.status);

  return (
    <div className="flex flex-col">
      <SheetHeader className="space-y-2 border-b p-5 pr-12">
        <div className="flex flex-wrap items-center gap-2"><SheetTitle className="text-lg">{c.full_name}</SheetTitle><CandidateChip status={c.status} size="md" /></div>
        <SheetDescription>
          <span className="font-mono">{c.candidate_code}</span> · {ROLE_LABEL[c.hr_manpower_requests?.role_type ?? ""]} · {c.hr_manpower_requests?.org_units?.name}
          {c.employee_code && <> · Employee ID <span className="font-mono font-semibold">{c.employee_code}</span></>}
        </SheetDescription>
      </SheetHeader>
      <div className="p-5">
        <Tabs defaultValue={done ? "details" : "action"}>
          <TabsList className="flex w-full overflow-x-auto sm:w-fit">
            <TabsTrigger value="action">Action</TabsTrigger><TabsTrigger value="details">Application</TabsTrigger>
            <TabsTrigger value="interviews">Interviews ({interviews.data?.length ?? 0})</TabsTrigger><TabsTrigger value="timeline">Timeline</TabsTrigger>
          </TabsList>

          <TabsContent value="action" className="mt-4 space-y-4"><Actions c={c} interviews={interviews.data ?? []} /></TabsContent>

          <TabsContent value="details" className="mt-4 space-y-5">
            <div className="flex justify-end">{canEdit && <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}><Pencil className="size-4" aria-hidden="true" /> Edit application form</Button>}</div>
            <dl className="grid gap-4 rounded-xl border p-4 sm:grid-cols-3">
              <KeyValue label="Mobile" value={c.phone} /><KeyValue label="Email" value={c.email} /><KeyValue label="Source" value={c.source} />
              <KeyValue label="Proposed pay" value={c.proposed_compensation} /><KeyValue label="Approved pay" value={c.approved_compensation} />
              <KeyValue label="Joining date" value={c.actual_joining_date ?? c.approved_joining_date} />
            </dl>
            {EMPLOYEE_SECTIONS.filter((s) => !s.sensitive).map((s) => {
              const rows = s.fields.filter((f) => f.type !== "checkbox" && fieldHasValue(f, c.form_data as Record<string, unknown>));
              if (!rows.length) return null;
              return (
                <section key={s.id}><h3 className="mb-2 text-sm font-semibold">{s.title}</h3>
                  <dl className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2">{rows.map((f) => <FieldValue key={f.key} field={f} values={c.form_data as Record<string, unknown>} />)}</dl>
                </section>
              );
            })}
            {canSensitive && Object.keys(sens.data ?? {}).length > 0 && (
              <section><h3 className="mb-2 text-sm font-semibold">Bank, family & insurance (restricted)</h3>
                <dl className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2">
                  {EMPLOYEE_SECTIONS.filter((s) => s.sensitive).flatMap((s) => s.fields).filter((f) => f.type !== "checkbox" && fieldHasValue(f, sens.data ?? {})).map((f) => (
                    <FieldValue key={f.key} field={f} values={sens.data ?? {}} mask={f.key === "bank_account" ? (val) => (val.length > 4 ? "•".repeat(val.length - 4) + val.slice(-4) : val) : undefined} />
                  ))}
                </dl>
              </section>
            )}
            {c.rejection_reason && <p className="rounded-xl border border-danger-border bg-danger-bg p-3 text-sm text-danger-fg">Closed: {c.rejection_reason}</p>}
          </TabsContent>

          <TabsContent value="interviews" className="mt-4"><InterviewList list={interviews.data ?? []} /></TabsContent>
          <TabsContent value="timeline" className="mt-4"><Timeline events={events.data} /></TabsContent>
        </Tabs>
      </div>
      <CandidateFormDialog open={editOpen} onClose={() => setEditOpen(false)} candidate={c} />
    </div>
  );
}

function InterviewList({ list }: { list: Interview[] }) {
  if (!list.length) return <p className="text-sm text-muted-foreground">No interviews yet.</p>;
  return (
    <ul className="space-y-2">
      {list.map((i) => (
        <li key={i.id} className="rounded-xl border p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-medium">Round {i.round_number} · {i.round_type}</p>
            {i.recommendation ? <StatusChip tone={i.recommendation === "select" ? "success" : i.recommendation === "reject" ? "danger" : "warning"} label={i.recommendation} size="sm" /> : <StatusChip tone="progress" label="Scheduled" size="sm" />}
          </div>
          <p className="text-xs text-muted-foreground">{i.interviewer_name ?? "Interviewer TBD"}{i.scheduled_at ? ` · ${new Date(i.scheduled_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}` : ""}</p>
          {i.rating && <p className="mt-1 flex items-center gap-1"><Star className="size-3.5 text-warning" aria-hidden="true" /> {i.rating}/5</p>}
          {i.feedback && <p className="mt-1 text-muted-foreground">{i.feedback}</p>}
          {i.concerns && <p className="mt-1 text-xs text-warning-fg">Concerns: {i.concerns}</p>}
        </li>
      ))}
    </ul>
  );
}

// ── Stage-aware actions ─────────────────────────────────────────────────────

function Actions({ c, interviews }: { c: Candidate; interviews: Interview[] }) {
  const p = usePermissions();
  const ctx = useAuthContext();
  const roles = ctx?.roles.map((r) => r.code) ?? [];
  const isHr = p.isSuperAdmin || p.can("hr_recruit", "edit");
  const isHo = p.isSuperAdmin || p.can("hr_recruit", "approve");
  const isAdmin = p.isSuperAdmin || p.can("hr_recruit", "assign");
  const isBranch = p.isSuperAdmin || p.can("hr_recruit", "create");
  const isRsm = p.isSuperAdmin || roles.includes("rsm");
  const isNsm = p.isSuperAdmin || roles.includes("nsm");
  const s = c.status;
  const blocks: React.ReactNode[] = [];

  if (["applied", "screening"].includes(s) && isHr) blocks.push(<ScreenBox key="scr" c={c} />);
  if (["screening", "interview_scheduled", "interview_completed"].includes(s) && isHr) blocks.push(<ScheduleBox key="sch" c={c} />);
  const pending = interviews.filter((i) => !i.conducted_at);
  if (s === "interview_scheduled" && pending.length) pending.forEach((i) => blocks.push(<RecordInterviewBox key={i.id} i={i} />));
  if (s === "interview_completed" && (isHr || isBranch)) blocks.push(<ShortlistBox key="sl" c={c} />);
  if (s === "shortlisted" && (isHr || isBranch)) blocks.push(<RecommendBox key="rec" c={c} />);
  if (s === "selection_rsm" && isRsm) blocks.push(<SelectionBox key="sel" c={c} stage="RSM" ho={false} />);
  if (s === "selection_nsm" && isNsm) blocks.push(<SelectionBox key="sel" c={c} stage="NSM" ho={false} />);
  if (s === "selection_head_office" && isHo) blocks.push(<SelectionBox key="sel" c={c} stage="Head Office" ho />);
  if (s === "verification" && isHr) blocks.push(<VerificationBox key="ver" c={c} />);
  if (s === "offer_pending" && isHr) blocks.push(<OfferBox key="off" c={c} />);
  if (s === "offer_sent" && isHr) blocks.push(<RespondBox key="rsp" c={c} />);
  if (s === "joining" && isHr) blocks.push(<JoiningBox key="jn" c={c} />);
  if (s === "ready_for_login" && isAdmin) blocks.push(<ActivateBox key="act" c={c} />);
  if (s === "active" && (isHr || isBranch)) blocks.push(<ProbationBox key="pr" c={c} />);
  if (!["active", "rejected", "withdrawn", "offer_declined"].includes(s) && isHr && ["verification", "offer_pending", "offer_sent", "joining", "shortlisted", "interview_completed"].includes(s)) {
    blocks.push(<CloseBox key="cl" c={c} />);
  }

  if (!blocks.length) {
    return <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
      {s === "active" ? "This employee is active." : ["rejected", "withdrawn", "offer_declined"].includes(s) ? "This candidate record is closed. The vacancy stays open for other candidates." : "Nothing for you to do at this stage."}
    </p>;
  }
  return <div className="space-y-4">{blocks}</div>;
}

function ScreenBox({ c }: { c: Candidate }) {
  const m = useScreenCandidate(); const ok = useOk(); const [r, setR] = useState("");
  return (
    <Box title="Screening" hint="Check the profile against the role. Proceeding opens interview scheduling.">
      <Remarks id="scr" value={r} onChange={setR} required={false} />
      <div className="flex gap-2">
        <Button size="sm" disabled={m.isPending} onClick={() => m.mutate({ id: c.id, outcome: "proceed", remarks: r }, ok("Moved to screening"))}><CheckCircle2 className="size-4" aria-hidden="true" /> Proceed</Button>
        <Button size="sm" variant="destructive" disabled={m.isPending || !r.trim()} onClick={() => m.mutate({ id: c.id, outcome: "reject", remarks: r }, ok("Candidate rejected"))}><XCircle className="size-4" aria-hidden="true" /> Reject</Button>
      </div>
    </Box>
  );
}

function ScheduleBox({ c }: { c: Candidate }) {
  const m = useScheduleInterview(); const ok = useOk();
  const [when, setWhen] = useState(""); const [type, setType] = useState("branch");
  return (
    <Box title="Schedule an interview">
      <div className="grid gap-3 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
        <div className="space-y-1.5"><Label htmlFor="iv-when">Date & time</Label><Input id="iv-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></div>
        <div className="space-y-1.5"><Label htmlFor="iv-type">Round</Label>
          <Select value={type} onValueChange={setType}><SelectTrigger id="iv-type"><SelectValue /></SelectTrigger>
            <SelectContent>{["branch", "regional", "hr", "final"].map((t) => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}</SelectContent></Select></div>
        <Button size="sm" disabled={!when || m.isPending} onClick={() => m.mutate({ candidateId: c.id, when, roundType: type }, ok("Interview scheduled", () => setWhen("")))}><CalendarClock className="size-4" aria-hidden="true" /> Schedule</Button>
      </div>
    </Box>
  );
}

function RecordInterviewBox({ i }: { i: Interview }) {
  const m = useRecordInterview(); const ok = useOk();
  const [rating, setRating] = useState("4"); const [fb, setFb] = useState(""); const [con, setCon] = useState(""); const [rec, setRec] = useState("select");
  return (
    <Box title={`Record interview — round ${i.round_number} (${i.round_type})`} hint="Rating, feedback and a recommendation. Assess role-specific skills — not just communication.">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5"><Label htmlFor={`rt-${i.id}`}>Rating (1–5)</Label>
          <Select value={rating} onValueChange={setRating}><SelectTrigger id={`rt-${i.id}`}><SelectValue /></SelectTrigger>
            <SelectContent>{[1, 2, 3, 4, 5].map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1.5"><Label htmlFor={`rc-${i.id}`}>Recommendation</Label>
          <Select value={rec} onValueChange={setRec}><SelectTrigger id={`rc-${i.id}`}><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="select">Select</SelectItem><SelectItem value="hold">Hold</SelectItem><SelectItem value="reject">Reject</SelectItem></SelectContent></Select></div>
      </div>
      <Remarks id={`fb-${i.id}`} label="Feedback" value={fb} onChange={setFb} />
      <Remarks id={`cn-${i.id}`} label="Concerns (optional)" value={con} onChange={setCon} required={false} />
      <Button size="sm" disabled={!fb.trim() || m.isPending} onClick={() => m.mutate({ interviewId: i.id, rating: Number(rating), feedback: fb, concerns: con, recommendation: rec }, ok("Interview recorded"))}>
        {m.isPending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Save interview
      </Button>
    </Box>
  );
}

function ShortlistBox({ c }: { c: Candidate }) {
  const m = useShortlist(); const ok = useOk(); const [r, setR] = useState("");
  return (
    <Box title="After the interviews" hint="Shortlist to start the selection approval chain, or reject with a reason.">
      <Remarks id="sl-r" value={r} onChange={setR} required={false} />
      <div className="flex gap-2">
        <Button size="sm" disabled={m.isPending} onClick={() => m.mutate({ id: c.id, outcome: "shortlist", remarks: r }, ok("Shortlisted"))}>Shortlist</Button>
        <Button size="sm" variant="destructive" disabled={m.isPending || !r.trim()} onClick={() => m.mutate({ id: c.id, outcome: "reject", remarks: r }, ok("Candidate rejected"))}>Reject</Button>
      </div>
    </Box>
  );
}

function RecommendBox({ c }: { c: Candidate }) {
  const m = useRecommendSelection(); const ok = useOk(); const [r, setR] = useState(""); const [comp, setComp] = useState("");
  return (
    <Box title="Recommend for selection" hint="Goes to whoever needs to review it (RSM or NSM where there is one), then Head Office. Nobody is promised a position or salary before Head Office approves.">
      <div className="space-y-1.5"><Label htmlFor="rc-comp">Proposed compensation (within policy)</Label><Input id="rc-comp" value={comp} onChange={(e) => setComp(e.target.value)} /></div>
      <Remarks id="rc-r" label="Why this candidate?" value={r} onChange={setR} />
      <Button size="sm" disabled={!r.trim() || m.isPending} onClick={() => m.mutate({ id: c.id, remarks: r, compensation: comp }, {
        onSuccess: () => void waitingAt("hr_candidates", c.id).then((where) => toast.success("Recommendation submitted", { description: where })),
        onError: ok("").onError,
      })}><Send className="size-4" aria-hidden="true" /> Submit recommendation</Button>
    </Box>
  );
}

function SelectionBox({ c, stage, ho }: { c: Candidate; stage: string; ho: boolean }) {
  const m = useDecideSelection(); const ok = useOk();
  const [r, setR] = useState(""); const [comp, setComp] = useState(c.proposed_compensation ?? ""); const [join, setJoin] = useState("");
  const run = (d: string) => { if (!r.trim()) { toast.error("Remarks are required"); return; } m.mutate({ id: c.id, decision: d, remarks: r, compensation: comp, joining: join }, ok("Decision recorded")); };
  return (
    <Box title={`${stage} decision`} hint={ho ? "Confirm the final candidate AND compensation before any offer is issued." : "Recommend to the next level, return to the branch, or reject."}>
      {ho && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="sd-comp">Approved compensation</Label><Input id="sd-comp" value={comp} onChange={(e) => setComp(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="sd-join">Joining date</Label><Input id="sd-join" type="date" value={join} onChange={(e) => setJoin(e.target.value)} /></div>
        </div>
      )}
      <Remarks id="sd-r" value={r} onChange={setR} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={m.isPending} onClick={() => run(ho ? "approve" : "recommend")}>{ho ? "Approve selection" : "Recommend"}</Button>
        <Button size="sm" variant="outline" disabled={m.isPending} onClick={() => run("return")}>Return to branch</Button>
        <Button size="sm" variant="destructive" disabled={m.isPending} onClick={() => run("reject")}>Reject</Button>
      </div>
    </Box>
  );
}

function VerificationBox({ c }: { c: Candidate }) {
  const m = useVerifyItem(); const ok = useOk();
  const [notes, setNotes] = useState<Record<string, string>>({});
  return (
    <Box title="Document & background verification" hint="All five must be verified before an offer can be issued. An unsuccessful result needs remarks and an authorised person's review.">
      <ul className="space-y-3">
        {VERIFICATION_ITEMS.map((it) => {
          const cur = c.verification?.[it.key];
          return (
            <li key={it.key} className="rounded-lg border bg-background p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium">{it.label}</p>
                {cur && <StatusChip status={cur.status === "unsuccessful" ? "failed" : cur.status} label={cur.status.replace(/_/g, " ")} size="sm" />}
              </div>
              {cur?.remarks && <p className="mt-1 text-xs text-muted-foreground">{cur.remarks}</p>}
              <div className="mt-2 flex flex-wrap gap-2">
                <Input aria-label={`Remarks for ${it.label}`} className="h-8 min-w-48 flex-1 text-xs" placeholder="Remarks (needed if unsuccessful)" value={notes[it.key] ?? ""} onChange={(e) => setNotes((n) => ({ ...n, [it.key]: e.target.value }))} />
                <Button size="sm" variant="outline" disabled={m.isPending} onClick={() => m.mutate({ id: c.id, item: it.key, status: "verified", remarks: notes[it.key] }, ok("Marked verified"))}>Verified</Button>
                <Button size="sm" variant="ghost" disabled={m.isPending || !(notes[it.key] ?? "").trim()} onClick={() => m.mutate({ id: c.id, item: it.key, status: "unsuccessful", remarks: notes[it.key] }, ok("Marked unsuccessful"))}>Unsuccessful</Button>
              </div>
            </li>
          );
        })}
      </ul>
    </Box>
  );
}

function OfferBox({ c }: { c: Candidate }) {
  const m = useIssueOffer(); const ok = useOk(); const [exp, setExp] = useState("");
  return (
    <Box title="Issue the offer" hint={`Approved compensation: ${c.approved_compensation ?? "—"}. Verification is complete.`}>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5"><Label htmlFor="of-exp">Offer valid until (default 7 days)</Label><Input id="of-exp" type="date" value={exp} onChange={(e) => setExp(e.target.value)} /></div>
        <Button size="sm" disabled={m.isPending} onClick={() => m.mutate({ id: c.id, expires: exp }, ok("Offer issued"))}><Send className="size-4" aria-hidden="true" /> Issue offer</Button>
      </div>
    </Box>
  );
}

function RespondBox({ c }: { c: Candidate }) {
  const m = useRespondOffer(); const ok = useOk(); const [join, setJoin] = useState(c.approved_joining_date ?? ""); const [r, setR] = useState("");
  return (
    <Box title="Candidate's response" hint={c.offer_expires_on ? `Offer valid until ${c.offer_expires_on}` : undefined}>
      <div className="space-y-1.5"><Label htmlFor="rs-j">Joining date (if accepted)</Label><Input id="rs-j" type="date" value={join} onChange={(e) => setJoin(e.target.value)} /></div>
      <Remarks id="rs-r" value={r} onChange={setR} required={false} />
      <div className="flex gap-2">
        <Button size="sm" disabled={m.isPending} onClick={() => m.mutate({ id: c.id, response: "accepted", joining: join, remarks: r }, ok("Offer accepted"))}>Accepted</Button>
        <Button size="sm" variant="outline" disabled={m.isPending} onClick={() => m.mutate({ id: c.id, response: "declined", remarks: r }, ok("Offer declined — vacancy stays open"))}>Declined</Button>
      </div>
    </Box>
  );
}

function JoiningBox({ c }: { c: Candidate }) {
  const item = useJoiningItem(); const done = useCompleteJoining(); const ok = useOk();
  const n = JOINING_ITEMS.filter((i) => c.joining_checklist?.[i.key]?.done).length;
  return (
    <Box title="Joining & induction" hint={`${n} of ${JOINING_ITEMS.length} complete.`}>
      <ul className="space-y-2">
        {JOINING_ITEMS.map((i) => (
          <li key={i.key} className="flex items-start gap-2.5">
            <Checkbox id={`jn-${i.key}`} checked={!!c.joining_checklist?.[i.key]?.done} disabled={item.isPending} className="mt-0.5"
              onCheckedChange={(v) => item.mutate({ id: c.id, item: i.key, done: v === true }, { onError: (e) => toast.error("Could not update", { description: toAppError(e).message }) })} />
            <Label htmlFor={`jn-${i.key}`} className="text-sm font-normal leading-snug">{i.label}</Label>
          </li>
        ))}
      </ul>
      <Button size="sm" disabled={n < JOINING_ITEMS.length || done.isPending} onClick={() => done.mutate({ id: c.id }, ok("Joining complete — ready for activation"))}>Mark joining complete</Button>
    </Box>
  );
}

function ActivateBox({ c }: { c: Candidate }) {
  const [open, setOpen] = useState(false);
  return (
    <Box title="Activate employee" hint="Reserves the Employee ID, creates the portal login with the right role and branch, then links it. The login is created with a password you set and share securely.">
      <Button size="sm" onClick={() => setOpen(true)}><Rocket className="size-4" aria-hidden="true" /> Start activation</Button>
      {open && <ActivationDialog c={c} onClose={() => setOpen(false)} />}
    </Box>
  );
}

function ProbationBox({ c }: { c: Candidate }) {
  const m = useProbationReview(); const ok = useOk(); const [o, setO] = useState("confirmed"); const [r, setR] = useState("");
  return (
    <Box title="Probation / initial performance review" hint={c.probation_review_date ? `Review due ${c.probation_review_date}` : undefined}>
      {c.probation_outcome ? <p className="text-sm">Recorded: <strong>{c.probation_outcome.replace(/_/g, " ")}</strong> — {c.probation_remarks}</p> : (
        <>
          <Select value={o} onValueChange={setO}><SelectTrigger aria-label="Outcome" className="w-56"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="confirmed">Confirmed</SelectItem><SelectItem value="extended">Extended</SelectItem><SelectItem value="not_confirmed">Not confirmed</SelectItem></SelectContent></Select>
          <Remarks id="pr-r" label="Manager remarks" value={r} onChange={setR} />
          <Button size="sm" disabled={!r.trim() || m.isPending} onClick={() => m.mutate({ id: c.id, outcome: o, remarks: r }, ok("Probation review recorded"))}>Save review</Button>
        </>
      )}
    </Box>
  );
}

function CloseBox({ c }: { c: Candidate }) {
  const m = useCloseCandidate(); const ok = useOk(); const [r, setR] = useState(""); const [open, setOpen] = useState(false);
  if (!open) return <div className="flex justify-end"><Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setOpen(true)}>Close this candidate…</Button></div>;
  return (
    <Box title="Close candidate" hint="Failed verification, no-show or withdrawal. The vacancy stays open — manpower approval is not repeated.">
      <Remarks id="cl-r" label="Reason" value={r} onChange={setR} />
      <div className="flex gap-2">
        <Button size="sm" variant="destructive" disabled={!r.trim() || m.isPending} onClick={() => m.mutate({ id: c.id, reason: r, kind: "rejected" }, ok("Candidate closed"))}>Reject candidate</Button>
        <Button size="sm" variant="outline" disabled={!r.trim() || m.isPending} onClick={() => m.mutate({ id: c.id, reason: r, kind: "withdrawn" }, ok("Marked withdrawn"))}>Candidate withdrew</Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </Box>
  );
}
