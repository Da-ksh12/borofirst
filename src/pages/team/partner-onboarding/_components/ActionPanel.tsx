/**
 * Stage-aware action panel for one onboarding application.
 *
 * Shows ONLY the actions the signed-in person may take at the application's
 * current stage — e.g. an RSM never sees the final-approval controls, and Admin
 * never sees an "Approve" button (the document is explicit that Admin must not
 * bypass the designated approver). The database re-checks every one of these,
 * so this is guidance, not the enforcement point.
 */
import { useState } from "react";
import { Loader2, CheckCircle2, XCircle, PauseCircle, Undo2, MessageSquareWarning, UserCog, Rocket, FileSignature, Send, Receipt } from "lucide-react";
import FeeInvoiceDialog from "./FeeInvoiceDialog.tsx";
import { toast } from "sonner";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { useAuthContext, usePermissions } from "@/hooks/use-iam.ts";
import { toAppError } from "@/lib/errors.ts";
import { useOrgUnits } from "@/data/org.ts";
import {
  JOINING_ITEMS, PARTNER_TYPE_LABEL, REVIEWER_LABEL, STAGE_LABEL, feeBreakdown,
  useActivatePartner, useAdminReview, useAssignReviewer, useCompleteJoining, useFinalDecision,
  useHigherReview, useIssueAgreement, useJoiningItem, useManagerCandidates, useMarkAgreementSigned,
  useRecordFee, useRequestClarification, useResumeApp, useReviewerCandidates, type OnboardingApp,
} from "@/data/onboarding.ts";

function useOk() {
  return (label: string) => ({
    onSuccess: () => toast.success(label),
    onError: (e: unknown) => toast.error("Action failed", { description: toAppError(e).message }),
  });
}

