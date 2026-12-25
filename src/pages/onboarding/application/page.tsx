/**
 * "My partner application" — the applicant's side of the onboarding workflow.
 *
 * One page walks a person from "I want to become a partner" to an active
 * Partner ID: choose partner type → fill the form → upload documents → (fee) →
 * wait for verification and reviews → accept the agreement → joining → active.
 * Everything the server decides (stage, fee, clarification, agreement) is read
 * from `onboarding_applications`; this page never sets a stage itself.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle, ArrowRight, CheckCircle2, FileText, Handshake, Loader2, Save,
  Send, Trash2, Upload, XCircle, PauseCircle, PartyPopper, Download,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { useAuthContext } from "@/hooks/use-iam.ts";
import { useStates } from "@/data/geography.ts";
import { toAppError } from "@/lib/errors.ts";
import { cn } from "@/lib/utils.ts";
import { requireSupabase } from "@/supabase/client.ts";
import {
  BRANCH_TYPES, CHANNEL_TYPES, OPTIONAL_DOCS, PARTNER_TYPE_LABEL, REQUIRED_DOCS, REVIEWER_LABEL,
  describeMissing, feeBreakdown, onboardingDocUrl, useMyOnboarding, useOnboardingDocs, useOnboardingEvents,
  useRecordFee, useRemoveDocument, useResubmit, useSaveDraft, useSignAgreement, useStartOnboarding,
  useSubmitApplication, useUploadOnboardingDoc, useWithdraw, type OnboardingApp,
} from "@/data/onboarding.ts";
import { FORM_INFO, SECTIONS, fieldApplies, fieldRequired, validate, type Field, type FormValues } from "./fields.ts";
import { EventTimeline, KeyValue, StageChip, StageTracker } from "./_components/shared.tsx";
import { FieldInput } from "./_components/FieldInput.tsx";

export default function MyApplicationPage() {
  const ctx = useAuthContext();
  const userId = ctx?.user.id;
  const q = useMyOnboarding(userId);

  if (q.isLoading) {
    return (
      <div className="content-container space-y-4 p-4 sm:p-6 lg:p-8">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-96 w-full rounded-2xl" />
      </div>
    );
  }
  if (q.error) {
    return (
      <div className="content-container p-6">
        <p role="alert" className="text-sm text-danger">Could not load your application: {toAppError(q.error).message}</p>
        <Button variant="outline" className="mt-3" onClick={() => void q.refetch()}>Try again</Button>
      </div>
    );
  }

  const app = q.data;
  const startable = !app || app.stage === "withdrawn";
  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Partner application"
        subtitle={app && !startable ? `${PARTNER_TYPE_LABEL[app.partner_type] ?? app.partner_type} · ${app.registration_id}` : "Join the Borofirst partner network"}
        icon={Handshake}
        iconColor="oklch(0.65 0.14 65)"
        actions={app && !startable ? <StageChip app={app} size="lg" /> : undefined}
      />
      {startable ? <StartCard /> : <ApplicationBody app={app!} />}
    </div>
  );
}

// ── Start ────────────────────────────────────────────────────────────────────

function StartCard() {
  const start = useStartOnboarding();
  const [kind, setKind] = useState<"branch_partner" | "channel_partner">("channel_partner");
  const [type, setType] = useState<string>("");
  const types = kind === "branch_partner" ? BRANCH_TYPES : CHANNEL_TYPES;

  // A type chosen on the public registration page is carried in the user's
  // metadata; pre-select it so the person is not asked twice.
  useEffect(() => {
    void requireSupabase().auth.getUser().then(({ data }) => {
      const m = data.user?.user_metadata as { partner_kind?: string; partner_type?: string } | undefined;
      if (m?.partner_kind === "branch_partner" || m?.partner_kind === "channel_partner") {
        setKind(m.partner_kind);
        if (m.partner_type) setType(m.partner_type);
      }
    });
  }, []);

  const go = () =>
    start.mutate({ kind, partnerType: type }, {
      onError: (e) => toast.error("Could not start your application", { description: toAppError(e).message }),
    });

  return (
    <div className="mx-auto max-w-2xl space-y-5 rounded-2xl border bg-card p-5 sm:p-7">
      <div>
        <h2 className="text-lg font-semibold">What kind of partner do you want to be?</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Channel partners refer customers and earn commission on eligible business. Branch team partners (NSM, ZSM, RSM, BSM) build and
          manage a team under Borofirst's branch structure. You can't change this after you start.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Application kind">
        {([
          ["channel_partner", "Channel partner", "CA, property dealer, builder, advisor, freelancer, loan consultant, referral partner"],
          ["branch_partner", "Branch team partner", "National, Zonal, Regional or Branch Sales Manager partner"],
        ] as const).map(([k, title, desc]) => (
          <button
            key={k} type="button" role="radio" aria-checked={kind === k}
            onClick={() => { setKind(k); setType(""); }}
            className={cn("rounded-xl border p-4 text-left transition-colors", kind === k ? "border-primary bg-primary/5 ring-2 ring-primary/20" : "hover:bg-muted/50")}
          >
            <p className="font-medium">{title}</p>
            <p className="mt-1 text-xs text-muted-foreground">{desc}</p>
          </button>
        ))}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="partner-type">Partner type</Label>
        <Select value={type} onValueChange={setType}>
          <SelectTrigger id="partner-type"><SelectValue placeholder="Select a type" /></SelectTrigger>
          <SelectContent>
            {types.map((t) => <SelectItem key={t} value={t}>{PARTNER_TYPE_LABEL[t]}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <p className="rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
        Registration doesn't constitute an appointment or guarantee approval. A partner stays inactive until verification, approval,
        agreement signing and joining are all complete.
      </p>
      <Button className="w-full sm:w-auto" disabled={!type || start.isPending} onClick={go}>
        {start.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <ArrowRight className="size-4" aria-hidden="true" />}
        Start application
      </Button>
    </div>
  );
}

// ── Body ─────────────────────────────────────────────────────────────────────

function ApplicationBody({ app }: { app: OnboardingApp }) {
  const events = useOnboardingEvents(app.id);
  const editable = app.stage === "draft" || (app.clarification_requested && app.stage !== "active");

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border bg-card p-4 sm:p-5">
        <StageTracker stage={app.stage} feeApplicable={app.fee_applicable} />
      </div>

      <Banner app={app} />

      {app.stage === "active" && <ActiveCard app={app} />}
      {app.stage === "fee" && <FeeCard app={app} />}
      {app.stage === "agreement" && <AgreementCard app={app} />}
      {["joining", "active"].includes(app.stage) && <AgreementDocument app={app} />}
      {app.stage === "joining" && <JoiningCard app={app} />}

      {editable ? (
        <ApplicationForm app={app} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
          <Summary app={app} />
          <div className="rounded-2xl border bg-card p-4 sm:p-5">
            <h2 className="mb-3 text-sm font-semibold">Activity</h2>
            <EventTimeline events={events.data} showActor={false} />
          </div>
        </div>
      )}

      {editable && app.stage !== "draft" && (
        <div className="rounded-2xl border bg-card p-4 sm:p-5">
          <h2 className="mb-3 text-sm font-semibold">Activity</h2>
          <EventTimeline events={events.data} showActor={false} />
        </div>
      )}

      {!["active", "rejected", "withdrawn"].includes(app.stage) && <WithdrawButton app={app} />}
    </div>
  );
}

function Banner({ app }: { app: OnboardingApp }) {
  if (app.stage === "rejected") {
    return (
      <Notice tone="danger" icon={XCircle} title="Your application was not approved">
        {app.rejection_reason || "No reason was recorded."} If you believe this is a mistake, please contact the Borofirst onboarding team.
      </Notice>
    );
  }
  if (app.clarification_requested) {
    return (
      <Notice tone="warning" icon={AlertTriangle} title="Action needed — clarification requested">
        {app.clarification_note} Update the details or documents below, then press <strong>Re-submit</strong>.
      </Notice>
    );
  }
  if (app.is_on_hold) {
    return (
      <Notice tone="warning" icon={PauseCircle} title="Your application is on hold">
        {app.hold_reason || "The team will resume it shortly."}
      </Notice>
    );
  }
  const msg: Partial<Record<string, string>> = {
    document_verification: "Our verification team is checking your documents and running the credit-bureau check.",
    background_verification: "Documents are verified. Background verification is in progress.",
    higher_review: `Your application is with the ${REVIEWER_LABEL[app.higher_reviewer_role ?? ""] ?? "reviewing partner"} for a recommendation.`,
    admin_review: "The onboarding Admin is completing the process checks before Head Office decides.",
    final_approval: "Head Office is taking the final appointment decision.",
  };
  if (msg[app.stage]) {
    return <Notice tone="info" icon={CheckCircle2} title="We're working on it">{msg[app.stage]}</Notice>;
  }
  return null;
}

function Notice({ tone, icon: Icon, title, children }: { tone: "danger" | "warning" | "info" | "success"; icon: typeof AlertTriangle; title: string; children: React.ReactNode }) {
  const t = { danger: "border-danger-border bg-danger-bg text-danger-fg", warning: "border-warning-border bg-warning-bg text-warning-fg", info: "border-info-border bg-info-bg text-info-fg", success: "border-success-border bg-success-bg text-success-fg" }[tone];
  return (
    <div role={tone === "danger" || tone === "warning" ? "alert" : "status"} className={cn("flex gap-3 rounded-2xl border p-4", t)}>
      <Icon className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <div className="text-sm"><p className="font-semibold">{title}</p><p className="mt-0.5 opacity-90">{children}</p></div>
    </div>
  );
}

// ── Active ───────────────────────────────────────────────────────────────────

function ActiveCard({ app }: { app: OnboardingApp }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-success-border bg-success-bg p-8 text-center text-success-fg">
      <PartyPopper className="size-10" aria-hidden="true" />
      <h2 className="text-xl font-semibold">You're an active Borofirst partner</h2>
      <p className="text-sm">Your Partner ID</p>
      <p className="rounded-xl bg-background px-5 py-2 font-mono text-2xl font-bold text-foreground">{app.partner_code}</p>
      <p className="max-w-md text-sm">Your portal access is enabled. Sign out and sign back in once so your new menu appears.</p>
      <Button asChild><Link to="/dashboard">Go to dashboard</Link></Button>
    </div>
  );
}

// ── Fee ──────────────────────────────────────────────────────────────────────

function FeeCard({ app }: { app: OnboardingApp }) {
  const record = useRecordFee();
  const [method, setMethod] = useState("upi");
  const [ref, setRef] = useState("");
  const settled = app.fee_status === "payment_initiated";

  return (
    <section className="space-y-4 rounded-2xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Application fee</h2>
        <StatusChip status={app.fee_status} />
      </div>
      <p className="text-2xl font-bold">₹{feeBreakdown(app).total.toLocaleString("en-IN")}</p>
      {feeBreakdown(app).hasGst && (
        <p className="text-xs text-muted-foreground">Fee ₹{feeBreakdown(app).base.toLocaleString("en-IN")} + GST {feeBreakdown(app).rate}% ₹{feeBreakdown(app).gst.toLocaleString("en-IN")}</p>
      )}
      <p className="text-xs text-muted-foreground">
        This fee is a processing charge and is not a guarantee of selection. Refund and waiver terms are as notified by Head Office.
      </p>
      {settled ? (
        <p className="text-sm">Thanks — we've recorded your payment reference <span className="font-mono">{app.fee_reference}</span>. Finance will confirm it shortly.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="fee-method">Payment method</Label>
            <Select value={method} onValueChange={setMethod}>
              <SelectTrigger id="fee-method"><SelectValue /></SelectTrigger>
              <SelectContent>
                {["upi", "neft", "imps", "cheque", "cash"].map((m) => <SelectItem key={m} value={m}>{m.toUpperCase()}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fee-ref">Transaction / reference number</Label>
            <Input id="fee-ref" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="e.g. UTR / UPI reference" />
          </div>
          <Button
            disabled={!ref.trim() || record.isPending}
            onClick={() => record.mutate({ id: app.id, status: "payment_initiated", method, reference: ref.trim() }, {
              onSuccess: () => toast.success("Payment reference recorded"),
              onError: (e) => toast.error("Could not record payment", { description: toAppError(e).message }),
            })}
          >
            {record.isPending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} I've paid
          </Button>
        </div>
      )}
    </section>
  );
}

// ── Agreement ────────────────────────────────────────────────────────────────

import AgreementDocument, { AGREEMENT_TERMS } from "./_components/Agreement.tsx";

function AgreementCard({ app }: { app: OnboardingApp }) {
  const sign = useSignAgreement();
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);

  if (app.agreement_status !== "sent_for_signature") {
    return (
      <Notice tone="success" icon={CheckCircle2} title="Approved — agreement is being prepared">
        Congratulations! Head Office approved your application. The onboarding team will issue your partner agreement shortly and notify you.
      </Notice>
    );
  }

  return (
    <section className="space-y-4 rounded-2xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Channel Partner Agreement · {app.agreement_version}</h2>
        {app.agreement_deadline && <span className="text-xs text-muted-foreground">Please sign by {new Date(app.agreement_deadline).toLocaleDateString("en-IN", { dateStyle: "medium" })}</span>}
      </div>
      <div className="grid gap-3 rounded-xl bg-muted/50 p-4 sm:grid-cols-2">
        <KeyValue label="Approved role" value={PARTNER_TYPE_LABEL[app.approved_role ?? ""] ?? app.approved_role} />
        <KeyValue label="Territory" value={app.approved_territory} />
        <div className="sm:col-span-2"><KeyValue label="Commission terms (from the approved plan)" value={app.commission_terms} /></div>
      </div>
      <div className="max-h-56 space-y-2 overflow-y-auto rounded-xl border p-4 text-sm leading-relaxed text-muted-foreground" tabIndex={0} aria-label="Agreement terms">
        {AGREEMENT_TERMS.map(([title, text], i) => <p key={title}><strong className="text-foreground">{i + 1}. {title}.</strong> {text}</p>)}
      </div>
      <div className="flex items-start gap-2">
        <Checkbox id="agree" checked={agree} onCheckedChange={(v) => setAgree(v === true)} className="mt-0.5" />
        <Label htmlFor="agree" className="text-sm font-normal leading-snug">I have read and accept this agreement and the commission terms above.</Label>
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="sign-name">Type your full name to sign — “{app.full_name}”</Label>
          <Input id="sign-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </div>
        <Button
          disabled={!agree || !name.trim() || sign.isPending}
          onClick={() => sign.mutate({ id: app.id, typedName: name }, {
            onSuccess: () => toast.success("Agreement signed"),
            onError: (e) => toast.error("Could not sign", { description: toAppError(e).message }),
          })}
        >
          {sign.isPending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Accept & sign
        </Button>
      </div>
    </section>
  );
}

function JoiningCard({ app }: { app: OnboardingApp }) {
  return (
    <Notice tone="success" icon={CheckCircle2} title="Agreement signed — joining & induction">
      {app.joining_completed_at
        ? "Joining is complete. Final activation is being processed."
        : "The onboarding team will walk you through policies, training and procedures, then activate your account."}
    </Notice>
  );
}

function WithdrawButton({ app }: { app: OnboardingApp }) {
  const withdraw = useWithdraw();
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="flex justify-end">
      {confirm ? (
        <div className="flex items-center gap-2 text-sm">
          <span>Withdraw this application?</span>
          <Button size="sm" variant="destructive" disabled={withdraw.isPending}
            onClick={() => withdraw.mutate({ id: app.id }, {
              onSuccess: () => toast.success("Application withdrawn"),
              onError: (e) => toast.error("Could not withdraw", { description: toAppError(e).message }),
            })}>Yes, withdraw</Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>Keep it</Button>
        </div>
      ) : (
        <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setConfirm(true)}>Withdraw application</Button>
      )}
    </div>
  );
}

// ── Read-only summary ────────────────────────────────────────────────────────

function Summary({ app }: { app: OnboardingApp }) {
  const docs = useOnboardingDocs(app.id);
  const fd = app.form_data as Record<string, unknown>;
  return (
    <div className="space-y-5 rounded-2xl border bg-card p-4 sm:p-5">
      <h2 className="text-sm font-semibold">Your submission</h2>
      <dl className="grid gap-4 sm:grid-cols-2">
        <KeyValue label="Registration ID" value={<span className="font-mono">{app.registration_id}</span>} />
        <KeyValue label="Submitted" value={app.submitted_at ? new Date(app.submitted_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : null} />
        <KeyValue label="Name" value={app.full_name} />
        <KeyValue label="Mobile" value={app.phone} />
        <KeyValue label="Email" value={app.email} />
        <KeyValue label="Location" value={[fd.city, app.state].filter(Boolean).join(", ")} />
        {app.fee_applicable && <KeyValue label="Application fee" value={<StatusChip status={app.fee_status} size="sm" />} />}
        {app.approved_territory && <KeyValue label="Approved territory" value={app.approved_territory} />}
      </dl>
      <div>
        <h3 className="mb-2 text-xs font-medium text-muted-foreground">Documents</h3>
        <ul className="space-y-1.5">
          {(docs.data ?? []).map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
              <span className="flex min-w-0 items-center gap-2"><FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="truncate">{labelForDoc(d.doc_type)} — {d.file_name}</span></span>
              <StatusChip status={d.status} size="sm" />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function labelForDoc(k: string) {
  return [...REQUIRED_DOCS, ...OPTIONAL_DOCS].find((d) => d.key === k)?.label ?? k;
}

// ── Form ─────────────────────────────────────────────────────────────────────

function ApplicationForm({ app }: { app: OnboardingApp }) {
  const kind: "branch" | "channel" = app.kind === "branch_partner" ? "branch" : "channel";
  const states = useStates();
  const save = useSaveDraft();
  const submit = useSubmitApplication();
  const resubmit = useResubmit();
  const docs = useOnboardingDocs(app.id);

  const initial = useMemo<FormValues>(() => ({
    ...(app.form_data as FormValues),
    full_name: (app.form_data.full_name as string) ?? app.full_name,
    email: app.email ?? "",
    phone: (app.form_data.phone as string) ?? app.phone ?? "",
  }), [app.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [values, setValues] = useState<FormValues>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [serverMissing, setServerMissing] = useState<string[]>([]);
  const formRef = useRef<HTMLFormElement>(null);

  const set = (key: string, v: string | boolean) => {
    setValues((prev) => ({ ...prev, [key]: v }));
    setDirty(true);
    setErrors((e) => { if (!e[key]) return e; const n = { ...e }; delete n[key]; return n; });
  };

  const stateNames = states.data?.map((s) => s.name) ?? [];
  const missingDocs = REQUIRED_DOCS.filter((d) => !docs.data?.some((x) => x.doc_type === d.key));

  const persist = async (): Promise<boolean> => {
    try {
      await save.mutateAsync({ id: app.id, form: values as Record<string, unknown> });
      setDirty(false);
      return true;
    } catch (e) {
      toast.error("Could not save", { description: toAppError(e).message });
      return false;
    }
  };

  const onSave = async () => { if (await persist()) toast.success("Draft saved"); };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerMissing([]);
    const errs = validate(values, kind, app.partner_type);
    setErrors(errs);
    if (Object.keys(errs).length || missingDocs.length) {
      const first = Object.keys(errs)[0];
      if (first) formRef.current?.querySelector<HTMLElement>(`[data-field="${first}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      toast.error("Please complete the highlighted items", {
        description: missingDocs.length ? `Missing documents: ${missingDocs.map((d) => d.label).join(", ")}` : `${Object.keys(errs).length} field(s) need attention`,
      });
      return;
    }
    if (!(await persist())) return;
    const run = app.stage === "draft" ? submit : resubmit;
    run.mutate({ id: app.id }, {
      onSuccess: () => toast.success(app.stage === "draft" ? "Application submitted" : "Re-submitted for review"),
      onError: (err) => {
        const msg = toAppError(err).message;
        setServerMissing(describeMissing(msg));
        toast.error("Could not submit", { description: msg });
      },
    });
  };

  const busy = save.isPending || submit.isPending || resubmit.isPending;

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="space-y-6">
      {FORM_INFO[app.partner_type] && (
        <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 sm:p-5" data-testid="form-info">
          <h2 className="text-base font-semibold">{FORM_INFO[app.partner_type].title}</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{FORM_INFO[app.partner_type].note}</p>
        </div>
      )}
      {SECTIONS.map((section) => {
        const fields = section.fields.filter((f) => fieldApplies(f, kind, app.partner_type));
        if (!fields.length) return null;
        return (
          <section key={section.id} className="rounded-2xl border bg-card p-4 sm:p-6" aria-labelledby={`s-${section.id}`}>
            <h2 id={`s-${section.id}`} className="text-base font-semibold">{section.title}</h2>
            {section.description && <p className="mt-0.5 text-sm text-muted-foreground">{section.description}</p>}
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {fields.map((f) => (
                <FieldInput key={f.key} field={f} required={fieldRequired(f, kind, app.partner_type)}
                  value={values[f.key]} error={errors[f.key]} states={stateNames} onChange={(v) => set(f.key, v)}
                  values={values} errors={errors} onCell={(k, v) => set(k, v)} />
              ))}
            </div>
          </section>
        );
      })}

      <DocumentsPanel appId={app.id} partnerType={app.partner_type} />

      {serverMissing.length > 0 && (
        <Notice tone="danger" icon={AlertTriangle} title="Still missing">{serverMissing.join(", ")}</Notice>
      )}

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t bg-background/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border">
        <p className="text-xs text-muted-foreground">{dirty ? "You have unsaved changes." : "All changes saved."}</p>
        <div className="flex gap-2">
          <Button type="button" variant="outline" disabled={busy || !dirty} onClick={() => void onSave()}>
            {save.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Save className="size-4" aria-hidden="true" />} Save draft
          </Button>
          <Button type="submit" disabled={busy}>
            {submit.isPending || resubmit.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Send className="size-4" aria-hidden="true" />}
            {app.stage === "draft" ? "Submit application" : "Re-submit"}
          </Button>
        </div>
      </div>
    </form>
  );
}

// ── Documents ────────────────────────────────────────────────────────────────

function DocumentsPanel({ appId, partnerType }: { appId: string; partnerType: string }) {
  const docs = useOnboardingDocs(appId);
  const upload = useUploadOnboardingDoc();
  const remove = useRemoveDocument();
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const onPick = (docType: string, file: File | undefined) => {
    if (!file) return;
    setBusyKey(docType);
    upload.mutate({ appId, docType, file }, {
      onSuccess: () => toast.success("Uploaded"),
      onError: (e) => toast.error("Upload failed", { description: toAppError(e).message }),
      onSettled: () => setBusyKey(null),
    });
  };

  const open = async (path: string) => {
    try { window.open(await onboardingDocUrl(path), "_blank", "noopener,noreferrer"); }
    catch (e) { toast.error("Could not open file", { description: toAppError(e).message }); }
  };

  const rows = [...REQUIRED_DOCS.map((d) => ({ ...d, required: true })), ...OPTIONAL_DOCS.map((d) => ({ ...d, required: false }))]
    .filter((d) => !("types" in d) || !d.types || (d.types as string[]).includes(partnerType));

  return (
    <section className="rounded-2xl border bg-card p-4 sm:p-6" aria-labelledby="s-docs">
      <h2 id="s-docs" className="text-base font-semibold">8. Documents</h2>
      <p className="mt-0.5 text-sm text-muted-foreground">PDF, JPG, PNG or WebP up to 15 MB. Share only what is requested — never upload card details or passwords.</p>
      <ul className="mt-4 divide-y">
        {rows.map((r) => {
          const existing = docs.data?.find((d) => d.doc_type === r.key);
          const inputId = `doc-${r.key}`;
          return (
            <li key={r.key} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium">{r.label}{r.required && <span className="text-danger"> *</span>}</p>
                <p className="text-xs text-muted-foreground">{existing ? existing.file_name : r.hint}</p>
                {existing?.remarks && <p className="mt-0.5 text-xs text-danger">Reviewer: {existing.remarks}</p>}
              </div>
              <div className="flex items-center gap-2">
                {existing && <StatusChip status={existing.status} size="sm" />}
                {existing && (
                  <Button type="button" variant="ghost" size="icon" aria-label={`View ${r.label}`} onClick={() => void open(existing.object_path)}><Download className="size-4" /></Button>
                )}
                {existing && (
                  <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${r.label}`} disabled={remove.isPending}
                    onClick={() => remove.mutate({ docId: existing.id }, { onError: (e) => toast.error("Could not remove", { description: toAppError(e).message }) })}>
                    <Trash2 className="size-4 text-danger" />
                  </Button>
                )}
                <input id={inputId} type="file" className="sr-only" accept="application/pdf,image/jpeg,image/png,image/webp"
                  onChange={(e) => { onPick(r.key, e.target.files?.[0]); e.target.value = ""; }} />
                <Button type="button" variant="outline" size="sm" asChild disabled={busyKey === r.key}>
                  <label htmlFor={inputId} className="cursor-pointer">
                    {busyKey === r.key ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Upload className="size-4" aria-hidden="true" />}
                    {existing ? "Replace" : "Upload"}
                  </label>
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

