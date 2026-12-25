import { useState } from "react";
import { Download, Loader2, ShieldAlert, FileText } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { usePermissions } from "@/hooks/use-iam.ts";
import { toAppError } from "@/lib/errors.ts";
import {
  OPTIONAL_DOCS, PARTNER_TYPE_LABEL, REQUIRED_DOCS, REVIEWER_LABEL, feeBreakdown, onboardingDocUrl,
  useOnboardingApp, useOnboardingChecks, useOnboardingDocs, useOnboardingEvents, useSetDocStatus,
  useVerifyCheck, type OnboardingApp, type OnboardingCheck, type OnboardingDoc,
} from "@/data/onboarding.ts";
import { SECTIONS, fieldApplies, fieldHasValue } from "@/pages/onboarding/application/fields.ts";
import { EventTimeline, FieldValue, KeyValue, StageChip, StageTracker } from "@/pages/onboarding/application/_components/shared.tsx";
import AgreementDocument from "@/pages/onboarding/application/_components/Agreement.tsx";
import { ActionPanel } from "./ActionPanel.tsx";

export default function AppDetailSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useOnboardingApp(id ?? undefined);
  const app = q.data;

  return (
    <Sheet open={!!id} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="center" className="sm:max-w-4xl">
        {!app ? (
          <div className="space-y-3 p-6" aria-busy="true">
            <SheetHeader className="p-0"><SheetTitle>Application</SheetTitle><SheetDescription>Loading…</SheetDescription></SheetHeader>
            <Skeleton className="h-8 w-60" /><Skeleton className="h-40 w-full" />
          </div>
        ) : (
          <Detail app={app} />
        )}
      </SheetContent>
    </Sheet>
  );
}