function Box({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-xl border bg-muted/30 p-4">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Remarks({ id, label = "Remarks", value, onChange, required = true }: { id: string; label?: string; value: string; onChange: (v: string) => void; required?: boolean }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}{required && <span className="text-danger"> *</span>}</Label>
      <Textarea id={id} rows={2} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function ActionPanel({ app }: { app: OnboardingApp }) {
  const p = usePermissions();
  const ctx = useAuthContext();
  const myId = ctx?.user.id;
  const roles = ctx?.roles.map((r) => r.code) ?? [];
  const isSuper = p.isSuperAdmin;

  const canAdmin = isSuper || p.can("onboarding", "assign");
  const canApprove = isSuper || p.can("onboarding", "approve");
  const canActivate = isSuper || p.can("onboarding", "create");
  const canVerify = isSuper || p.can("onboarding", "edit");

  const isReviewer =
    isSuper ||
    (app.assigned_reviewer_user_id
      ? app.assigned_reviewer_user_id === myId
      : app.higher_reviewer_role === "head_office"
        ? canApprove
        : roles.includes(app.higher_reviewer_role ?? ""));

  const done = ["active", "rejected", "withdrawn", "draft"].includes(app.stage);
  const blocks: React.ReactNode[] = [];

  if (app.is_on_hold && (canAdmin || canApprove)) blocks.push(<ResumeBox key="resume" app={app} />);

  if (!app.is_on_hold && !done) {
    if (app.stage === "fee" && canAdmin) blocks.push(<FeeBox key="fee" app={app} />);
    if (["document_verification", "background_verification"].includes(app.stage) && canVerify && !app.clarification_requested) {
      blocks.push(<ClarifyBox key="clar" app={app} />);
    }
    if (app.stage === "higher_review") {
      if (isReviewer && !app.clarification_requested) blocks.push(<HigherReviewBox key="hr" app={app} />);
      if (canAdmin) blocks.push(<ReassignBox key="ra" app={app} />);
    }
    if (app.stage === "admin_review" && canAdmin) blocks.push(<AdminReviewBox key="ar" app={app} />);
    if (app.stage === "final_approval" && canApprove && !app.clarification_requested) blocks.push(<FinalBox key="fa" app={app} />);
    if (app.stage === "agreement" && canAdmin) blocks.push(<AgreementBox key="ag" app={app} />);
    if (app.stage === "joining" && (canAdmin || canActivate)) blocks.push(<JoiningBox key="jn" app={app} canAdmin={canAdmin} canActivate={canActivate} />);
  }

  if (!blocks.length) {
    return (
      <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
        {done
          ? app.stage === "active" ? "This partner is active." : app.stage === "draft" ? "The applicant is still preparing this application." : "No further action is possible on this application."
          : app.clarification_requested
            ? "Waiting for the applicant to respond to the clarification request."
            : `Nothing for you to do at the “${STAGE_LABEL[app.stage]}” stage.`}
      </p>
    );
  }
  return <div className="space-y-4">{blocks}</div>;
}

// ── Hold ─────────────────────────────────────────────────────────────────────

function ResumeBox({ app }: { app: OnboardingApp }) {
  const resume = useResumeApp();
  const ok = useOk();
  return (
    <Box title="On hold" hint={app.hold_reason ?? undefined}>
      <Button size="sm" disabled={resume.isPending} onClick={() => resume.mutate({ id: app.id }, ok("Application resumed"))}>
        {resume.isPending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Resume application
      </Button>
    </Box>
  );
}

// ── Fee ──────────────────────────────────────────────────────────────────────

function FeeBox({ app }: { app: OnboardingApp }) {
  const rec = useRecordFee();
  const ok = useOk();
  const [receipt, setReceipt] = useState("");
  const [remarks, setRemarks] = useState("");
  const [invoice, setInvoice] = useState(false);
  const run = (status: string) =>
    rec.mutate({ id: app.id, status, method: app.fee_method ?? undefined, reference: app.fee_reference ?? undefined, receipt: receipt || undefined, remarks: remarks || undefined }, ok(`Fee marked ${status}`));
  return (
    <Box title="Application fee" hint={`₹${feeBreakdown(app).total.toLocaleString("en-IN")}${feeBreakdown(app).hasGst ? ` (fee ₹${feeBreakdown(app).base.toLocaleString("en-IN")} + GST ₹${feeBreakdown(app).gst.toLocaleString("en-IN")})` : ""} · status ${app.fee_status.replace(/_/g, " ")}${app.fee_reference ? ` · ref ${app.fee_reference}` : ""}`}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5"><Label htmlFor="rc">Receipt number</Label><Input id="rc" value={receipt} onChange={(e) => setReceipt(e.target.value)} /></div>
        <div className="space-y-1.5"><Label htmlFor="fr">Finance remarks</Label><Input id="fr" value={remarks} onChange={(e) => setRemarks(e.target.value)} /></div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={rec.isPending} onClick={() => run("paid")}><CheckCircle2 className="size-4" aria-hidden="true" /> Confirm payment received</Button>
        <Button size="sm" variant="outline" disabled={rec.isPending} onClick={() => run("failed")}>Mark failed</Button>
        <Button size="sm" variant="outline" disabled={rec.isPending} onClick={() => run("waived")}>Waive fee</Button>
        {app.fee_status === "paid" && <Button size="sm" variant="outline" disabled={rec.isPending} onClick={() => run("refund_pending")}>Refund due</Button>}
        {app.fee_status === "refund_pending" && <Button size="sm" variant="outline" disabled={rec.isPending} onClick={() => run("refunded")}>Mark refunded</Button>}
        <Button size="sm" variant="outline" onClick={() => setInvoice(true)}><Receipt className="size-4" aria-hidden="true" /> Fee invoice</Button>
      </div>
      <FeeInvoiceDialog app={app} open={invoice} onClose={() => setInvoice(false)} />
    </Box>
  );
}

// ── Clarification (verification stages) ──────────────────────────────────────

function ClarifyBox({ app }: { app: OnboardingApp }) {
  const clar = useRequestClarification();
  const ok = useOk();
  const [note, setNote] = useState("");
  return (
    <Box title="Need something from the applicant?" hint="This sends the application back to them. Record each check in the Verification tab first.">
      <Remarks id="cl-note" label="What do you need?" value={note} onChange={setNote} />
      <Button size="sm" variant="outline" disabled={!note.trim() || clar.isPending}
        onClick={() => clar.mutate({ id: app.id, note }, { ...ok("Clarification requested"), onSuccess: () => { toast.success("Clarification requested"); setNote(""); } })}>
        <MessageSquareWarning className="size-4" aria-hidden="true" /> Request clarification
      </Button>
    </Box>
  );
}

// ── Higher partner review ────────────────────────────────────────────────────

function HigherReviewBox({ app }: { app: OnboardingApp }) {
  const review = useHigherReview();
  const ok = useOk();
  const [remarks, setRemarks] = useState("");
  const run = (decision: string) => {
    if (!remarks.trim()) { toast.error("Remarks are required for every review decision"); return; }
    review.mutate({ id: app.id, decision, remarks }, ok("Review submitted"));
  };
  return (
    <Box title={`Your review (${REVIEWER_LABEL[app.higher_reviewer_role ?? ""] ?? "reviewer"})`}
      hint="Review local suitability, territory fit, experience and the verification record. Your recommendation does not activate the applicant — Head Office decides.">
      {app.has_adverse_finding && <p role="alert" className="rounded-lg bg-danger-bg p-2.5 text-xs text-danger-fg">⚠ An adverse finding was recorded during background verification. Read the Verification tab before recommending.</p>}
      <Remarks id="hr-remarks" value={remarks} onChange={setRemarks} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={review.isPending} onClick={() => run("recommended_for_approval")}><CheckCircle2 className="size-4" aria-hidden="true" /> Recommend approval</Button>
        <Button size="sm" variant="outline" disabled={review.isPending} onClick={() => run("recommended_for_rejection")}><XCircle className="size-4" aria-hidden="true" /> Recommend rejection</Button>
        <Button size="sm" variant="outline" disabled={review.isPending} onClick={() => run("clarification_required")}><MessageSquareWarning className="size-4" aria-hidden="true" /> Ask for clarification</Button>
        <Button size="sm" variant="outline" disabled={review.isPending} onClick={() => run("on_hold")}><PauseCircle className="size-4" aria-hidden="true" /> Hold</Button>
        {app.higher_reviewer_role !== "head_office" && (
          <Button size="sm" variant="ghost" disabled={review.isPending} onClick={() => run("escalate")}>Escalate to next level</Button>
        )}
      </div>
    </Box>
  );
}

function ReassignBox({ app }: { app: OnboardingApp }) {
  const cands = useReviewerCandidates(app.higher_reviewer_role);
  const assign = useAssignReviewer();
  const ok = useOk();
  const [user, setUser] = useState("");
  const [reason, setReason] = useState("");
  if (app.higher_reviewer_role === "head_office") return null;
  return (
    <Box title="Reviewer unavailable?" hint={`Reassign the ${REVIEWER_LABEL[app.higher_reviewer_role ?? ""]} review to someone else. The reason is recorded.`}>
      <div className="space-y-1.5">
        <Label htmlFor="rv">New reviewer</Label>
        <Select value={user || undefined} onValueChange={setUser}>
          <SelectTrigger id="rv"><SelectValue placeholder={cands.isLoading ? "Loading…" : "Select a reviewer"} /></SelectTrigger>
          <SelectContent>{(cands.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.full_name}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <Remarks id="rv-reason" label="Reason" value={reason} onChange={setReason} />
      <Button size="sm" variant="outline" disabled={!user || !reason.trim() || assign.isPending}
        onClick={() => assign.mutate({ id: app.id, userId: user, reason }, { ...ok("Reviewer assigned"), onSuccess: () => { toast.success("Reviewer assigned"); setReason(""); } })}>
        <UserCog className="size-4" aria-hidden="true" /> Assign reviewer
      </Button>
    </Box>
  );
}

// ── Admin review ─────────────────────────────────────────────────────────────

function AdminReviewBox({ app }: { app: OnboardingApp }) {
  const admin = useAdminReview();
  const ok = useOk();
  const [remarks, setRemarks] = useState("");
  const [ret, setRet] = useState("");
  const checklist: Array<[string, boolean]> = [
    ["Registration and application form complete", true],
    ["Application fee verified or not applicable", !app.fee_applicable || ["paid", "waived"].includes(app.fee_status)],
    ["Required documents verified", app.doc_check_status === "verified"],
    ["Background verification result recorded", app.bg_check_status === "verified"],
    ["Higher partner's recommendation received", !!app.higher_review_outcome],
    ["No open clarification", !app.clarification_requested],
    ["Duplicate registration checked", !app.duplicate_flag],
  ];
  return (
    <Box title="Admin review" hint="Complete the process checks, then forward for the authorised final decision. Admin cannot approve.">
      <ul className="space-y-1.5 text-sm">
        {checklist.map(([label, okk]) => (
          <li key={label} className="flex items-start gap-2">
            {okk ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />}
            <span className={okk ? "" : "text-warning-fg"}>{label}{!okk && label.startsWith("Duplicate") && app.duplicate_note ? ` — ${app.duplicate_note}` : ""}</span>
          </li>
        ))}
      </ul>
      <Remarks id="ad-remarks" label="Remarks" value={remarks} onChange={setRemarks} required={false} />
      <div className="flex flex-wrap items-end gap-2">
        <Button size="sm" disabled={admin.isPending} onClick={() => admin.mutate({ id: app.id, action: "forward", remarks }, ok("Forwarded for final approval"))}>
          <Send className="size-4" aria-hidden="true" /> Forward for approval
        </Button>
        <Button size="sm" variant="outline" disabled={!remarks.trim() || admin.isPending} onClick={() => admin.mutate({ id: app.id, action: "hold", remarks }, ok("Placed on hold"))}>
          <PauseCircle className="size-4" aria-hidden="true" /> Hold
        </Button>
        <Select value={ret || undefined} onValueChange={setRet}>
          <SelectTrigger className="h-8 w-52 text-xs"><SelectValue placeholder="Return to stage…" /></SelectTrigger>
          <SelectContent>
            {["document_verification", "background_verification", "higher_review"].map((s) => <SelectItem key={s} value={s}>{STAGE_LABEL[s]}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button size="sm" variant="outline" disabled={!ret || !remarks.trim() || admin.isPending} onClick={() => admin.mutate({ id: app.id, action: "return", remarks, returnStage: ret }, ok("Returned"))}>
          <Undo2 className="size-4" aria-hidden="true" /> Return
        </Button>
      </div>
    </Box>
  );
}

// ── Final decision ───────────────────────────────────────────────────────────

function FinalBox({ app }: { app: OnboardingApp }) {
  const fin = useFinalDecision();
  const managers = useManagerCandidates();
  const ok = useOk();
  const [role, setRole] = useState(app.partner_type);
  const [territory, setTerritory] = useState((app.form_data.preferred_states as string) ?? "");
  const [mgr, setMgr] = useState("");
  const [orgUnit, setOrgUnit] = useState("");
  const [terms, setTerms] = useState("");
  const orgUnits = useOrgUnits();
  // A partner is appointed to a unit that matches their level.
  const unitType = { nsm: "company", zsm: "zone", rsm: "region", bsm: "branch" }[role] ?? "branch";
  const unitOptions = (orgUnits.data ?? []).filter((u) => u.unit_type === unitType);
  const isBranchKind = app.kind === "branch_partner";
  const [version, setVersion] = useState("v1.0");
  const [remarks, setRemarks] = useState("");

  const decide = (decision: string) => {
    if (!remarks.trim()) { toast.error("Remarks are required for the final decision"); return; }
    if (decision === "approved" && !isBranchKind && !orgUnit && unitOptions.length) { toast.error("Choose the branch that will handle this partner's leads"); return; }
    fin.mutate({
      id: app.id, decision, remarks, role, territory, orgUnitId: orgUnit || null, reportingManager: mgr || null,
      commissionTerms: terms, agreementVersion: version,
    }, ok("Decision recorded"));
  };

  return (
    <Box title="Final appointment decision" hint="Only Head Office / the authorised approver can decide. Commission terms must come from the approved plan.">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="fd-role">Approved role</Label>
          <Select value={role} onValueChange={setRole}>
            <SelectTrigger id="fd-role"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(PARTNER_TYPE_LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5"><Label htmlFor="fd-terr">Approved territory / region</Label><Input id="fd-terr" value={territory} onChange={(e) => setTerritory(e.target.value)} /></div>
        {isBranchKind && (
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="fd-unit">Approved {unitType === "company" ? "head-office seat" : unitType}</Label>
            <Select value={orgUnit || undefined} onValueChange={setOrgUnit}>
              <SelectTrigger id="fd-unit"><SelectValue placeholder={orgUnits.isLoading ? "Loading…" : `Select the approved ${unitType}`} /></SelectTrigger>
              <SelectContent>{unitOptions.map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}</SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">Approving a person does not open a new {unitType}. Pick an existing one — new branches follow Head Office's separate branch-approval process.</p>
          </div>
        )}
        {!isBranchKind && (
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="fd-branch">Branch that handles this partner's leads</Label>
            <Select value={orgUnit || undefined} onValueChange={setOrgUnit}>
              <SelectTrigger id="fd-branch"><SelectValue placeholder={orgUnits.isLoading ? "Loading…" : "Select the branch"} /></SelectTrigger>
              <SelectContent>{unitOptions.map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        )}
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="fd-mgr">Reporting manager</Label>
          <Select value={mgr || undefined} onValueChange={setMgr}>
            <SelectTrigger id="fd-mgr"><SelectValue placeholder={managers.isLoading ? "Loading…" : "Select reporting manager"} /></SelectTrigger>
            <SelectContent>{(managers.data ?? []).map((m) => <SelectItem key={m.id + m.role} value={m.id}>{m.full_name} · {m.role.toUpperCase()}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="fd-terms">Approved commission terms</Label><Textarea id="fd-terms" rows={2} value={terms} onChange={(e) => setTerms(e.target.value)} placeholder="Plan name / version and rate as per the approved commission plan" /></div>
        <div className="space-y-1.5"><Label htmlFor="fd-ver">Agreement version</Label><Input id="fd-ver" value={version} onChange={(e) => setVersion(e.target.value)} /></div>
      </div>
      <Remarks id="fd-remarks" value={remarks} onChange={setRemarks} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={fin.isPending} onClick={() => decide("approved")}><CheckCircle2 className="size-4" aria-hidden="true" /> Approve</Button>
        <Button size="sm" variant="destructive" disabled={fin.isPending} onClick={() => decide("rejected")}><XCircle className="size-4" aria-hidden="true" /> Reject</Button>
        <Button size="sm" variant="outline" disabled={fin.isPending} onClick={() => decide("on_hold")}><PauseCircle className="size-4" aria-hidden="true" /> Hold</Button>
        <Button size="sm" variant="outline" disabled={fin.isPending} onClick={() => decide("additional_information_required")}><MessageSquareWarning className="size-4" aria-hidden="true" /> Need more info</Button>
      </div>
    </Box>
  );
}

// ── Agreement ────────────────────────────────────────────────────────────────

function AgreementBox({ app }: { app: OnboardingApp }) {
  const issue = useIssueAgreement();
  const mark = useMarkAgreementSigned();
  const ok = useOk();
  const [deadline, setDeadline] = useState("");
  const sent = app.agreement_status === "sent_for_signature";
  return (
    <Box title="Agreement" hint={`Version ${app.agreement_version} · ${app.agreement_status.replace(/_/g, " ")}`}>
      {!sent ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1.5"><Label htmlFor="ag-dl">Signing deadline (optional)</Label><Input id="ag-dl" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></div>
          <Button size="sm" disabled={issue.isPending} onClick={() => issue.mutate({ id: app.id, deadline }, ok("Agreement issued"))}>
            <FileSignature className="size-4" aria-hidden="true" /> Issue agreement
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Sent to the applicant for e-acceptance. If they signed a physical copy instead, record it below.</p>
      )}
      <Button size="sm" variant="outline" disabled={mark.isPending} onClick={() => mark.mutate({ id: app.id, remarks: "Signed physical copy received" }, ok("Signed copy recorded"))}>
        Record signed physical copy
      </Button>
    </Box>
  );
}

// ── Joining & activation ─────────────────────────────────────────────────────

function JoiningBox({ app, canAdmin, canActivate }: { app: OnboardingApp; canAdmin: boolean; canActivate: boolean }) {
  const item = useJoiningItem();
  const complete = useCompleteJoining();
  const activate = useActivatePartner();
  const ok = useOk();
  const doneCount = JOINING_ITEMS.filter((i) => app.joining_checklist?.[i.key]?.done).length;
  return (
    <Box title="Joining & induction" hint={`${doneCount} of ${JOINING_ITEMS.length} complete. Activation unlocks only when every item is done.`}>
      <ul className="space-y-2">
        {JOINING_ITEMS.map((i) => {
          const checked = !!app.joining_checklist?.[i.key]?.done;
          return (
            <li key={i.key} className="flex items-start gap-2.5">
              <Checkbox id={`j-${i.key}`} checked={checked} disabled={!canAdmin || item.isPending || !!app.joining_completed_at}
                onCheckedChange={(v) => item.mutate({ id: app.id, item: i.key, done: v === true }, { onError: (e) => toast.error("Could not update", { description: toAppError(e).message }) })}
                className="mt-0.5" />
              <Label htmlFor={`j-${i.key}`} className="text-sm font-normal leading-snug">{i.label}</Label>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap gap-2">
        {canAdmin && !app.joining_completed_at && (
          <Button size="sm" variant="outline" disabled={doneCount < JOINING_ITEMS.length || complete.isPending} onClick={() => complete.mutate({ id: app.id }, ok("Joining marked complete"))}>
            {complete.isPending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Mark joining complete
          </Button>
        )}
        {canActivate && (
          <Button size="sm" disabled={!app.joining_completed_at || activate.isPending}
            onClick={() => activate.mutate({ id: app.id }, { onSuccess: (code) => toast.success(`Activated — Partner ID ${code}`), onError: (e) => toast.error("Cannot activate", { description: toAppError(e).message }) })}>
            {activate.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Rocket className="size-4" aria-hidden="true" />} Activate partner
          </Button>
        )}
      </div>
      {!app.joining_completed_at && canActivate && <p className="text-xs text-muted-foreground">Activation is enabled after joining is marked complete.</p>}
    </Box>
  );
}
