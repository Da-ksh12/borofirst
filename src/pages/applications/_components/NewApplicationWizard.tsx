/**
 * New Application — the BOROFIRST Loan Application Form, filled in step by step.
 *
 *   Applicant · Address · Work & income · Assets & loans · Bank account · Loan ·
 *   Co-applicant & references · Documents · Routing & declaration · Review
 *
 * The fields come from loan-form.ts (one list that follows the paper form), so
 * this screen, the review page, the saved copy on the application and the print
 * are always the same form.
 *
 * On "Create application" it does what the Leads screen does, in one go:
 *   1. saves the enquiry as a lead (so source, branch, owner and reports stay right),
 *   2. converts it to the application (creates the customer, opens the file in its
 *      first workflow stage, sends the portal invitation when an email is given),
 *   3. saves the whole form on the application (save_application_form, 0098), which
 *      also writes address, employment, loans and the co-applicant where they belong.
 *
 * If a later step fails, what already happened is remembered: pressing the button
 * again retries only what is left, so the customer is never saved twice.
 */
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, CheckCircle2, ChevronLeft, ChevronRight, FilePlus, Loader2, Printer, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Combobox } from "@/components/ui/combobox.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { FormError, Field } from "@/components/ui/form-modal.tsx";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { StageStepper } from "@/components/ui/stage-stepper.tsx";
import { cn } from "@/lib/utils.ts";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { requireSupabase } from "@/supabase/client.ts";
import { usePermissions, useAuthContext } from "@/hooks/use-iam.ts";
import { useCreateLead, useLeadSources, useConvertLeadToApplication } from "@/data/leads.ts";
import { useLenderOptions } from "@/data/applications.ts";
import { useOrgUnits } from "@/data/org.ts";
import { useManagers, useMyTeam } from "@/data/users.ts";
import { useStates } from "@/data/geography.ts";
import { usePartners } from "@/data/partners.ts";
import { useProductCategories, useProducts } from "@/data/products.ts";
import { useDocumentTypes, useUploadDocument } from "@/data/documents.ts";
import { FieldInput } from "@/pages/onboarding/application/_components/FieldInput.tsx";
import BankFit from "@/pages/leads/_components/BankFit.tsx";
import {
  CUSTOM_ROWS, LOAN_STEPS, fieldVisible, initialValues, showValue, validateFields, type LoanStep, type Values,
} from "./loan-form.ts";
import { buildFormPayload, printLoanForm, type FormMeta } from "./loan-form-view.tsx";
import DocumentUploads, { type UploadItem } from "./DocumentUploads.tsx";
import ApplicationShare from "./ApplicationShare.tsx";

type Props = {
  /** Leaves the page (back to the list). */
  onClose: () => void;
  /** Called once the application exists, so the list behind the form can refresh. */
  onCreated?: () => void;
};

const STEPS = [...LOAN_STEPS.map((s) => ({ id: s.id, label: s.label })), { id: "review", label: "Review" }];
const PRIORITIES: [string, string][] = [["low", "Low"], ["medium", "Medium"], ["high", "High"], ["urgent", "Urgent"]];
const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** "+91 98765-43210", "098765 43210", "9876543210" → "9876543210". */
function normalisePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits;
}

const CATEGORY_OF: Record<string, string> = { Salaried: "salaried", Professional: "sep", "Self-employed": "senp", Business: "senp" };
const GENDER_OF: Record<string, string> = { Male: "male", Female: "female", Other: "other" };
const num = (x: unknown) => (Number(x) > 0 ? Number(x) : null);

type Picks = {
  categoryId: string; productId: string; lenderId: string; sourceId: string; branchId: string; assigneeId: string; partnerId: string; priority: string;
};
const NO_PICKS: Picks = { categoryId: "", productId: "", lenderId: "", sourceId: "", branchId: "", assigneeId: "", partnerId: "", priority: "medium" };