function Detail({ app }: { app: OnboardingApp }) {
  const events = useOnboardingEvents(app.id);
  const needsAction = !["active", "rejected", "withdrawn", "draft"].includes(app.stage);
  return (
    <div className="flex min-h-0 flex-col">
      <SheetHeader className="space-y-2 border-b p-5 pr-12">
        <div className="flex flex-wrap items-center gap-2">
          <SheetTitle className="text-lg">{app.full_name}</SheetTitle>
          <StageChip app={app} />
        </div>
        <SheetDescription>
          <span className="font-mono">{app.registration_id}</span> · {PARTNER_TYPE_LABEL[app.partner_type] ?? app.partner_type}
          {app.partner_code && <> · Partner ID <span className="font-mono font-semibold">{app.partner_code}</span></>}
        </SheetDescription>
        <div className="pt-2"><StageTracker stage={app.stage} feeApplicable={app.fee_applicable} /></div>
      </SheetHeader>

      <div className="p-5">
        <Tabs defaultValue={needsAction ? "action" : "overview"}>
          <TabsList className="flex w-full overflow-x-auto sm:w-fit">
            <TabsTrigger value="action">Action</TabsTrigger>
            <TabsTrigger value="overview">Application</TabsTrigger>
            <TabsTrigger value="verification">Verification</TabsTrigger>
            <TabsTrigger value="timeline">Timeline</TabsTrigger>
          </TabsList>

          <TabsContent value="action" className="mt-4 space-y-4">
            {app.clarification_requested && (
              <p role="status" className="rounded-xl border border-warning-border bg-warning-bg p-3 text-sm text-warning-fg">
                Clarification requested from the applicant: {app.clarification_note}
              </p>
            )}
            {app.duplicate_flag && (
              <p role="alert" className="flex gap-2 rounded-xl border border-warning-border bg-warning-bg p-3 text-sm text-warning-fg">
                <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> Possible duplicate: {app.duplicate_note}
              </p>
            )}
            {app.decision === "approved" && <AgreementDocument app={app} />}
            <ActionPanel app={app} />
          </TabsContent>

          <TabsContent value="overview" className="mt-4"><Overview app={app} /></TabsContent>
          <TabsContent value="verification" className="mt-4"><Verification app={app} /></TabsContent>
          <TabsContent value="timeline" className="mt-4"><EventTimeline events={events.data} /></TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

// ── Overview ─────────────────────────────────────────────────────────────────

function Overview({ app }: { app: OnboardingApp }) {
  const kind = app.kind === "branch_partner" ? "branch" : "channel";
  const fd = app.form_data as Record<string, unknown>;
  const show = (v: unknown) => (typeof v === "boolean" ? (v ? "Yes" : "No") : (v as string | undefined));
  return (
    <div className="space-y-6">
      <dl className="grid gap-4 rounded-xl border p-4 sm:grid-cols-3">
        <KeyValue label="Higher reviewer" value={REVIEWER_LABEL[app.higher_reviewer_role ?? ""] ?? app.higher_reviewer_role} />
        <KeyValue label="Fee" value={app.fee_applicable ? `₹${feeBreakdown(app).total.toLocaleString("en-IN")}${feeBreakdown(app).hasGst ? ` (incl. GST ₹${feeBreakdown(app).gst.toLocaleString("en-IN")})` : ""} · ${app.fee_status.replace(/_/g, " ")}` : "Not applicable"} />
        <KeyValue label="Higher recommendation" value={app.higher_review_outcome ? app.higher_review_outcome.replace(/_/g, " ") : null} />
        {app.higher_review_remarks && <div className="sm:col-span-3"><KeyValue label="Reviewer remarks" value={app.higher_review_remarks} /></div>}
        {app.approved_territory && <KeyValue label="Approved territory" value={app.approved_territory} />}
        {app.commission_terms && <div className="sm:col-span-2"><KeyValue label="Commission terms" value={app.commission_terms} /></div>}
        {app.agreement_status !== "not_generated" && <KeyValue label="Agreement" value={`${app.agreement_version} · ${app.agreement_status.replace(/_/g, " ")}`} />}
      </dl>

      {SECTIONS.map((s) => {
        const rows = s.fields.filter((f) => f.type !== "checkbox" && fieldApplies(f, kind, app.partner_type) && fieldHasValue(f, fd));
        if (!rows.length) return null;
        return (
          <section key={s.id}>
            <h3 className="mb-2 text-sm font-semibold">{s.title.replace(/^\d+\.\s*/, "")}</h3>
            <dl className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2">
              {rows.map((f) => <FieldValue key={f.key} field={f} values={fd} mask={f.key === "account_number" ? maskAccount : undefined} />)}
            </dl>
          </section>
        );
      })}
    </div>
  );
}

const maskAccount = (v: string) => (v.length > 4 ? "•".repeat(v.length - 4) + v.slice(-4) : v);

// ── Verification ─────────────────────────────────────────────────────────────

const CHECK_STATUSES = [
  ["verified", "Verified"], ["verified_with_remarks", "Verified with remarks"],
  ["clarification_required", "Clarification required"], ["resubmission_required", "Resubmission required"],
  ["rejected", "Rejected"], ["unsuccessful", "Unsuccessful"], ["on_hold", "On hold"], ["not_applicable", "Not applicable"],
] as const;

function Verification({ app }: { app: OnboardingApp }) {
  const checks = useOnboardingChecks(app.id);
  const docs = useOnboardingDocs(app.id);
  const p = usePermissions();
  const canVerify = (p.isSuperAdmin || p.can("onboarding", "edit")) && !app.clarification_requested && !app.is_on_hold;

  if (checks.isLoading) return <Skeleton className="h-48 w-full" />;
  const group = (g: "document" | "background") => (checks.data ?? []).filter((c) => c.check_group === g);
  const docOpen = canVerify && app.stage === "document_verification";
  const bgOpen = canVerify && app.stage === "background_verification";

  return (
    <div className="space-y-6">
      <section>
        <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-semibold">Submitted documents</h3><StatusChip status={app.doc_check_status} size="sm" /></div>
        <ul className="space-y-1.5">
          {(docs.data ?? []).map((d) => <DocRow key={d.id} doc={d} canReview={canVerify && app.stage !== "draft"} />)}
          {!(docs.data ?? []).length && <li className="text-sm text-muted-foreground">No documents uploaded.</li>}
        </ul>
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-semibold">Document verification & CIBIL</h3></div>
        {!group("document").length ? <p className="text-sm text-muted-foreground">Checks appear after the application is submitted.</p> : (
          <ul className="space-y-2">{group("document").map((c) => <CheckRow key={c.id} check={c} editable={docOpen} />)}</ul>
        )}
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-semibold">Background verification</h3>
          {app.has_adverse_finding && <StatusChip tone="danger" label="Adverse finding" size="sm" />}
        </div>
        {!group("background").length ? <p className="text-sm text-muted-foreground">Starts after documents are verified.</p> : (
          <ul className="space-y-2">{group("background").map((c) => <CheckRow key={c.id} check={c} editable={bgOpen} />)}</ul>
        )}
        <p className="mt-2 text-xs text-muted-foreground">An adverse finding is reviewed by an authorised person before any final decision. Record only what is lawful, necessary and approved for the role.</p>
      </section>
    </div>
  );
}

function CheckRow({ check, editable }: { check: OnboardingCheck; editable: boolean }) {
  const verify = useVerifyCheck();
  const [status, setStatus] = useState<string>(check.status === "pending" ? "verified" : check.status);
  const [remarks, setRemarks] = useState(check.remarks ?? "");
  const [value, setValue] = useState(check.value ?? "");
  const isCibil = check.check_key === "cibil_check";
  const needsRemarks = ["rejected", "unsuccessful", "resubmission_required", "verified_with_remarks"].includes(status);

  const save = () =>
    verify.mutate({ checkId: check.id, status, remarks: remarks || undefined, value: value || undefined }, {
      onSuccess: () => toast.success("Check recorded"),
      onError: (e) => toast.error("Could not record", { description: toAppError(e).message }),
    });

  return (
    <li className="rounded-xl border p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-sm font-medium">{check.label}</p>
        <StatusChip status={check.status} size="sm" />
      </div>
      {check.value && !editable && <p className="mt-1 text-xs">Score / value: <span className="font-mono">{check.value}</span></p>}
      {check.remarks && !editable && <p className="mt-1 text-xs text-muted-foreground">{check.remarks}</p>}
      {editable && (
        <div className="mt-3 grid gap-2 sm:grid-cols-[12rem_1fr_auto]">
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="h-9" aria-label={`Outcome for ${check.label}`}><SelectValue /></SelectTrigger>
            <SelectContent>{CHECK_STATUSES.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
          </Select>
          <div className="grid gap-2 sm:grid-cols-2">
            {isCibil && <Input aria-label="CIBIL score" inputMode="numeric" placeholder="CIBIL score" value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, "").slice(0, 3))} />}
            <Input aria-label="Remarks" placeholder={needsRemarks ? "Remarks (required)" : "Remarks (optional)"} value={remarks} onChange={(e) => setRemarks(e.target.value)} className={isCibil ? "" : "sm:col-span-2"} />
          </div>
          <Button size="sm" disabled={verify.isPending || (needsRemarks && !remarks.trim())} onClick={save}>
            {verify.isPending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Save
          </Button>
        </div>
      )}
    </li>
  );
}

function DocRow({ doc, canReview }: { doc: OnboardingDoc; canReview: boolean }) {
  const setStatus = useSetDocStatus();
  const [reason, setReason] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const label = [...REQUIRED_DOCS, ...OPTIONAL_DOCS].find((d) => d.key === doc.doc_type)?.label ?? doc.doc_type;

  const open = async () => {
    try { window.open(await onboardingDocUrl(doc.object_path), "_blank", "noopener,noreferrer"); }
    catch (e) { toast.error("Could not open file", { description: toAppError(e).message }); }
  };
  const run = (status: string, remarks?: string) =>
    setStatus.mutate({ docId: doc.id, status, remarks }, {
      onSuccess: () => { toast.success("Document updated"); setRejecting(false); setReason(""); },
      onError: (e) => toast.error("Could not update", { description: toAppError(e).message }),
    });

  return (
    <li className="rounded-xl border px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="truncate"><span className="font-medium">{label}</span> — {doc.file_name}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <StatusChip status={doc.status} size="sm" />
          <Button size="icon" variant="ghost" aria-label={`Open ${label}`} onClick={() => void open()}><Download className="size-4" /></Button>
          {canReview && doc.status !== "verified" && <Button size="sm" variant="outline" disabled={setStatus.isPending} onClick={() => run("verified")}>Verify</Button>}
          {canReview && !rejecting && <Button size="sm" variant="ghost" onClick={() => setRejecting(true)}>Send back</Button>}
        </div>
      </div>
      {doc.remarks && <p className="mt-1 text-xs text-muted-foreground">{doc.remarks}</p>}
      {rejecting && (
        <div className="mt-2 flex gap-2">
          <Input aria-label="Reason" placeholder="Why is it being sent back?" value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button size="sm" disabled={!reason.trim() || setStatus.isPending} onClick={() => run("resubmission_required", reason)}>Send</Button>
          <Button size="sm" variant="ghost" onClick={() => setRejecting(false)}>Cancel</Button>
        </div>
      )}
    </li>
  );
}