function Row({ k, v }: { k: string; v: string | null | undefined }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1 text-xs">
      <dt className="shrink-0 text-muted-foreground">{k}</dt>
      <dd className="min-w-0 text-right font-medium text-foreground">{v || "—"}</dd>
    </div>
  );
}

function Block({ title, step, onEdit, children }: { title: string; step: number; onEdit: (i: number) => void; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-card p-3.5">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
        <button type="button" onClick={() => onEdit(step)} className="cursor-pointer text-xs font-medium text-primary hover:underline">Edit</button>
      </div>
      <dl className="divide-y divide-border/60">{children}</dl>
    </section>
  );
}

export default function NewApplicationWizard({ onClose, onCreated }: Props) {
  const open = true;
  const navigate = useNavigate();
  const perms = usePermissions();
  const auth = useAuthContext();
  const createLead = useCreateLead();
  const convert = useConvertLeadToApplication();
  const sources = useLeadSources();
  const orgUnits = useOrgUnits();
  const products = useProducts();
  const categories = useProductCategories();
  const lenders = useLenderOptions();
  const states = useStates();
  const partners = usePartners();
  const docTypes = useDocumentTypes();
  const uploadDoc = useUploadDocument();
  const { data: people } = useManagers();
  const team = useMyTeam();

  const [v, setV] = useState<Values>(initialValues);
  const [pick, setPick] = useState<Picks>(NO_PICKS);
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leadId, setLeadId] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: string; number: string; invited: boolean; emailed: boolean } | null>(null);
  const [formSaved, setFormSaved] = useState<boolean | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [showAllPeople, setShowAllPeople] = useState(false);
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [assigned, setAssigned] = useState<{ ok: boolean; message?: string } | null>(null);
  const [uploadingNow, setUploadingNow] = useState(false);
  const canUpload = perms.can("documents", "create");

  const set = (key: string, val: string | boolean) => setV((p) => ({ ...p, [key]: val }));
  const setP = (patch: Partial<Picks>) => setPick((p) => ({ ...p, ...patch }));
  const mayStart = perms.can("leads", "create");

  const stepId = STEPS[step].id;
  const loanStep = LOAN_STEPS.find((s) => s.id === stepId) as LoanStep | undefined;

  // ── lookups ──
  const stateNames = useMemo(() => (states.data ?? []).map((s) => s.name), [states.data]);
  const branches = useMemo(() => (orgUnits.data ?? []).filter((u) => u.unit_type === "branch"), [orgUnits.data]);
  const sellable = useMemo(() => (products.data ?? []).filter((p) => p.is_approved && p.is_active), [products.data]);
  const sellableCategories = useMemo(
    () => (categories.data ?? []).filter((c) => sellable.some((p) => p.category_id === c.id)).sort((a, b) => a.sort_order - b.sort_order),
    [categories.data, sellable],
  );
  const inCategory = pick.categoryId ? sellable.filter((p) => p.category_id === pick.categoryId) : sellable;
  const product = sellable.find((p) => p.id === pick.productId);
  const amount = num(v.loan_amount);
  const outOfRange = product && amount != null &&
    ((product.min_amount != null && amount < product.min_amount) || (product.max_amount != null && amount > product.max_amount));
  const customerType = CATEGORY_OF[String(v.occupation_type ?? "")] ?? "";

  // Sensible defaults when the lists first arrive: a walk-in source, and the branch when there is only one.
  useEffect(() => {
    if (!open) return;
    setPick((p) => {
      let next = p;
      if (!p.sourceId && sources.data?.length) {
        const walkIn = sources.data.find((s) => /walk.?in|direct|branch/i.test(`${s.name} ${s.code}`));
        if (walkIn) next = { ...next, sourceId: walkIn.id };
      }
      if (!p.branchId && branches.length === 1) next = { ...next, branchId: branches[0].id };
      return next;
    });
  }, [open, sources.data, branches]);

  const peopleHere = useMemo(() => {
    const all = people ?? [];
    if (!pick.branchId || showAllPeople) return all;
    const here = all.filter((m) => m.orgUnitId === pick.branchId);
    return here.length ? here : all;
  }, [people, pick.branchId, showAllPeople]);
  const assignee = (people ?? []).find((m) => m.id === pick.assigneeId);
  // Relationship Managers first (by role, or by designation), everyone else after.
  const rolesOf = useMemo(() => new Map((team.data ?? []).map((m) => [m.id, m.roles ?? []])), [team.data]);
  const isRm = (m: { id: string; designation: string | null }) =>
    (rolesOf.get(m.id) ?? []).some((r) => /relationship manager|\bRM\b/i.test(r)) || /relationship manager/i.test(m.designation ?? "");
  const rmOptions = useMemo(
    () => peopleHere
      .map((m) => ({ m, rm: isRm(m) }))
      .sort((a, b) => Number(b.rm) - Number(a.rm) || a.m.name.localeCompare(b.m.name))
      .map(({ m, rm }) => ({
        value: m.id, label: m.name, group: rm ? "Relationship Managers" : "Other staff",
        hint: [m.designation, m.unitName].filter(Boolean).join(" · ") || undefined,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [peopleHere, rolesOf],
  );

  const names = {
    product: product?.name ?? "",
    lender: (lenders.data ?? []).find((l) => l.id === pick.lenderId)?.name ?? "",
    source: (sources.data ?? []).find((s) => s.id === pick.sourceId)?.name ?? "",
    branch: assignee?.unitName ?? branches.find((b) => b.id === pick.branchId)?.name ?? "",
    rm: assignee?.name ?? "",
    partner: (() => { const p = (partners.data ?? []).find((x) => x.id === pick.partnerId); return p ? `${p.business_name ?? p.full_name} (${p.partner_code})` : ""; })(),
    priority: PRIORITIES.find(([k]) => k === pick.priority)?.[1] ?? "",
  };
  const meta: FormMeta = {
    product_name: names.product, lender_name: names.lender, source_name: names.source, branch_name: names.branch,
    rm_name: names.rm, partner_name: names.partner, priority_label: names.priority,
    employee_name: auth?.user.full_name ?? "",
  };

  // ── validation ──
  const checkStep = (id: string): Record<string, string> => {
    const s = LOAN_STEPS.find((x) => x.id === id);
    const e = s ? validateFields(s, v) : {};
    if (id === "loan" && !pick.productId) e.product = "Pick the loan product";
    if (id === "routing") {
      if (!pick.sourceId) e.source = "Pick where this customer came from";
      if (!pick.branchId && !pick.assigneeId) e.branch = "Pick the branch that will handle this file";
    }
    return e;
  };
  const errors = tried ? checkStep(stepId) : {};

  const reset = () => {
    setV(initialValues()); setPick(NO_PICKS); setStep(0); setReached(0); setTried(false); setBusy(false); setError(null);
    setLeadId(null); setCreated(null); setFormSaved(null); setFormError(null); setShowAllPeople(false); setUploads([]); setUploadingNow(false); setAssigned(null);
  };
  const close = () => { if (busy || uploadingNow) return; reset(); onClose(); };
  const go = (i: number) => { setStep(i); setTried(false); setError(null); };
  const next = () => {
    setTried(true);
    if (Object.keys(checkStep(stepId)).length) return;
    const n = Math.min(step + 1, STEPS.length - 1);
    setStep(n); setReached((r) => Math.max(r, n)); setTried(false); setError(null);
  };

  const payload = () => buildFormPayload(v, meta);

  const saveForm = async (applicationId: string): Promise<boolean> => {
    setFormError(null);
    const { error: rpcErr } = await requireSupabase().rpc("save_application_form" as never, { p_application_id: applicationId, p_form: payload() } as never);
    if (rpcErr) {
      setFormSaved(false);
      setFormError(toAppError(rpcErr).message);
      return false;
    }
    setFormSaved(true);
    return true;
  };

  const submit = async () => {
    for (let i = 0; i < STEPS.length - 1; i++) {
      if (Object.keys(checkStep(STEPS[i].id)).length) {
        setStep(i); setTried(true);
        setError(`Step ${i + 1} (${STEPS[i].label}) still needs attention.`);
        return;
      }
    }
    setBusy(true); setError(null);
    let savedLead = leadId;
    try {
      if (!savedLead) {
        const fullName = String(v.full_name ?? "").replace(/\s+/g, " ").trim();
        const first = fullName.split(" ")[0] ?? fullName;
        const last = fullName.slice(first.length).trim();
        const emi = (num(v.loan1_emi) ?? 0) + (num(v.loan2_emi) ?? 0) + (num(v.cc_emi) ?? 0);
        savedLead = await createLead.mutateAsync({
          first_name: first,
          last_name: last || null,
          phone: normalisePhone(String(v.mobile ?? "")),
          email: String(v.email ?? "").trim() ? String(v.email).trim().toLowerCase() : null,
          pan: String(v.pan ?? "").trim() ? String(v.pan).trim().toUpperCase() : null,
          pincode: String(v.pincode ?? "").trim() || null,
          date_of_birth: String(v.dob ?? "") || null,
          gender: GENDER_OF[String(v.gender ?? "")] ?? null,
          customer_category: (CATEGORY_OF[String(v.occupation_type ?? "")] ?? null) as "salaried" | null,
          employment_type: String(v.occupation_type ?? "") || null,
          employment_category: String(v.sector ?? "") || null,
          business_name: String(v.employer_name ?? "").trim() || null,
          monthly_income: num(v.net_income),
          existing_emi: emi > 0 ? emi : null,
          product_id: pick.productId,
          requested_amount: Number(v.loan_amount),
          property_value: num(v.target_property_value),
          property_location: String(v.property_location ?? "").trim() || null,
          preferred_lender_id: pick.lenderId || null,
          partner_id: pick.partnerId || null,
          lead_source_id: pick.sourceId,
          priority: pick.priority,
          org_unit_id: pick.branchId || undefined,
          assigned_to_id: pick.assigneeId || undefined,
          consent_confirmed: true,
        });
        setLeadId(savedLead);
      }
      const res = await convert.mutateAsync({
        leadId: savedLead,
        productId: pick.productId,
        lenderId: pick.lenderId || undefined,
        customerEmail: String(v.email ?? "").trim() ? String(v.email).trim().toLowerCase() : undefined,
      });
      setCreated({ id: res.applicationId, number: res.applicationNumber, invited: res.customerCredentialsCreated, emailed: Boolean(String(v.email ?? "").trim()) });
      notify.success(`Application ${res.applicationNumber} created`);
      onCreated?.();
      // The file now exists. Saving the full form and then the attached documents are the last steps; if one fails, the file is not lost — it can be retried.
      await saveForm(res.applicationId);
      await assignToRm(res.applicationId);
      await sendFiles(res.applicationId, uploads);
    } catch (e) {
      const msg = toAppError(e).message;
      setError(
        savedLead
          ? `The applicant was saved as a lead, but the application could not be opened: ${msg} Fix this and press Create application again — the applicant will not be saved twice.`
          : msg,
      );
      notify.error(e, "Could not create the application");
    } finally {
      setBusy(false);
    }
  };

  /** Uploads every file that is not yet uploaded, one after another, onto the application and its customer. */
  const sendFiles = async (applicationId: string, items: UploadItem[]) => {
    const todo = items.filter((i) => i.state !== "done");
    if (!todo.length) return;
    setUploadingNow(true);
    const patch = (key: string, p: Partial<UploadItem>) => setUploads((cur) => cur.map((x) => (x.key === key ? { ...x, ...p } : x)));
    const { data: app } = await requireSupabase().from("applications").select("customer_id").eq("id", applicationId).maybeSingle();
    const customerId = (app as { customer_id?: string } | null)?.customer_id;
    for (const it of todo) {
      const type = docTypes.data?.find((t) => t.code === it.typeCode);
      if (!type) { patch(it.key, { state: "failed", error: "This document type is not set up yet." }); continue; }
      patch(it.key, { state: "uploading", error: undefined });
      try {
        await uploadDoc.mutateAsync({ file: it.file, documentTypeId: type.id, title: type.name, applicationId, customerId });
        patch(it.key, { state: "done" });
      } catch (e) {
        patch(it.key, { state: "failed", error: toAppError(e).message });
      }
    }
    setUploadingNow(false);
  };

  /** The system parks a new file on its department queue; this gives it to the chosen RM. */
  const assignToRm = async (applicationId: string) => {
    if (!pick.assigneeId) { setAssigned(null); return; }
    const { error: aErr } = await requireSupabase().rpc("assign_application" as never, {
      p_application_id: applicationId, p_employee_id: pick.assigneeId, p_department_id: null, p_reason: "Assigned when the application was created",
    } as never);
    setAssigned(aErr ? { ok: false, message: toAppError(aErr).message } : { ok: true });
  };

  const retryFiles = async () => { if (created) await sendFiles(created.id, uploads); };

  const retrySave = async () => {
    if (!created) return;
    setBusy(true);
    const ok = await saveForm(created.id);
    setBusy(false);
    if (ok) { notify.success("The form is saved on the application"); onCreated?.(); }
  };

  // ── pieces drawn by the screen itself ──
  const loanPickers = (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {sellableCategories.length > 1 && (
        <Field label="Product category">
          <Select value={pick.categoryId || "__all"} onValueChange={(x) => setP({ categoryId: x === "__all" ? "" : x, productId: "" })}>
            <SelectTrigger className="h-9 w-full text-sm" aria-label="Product category"><SelectValue /></SelectTrigger>
            <SelectContent className="max-h-72">
              <SelectItem value="__all">All categories</SelectItem>
              {sellableCategories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
      )}
      <Field
        label="Loan product" required error={errors.product}
        className={sellableCategories.length > 1 ? undefined : "sm:col-span-2"}
        hint={sellable.length === 0 && !products.isLoading ? "No approved products yet — add one in Product Master first."
          : outOfRange ? "The amount is outside this product's usual range — you can still continue."
          : product && (product.min_amount != null || product.max_amount != null)
            ? `This product: ${product.min_amount != null ? inr(product.min_amount) : "any"} – ${product.max_amount != null ? inr(product.max_amount) : "any"}` : undefined}
      >
        <Combobox
          options={inCategory.map((p) => ({ value: p.id, label: p.name, hint: p.category_name ?? p.code }))}
          value={pick.productId} onChange={(x) => setP({ productId: x })} loading={products.isLoading}
          placeholder="Select a product" searchPlaceholder="Search products…" emptyText="No matching products."
        />
      </Field>
      <Field label="Preferred bank" hint="Optional. Banking normally decides this when the file is sent to a bank." className="sm:col-span-2">
        <Combobox
          options={(lenders.data ?? []).map((l) => ({ value: l.id, label: l.name }))}
          value={pick.lenderId} onChange={(x) => setP({ lenderId: x })} loading={lenders.isLoading}
          placeholder="Decide later" searchPlaceholder="Search banks…"
        />
      </Field>
    </div>
  );

  const routingPickers = (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Field label="Source" required error={errors.source}>
        <Combobox
          options={(sources.data ?? []).map((s) => ({ value: s.id, label: s.name, hint: s.channel_group }))}
          value={pick.sourceId} onChange={(x) => setP({ sourceId: x })} loading={sources.isLoading}
          placeholder="Select source" searchPlaceholder="Search sources…"
        />
      </Field>
      <Field label="Priority">
        <Select value={pick.priority} onValueChange={(x) => setP({ priority: x })}>
          <SelectTrigger className="h-9 w-full text-sm" aria-label="Priority"><SelectValue /></SelectTrigger>
          <SelectContent>{PRIORITIES.map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
      <Field label="Branch / location" required={!pick.assigneeId} error={errors.branch} hint={pick.assigneeId ? "The branch is taken from the person it is assigned to." : undefined}>
        <Combobox
          options={branches.map((b) => ({ value: b.id, label: b.name }))}
          value={pick.branchId} onChange={(x) => setP({ branchId: x, assigneeId: "" })} loading={orgUnits.isLoading}
          placeholder="Select branch" searchPlaceholder="Search branches…"
        />
      </Field>
      <Field label="Sourcing partner / DSA" hint="Optional. Choose the partner who brought this customer, so their commission is tracked." className="sm:col-span-2">
        <Combobox
          options={(partners.data ?? []).map((p) => ({ value: p.id, label: p.business_name ?? p.full_name, hint: p.partner_code }))}
          value={pick.partnerId} onChange={(x) => setP({ partnerId: x })} loading={partners.isLoading}
          placeholder="Our own sourcing (no partner)" searchPlaceholder="Search partners…"
        />
      </Field>
    </div>
  );

  const customRows = (stepKey: string) => CUSTOM_ROWS.filter((r) => r.step === stepKey);
  const customValue = (key: string) => (meta as unknown as Record<string, string>)[key];

  return (
    <div className="content-container space-y-5 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="New Loan Application"
        subtitle={created ? "Application created" : `BOROFIRST Loan Application Form · Step ${step + 1} of ${STEPS.length} — ${STEPS[step].label}`}
        icon={FilePlus}
        iconColor="oklch(0.42 0.15 250)"
        actions={<Button type="button" variant="ghost" size="sm" disabled={busy || uploadingNow} onClick={close} className="cursor-pointer gap-1.5 text-xs"><ChevronLeft className="size-3.5" /> Back to applications</Button>}
      />
      <div className="mx-auto w-full max-w-5xl overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      {created ? (
        <div className="space-y-5 px-6 py-8">
          <div className="flex flex-col items-center text-center">
            <CheckCircle2 className="mb-3 size-11 text-success" />
            <p className="text-base font-semibold text-foreground">Application {created.number} is open</p>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">
              The customer record is created and the file has entered the workflow; it now shows in Loan Applications.{" "}
              {created.invited
                ? "The customer has been sent an email invitation to their portal."
                : created.emailed
                  ? "The customer's portal invitation could not be sent right now — it can be resent from their record."
                  : "No email was given, so no portal invitation was sent."}
            </p>
            {formSaved === true && (
              <p className="mt-3 flex max-w-md items-center gap-1.5 rounded-lg border border-border bg-muted/50 px-3 py-2 text-xs text-foreground">
                <Check className="size-3.5 text-success" /> The full Loan Application Form is saved on the application (open it to view or print).
              </p>
            )}
            {assigned && (
              <p className={cn("mt-3 flex max-w-md items-start gap-1.5 rounded-lg border px-3 py-2 text-left text-xs", assigned.ok ? "border-border bg-muted/50 text-foreground" : "border-danger-border bg-danger-bg text-danger")}>
                {assigned.ok ? <Check className="mt-0.5 size-3.5 shrink-0 text-success" /> : <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />}
                {assigned.ok ? `Assigned to ${assignee?.name ?? "the chosen RM"}.` : `The file was created, but it could not be assigned to ${assignee?.name ?? "the RM"}: ${assigned.message}`}
              </p>
            )}
            {uploads.length > 0 && (
              <div className="mt-3 w-full max-w-md rounded-lg border border-border bg-muted/50 px-3 py-2 text-left text-xs">
                {uploadingNow ? (
                  <p className="flex items-center gap-1.5 text-foreground"><Loader2 className="size-3.5 animate-spin" /> Uploading documents… {uploads.filter((u) => u.state === "done").length} of {uploads.length} done</p>
                ) : uploads.every((u) => u.state === "done") ? (
                  <p className="flex items-center gap-1.5 text-foreground"><Check className="size-3.5 text-success" /> {uploads.length} document{uploads.length === 1 ? "" : "s"} uploaded to the application.</p>
                ) : (
                  <div className="space-y-1 text-danger">
                    <p className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {uploads.filter((u) => u.state === "done").length} of {uploads.length} documents uploaded.</p>
                    {uploads.filter((u) => u.state === "failed").map((u) => <p key={u.key} className="pl-5">{u.file.name}: {u.error}</p>)}
                    <p className="pl-5 text-foreground">Press <strong>Try uploading again</strong> before closing this window.</p>
                  </div>
                )}
              </div>
            )}
            {formSaved === false && (
              <div className="mt-3 max-w-md space-y-2 rounded-lg border border-danger-border bg-danger-bg px-3 py-2 text-left text-xs text-danger">
                <p className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> The file was created, but the full form could not be saved on it: {formError}</p>
                <p>Nothing is lost yet — press <strong>Try saving the form again</strong> before closing this window.</p>
              </div>
            )}
          </div>
          {!uploadingNow && (
            <ApplicationShare
              applicationNumber={created.number}
              form={payload()}
              loadFiles={async () => uploads.map((u) => ({ name: `${docTypes.data?.find((t) => t.code === u.typeCode)?.name ?? u.typeCode} - ${u.file.name}`, blob: u.file }))}
            />
          )}
          <div className="flex flex-wrap justify-center gap-3">
            {!uploadingNow && uploads.some((u) => u.state === "failed") && (
              <Button type="button" className="cursor-pointer gap-1.5" onClick={() => void retryFiles()}>Try uploading again</Button>
            )}
            {formSaved === false && (
              <Button type="button" disabled={busy} className="cursor-pointer gap-1.5" onClick={() => void retrySave()}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null} Try saving the form again
              </Button>
            )}
            <Button type="button" variant="outline" className="cursor-pointer gap-1.5" onClick={() => printLoanForm(payload(), created.number)}>
              <Printer className="size-4" /> Print the form
            </Button>
            <Button type="button" variant="outline" className="cursor-pointer" onClick={close}>Close</Button>
            <Button type="button" variant="outline" className="cursor-pointer" onClick={reset}>Create another</Button>
            {perms.can("applications", "view") && (
              <Button type="button" className="cursor-pointer" onClick={() => { const id = created.id; reset(); onClose(); navigate(`/applications?open=${id}`); }}>
                Open the application
              </Button>
            )}
          </div>
        </div>
      ) : (
        <form className="flex flex-col" noValidate onSubmit={(e) => { e.preventDefault(); if (step < STEPS.length - 1) next(); }}>
          <StageStepper steps={STEPS} index={step} reached={reached} onGo={go} label="Application stages" />

          <div className="min-h-[26rem] space-y-5 px-5 py-6 sm:px-8">
            {error && <FormError>{error}</FormError>}
            {!mayStart && (
              <FormError>Your role is not allowed to create leads, and this form saves the applicant as a lead before opening the application. Ask the administrator to tick "Create leads" for your role.</FormError>
            )}

            {loanStep && (
              <>
                <p className="text-xs text-muted-foreground">{loanStep.intro}</p>
                {stepId === "loan" && loanPickers}
                {stepId === "routing" && (
                  <section className="space-y-3">
                    <h3 className="text-sm font-semibold text-foreground">Source, branch and owner</h3>
                    {routingPickers}
                  </section>
                )}
                {loanStep.sections.map((section) => (
                  <section key={section.title} className="space-y-3">
                    <h3 className="text-sm font-semibold text-foreground">{section.title}</h3>
                    {section.note && <p className="max-h-40 overflow-y-auto rounded-lg border border-border bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground" tabIndex={0}>{section.note}</p>}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {section.fields.filter((f) => fieldVisible(f, v)).map((f) => (
                        <FieldInput
                          key={f.key} field={f} required={!!f.req} value={v[f.key]} error={errors[f.key]} states={stateNames}
                          onChange={(x) => set(f.key, x)}
                        />
                      ))}
                    </div>
                  </section>
                ))}
                {stepId === "documents" && (canUpload
                  ? <DocumentUploads items={uploads} onChange={setUploads} types={docTypes.data} occupation={String(v.occupation_type ?? "")} />
                  : <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">Your role cannot upload documents. They can be added to the application afterwards by someone who can.</p>)}
                {stepId === "loan" && product && <BankFit product={product} amount={amount} income={num(v.net_income)} customerType={customerType} />}
              </>
            )}

            {stepId === "review" && (
              <>
                <p className="text-xs text-muted-foreground">Check the whole form, assign it to an RM if you wish, then create the application. Use Edit to change anything.</p>
                <section className="space-y-2 rounded-xl border border-primary/25 bg-primary/5 p-3.5" data-testid="assign-rm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-foreground">Assign to RM</h3>
                    {pick.branchId && (
                      <button type="button" className="cursor-pointer text-[11px] text-primary hover:underline" onClick={() => setShowAllPeople((x) => !x)}>
                        {showAllPeople ? "Show only this branch" : "Show people from every branch"}
                      </button>
                    )}
                  </div>
                  <Combobox
                    options={rmOptions} value={pick.assigneeId} onChange={(x) => setP({ assigneeId: x })}
                    placeholder="Assign later" searchPlaceholder="Search RMs and staff…" emptyText="No one to choose here."
                  />
                  <p className="text-[11px] text-muted-foreground">
                    {pick.assigneeId ? `This file goes to ${assignee?.name ?? "the chosen person"} as soon as it is created.` : pick.branchId && !showAllPeople ? "Showing the people of the chosen branch — Relationship Managers first. Leave empty to assign later." : "Relationship Managers are listed first. Leave empty to assign later."}
                  </p>
                </section>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {LOAN_STEPS.map((s, si) => {
                    const rows: Array<{ k: string; v: string }> = [];
                    for (const sec of s.sections) {
                      for (const f of sec.fields) {
                        if (!fieldVisible(f, v) || f.type === "checkbox") continue;
                        let text = showValue(f, v[f.key]);
                        if (f.key === "aadhaar" && text) text = `•••• •••• ${text.slice(-4)}`;
                        if (f.key === "bank_account_no" && text.length > 4) text = "•".repeat(text.length - 4) + text.slice(-4);
                        if (text) rows.push({ k: f.label, v: text });
                      }
                    }
                    for (const r of customRows(s.id)) { const t = customValue(r.key); if (t) rows.push({ k: r.label, v: t }); }
                    if (s.id === "documents") for (const u of uploads) rows.push({ k: docTypes.data?.find((t) => t.code === u.typeCode)?.name ?? u.typeCode, v: u.file.name });
                    return (
                      <Block key={s.id} title={s.label} step={si} onEdit={go}>
                        {rows.length ? rows.map((r) => <Row key={r.k} k={r.k} v={r.v} />) : <p className="py-1 text-xs text-muted-foreground">Nothing entered.</p>}
                      </Block>
                    );
                  })}
                </div>
                {leadId && (
                  <p className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                    The applicant is already saved as a lead; pressing the button again only opens the application.
                  </p>
                )}
              </>
            )}
          </div>

          <div className="sticky bottom-0 z-20 flex items-center gap-3 border-t border-border bg-card/95 px-5 py-3.5 backdrop-blur sm:px-8">
            <Button type="button" variant="outline" disabled={busy} onClick={close} className="cursor-pointer">Cancel</Button>
            <span className="flex-1" />
            {step > 0 && (
              <Button type="button" variant="outline" disabled={busy} onClick={() => go(step - 1)} className="cursor-pointer gap-1">
                <ChevronLeft className="size-4" /> Back
              </Button>
            )}
            {step < STEPS.length - 1 ? (
              <Button type="submit" disabled={!mayStart} className="cursor-pointer gap-1">Next <ChevronRight className="size-4" /></Button>
            ) : (
              <Button type="button" disabled={busy || !mayStart} onClick={() => void submit()} className="cursor-pointer gap-1.5">
                {busy ? <Loader2 className="size-4 animate-spin" /> : <FilePlus className="size-4" />}
                {busy ? "Creating…" : "Create application"}
              </Button>
            )}
          </div>
        </form>
      )}
      </div>
    </div>
  );
}
