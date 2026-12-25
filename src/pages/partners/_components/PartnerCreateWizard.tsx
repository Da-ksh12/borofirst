/**
 * Create Partner — a full page that follows the partner application form, step by step:
 *
 *   Account · Personal details · Occupation · Territory · References · Bank & PAN · Commission ·
 *   Documents · Assign & declare · Review
 *
 * The questions come from the same list the partner's own application uses (onboarding/application/fields.ts),
 * so the two always match. Under "Assign & declare" the branch comes FIRST: choosing it narrows the Relationship
 * Manager list, which only ever shows people who hold the Relationship Manager role.
 *
 * "Create partner" makes the login (admin-create-partner), then saves the whole form on the partner
 * (save_partner_profile, 0101: columns, primary bank account, the form itself). If that step fails, the partner already
 * exists and it can be retried.
 */
import { useMemo, useState } from "react";
import { Check, CheckCircle2, ChevronLeft, ChevronRight, Copy, Dices, Eye, EyeOff, Handshake, Loader2, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Combobox } from "@/components/ui/combobox.tsx";
import { FormError, Field } from "@/components/ui/form-modal.tsx";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { StageStepper } from "@/components/ui/stage-stepper.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { generateStrongPassword } from "@/lib/password.ts";
import { requireSupabase } from "@/supabase/client.ts";
import { BRANCH_TEAM_CODES, useCreatePartner, usePartnerCategories, usePartnerPickerOptions } from "@/data/partners.ts";
import { useManagers, useMyTeam } from "@/data/users.ts";
import { useBranches } from "@/data/branches.ts";
import { useStates } from "@/data/geography.ts";
import { FieldInput } from "@/pages/onboarding/application/_components/FieldInput.tsx";
import { SECTIONS, fieldApplies, fieldRequired, type Field as FormField, type FormValues } from "@/pages/onboarding/application/fields.ts";

type Props = { onClose: () => void; onCreated?: () => void };

const KIND = "channel" as const;
const TYPE = "other";

/** The partner's own application questions for one section, minus the ones asked on the Account step. */
const take = (sectionId: string, drop: string[] = []): FormField[] =>
  (SECTIONS.find((s) => s.id === sectionId)?.fields ?? [])
    .filter((f) => fieldApplies(f, KIND, TYPE) && !drop.includes(f.key))
    .map((f) => ({ ...f, readOnly: false }));

type Step = { id: string; label: string; title: string; intro: string; fields?: FormField[] };
const STEPS: Step[] = [
  { id: "account", label: "Account", title: "Partner account", intro: "Who the partner is and how they will sign in. The account is active as soon as it is created." },
  { id: "personal", label: "Personal details", title: "1. Personal details", intro: "As they appear on the partner's identity document.", fields: take("personal", ["full_name", "phone", "email"]) },
  { id: "professional", label: "Occupation", title: "2. Occupation & experience", intro: "The partner's current work and relevant experience.", fields: take("professional") },
  { id: "territory", label: "Territory", title: "3. Territory & lead plan", intro: "Where the partner will work and what they expect to refer.", fields: take("territory") },
  { id: "references", label: "References", title: "4. References", intro: "People who can vouch for the partner. They may be contacted for verification.", fields: take("references") },
  { id: "bank", label: "Bank & PAN", title: "5. Bank & payout details", intro: "Needed only for commission payouts. Never write PINs, CVV, OTPs or internet-banking passwords.", fields: take("bank") },
  { id: "commission", label: "Commission", title: "6. Commission preference", intro: "For discussion only — the final rate comes from the approved commission plan and the signed agreement.", fields: take("commission") },
  { id: "documents", label: "Documents", title: "8. Documents checklist", intro: "Tick what the partner has handed over. The files themselves are uploaded from the partner's own application after they sign in.",
    fields: [
      { key: "docs_received", label: "Documents received", type: "multi", span: 2, options: ["Recent photograph", "Identity proof", "Address proof", "PAN / tax details", "Experience / business proof", "GST registration", "Bank proof / cancelled cheque", "Signed partner agreement", "Signed code of conduct / confidentiality undertaking"] },
      { key: "docs_note", label: "Other documents or notes", type: "text", span: 2 },
    ] },
  { id: "assign", label: "Assign & declare", title: "Branch, Relationship Manager and declaration", intro: "Pick the branch first; the Relationship Manager list then shows only RMs of that branch.", fields: take("declaration") },
  { id: "review", label: "Review", title: "Review", intro: "Check everything, then create the partner. Use Edit to change anything." },
];

const maskAccount = (s: string) => (s.length > 4 ? "•".repeat(s.length - 4) + s.slice(-4) : s);

export default function PartnerCreateWizard({ onClose, onCreated }: Props) {
  const categories = usePartnerCategories();
  const { data: parents } = usePartnerPickerOptions();
  const { data: people } = useManagers();
  const team = useMyTeam();
  const { data: branches } = useBranches();
  const states = useStates();
  const createPartner = useCreatePartner();

  const [v, setV] = useState<FormValues>({ password: generateStrongPassword() });
  const [categoryCode, setCategoryCode] = useState("");
  const [parentId, setParentId] = useState("");
  const [branchId, setBranchId] = useState("");
  const [rmId, setRmId] = useState("");
  const [showAllRm, setShowAllRm] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: string; email: string; password: string; name: string } | null>(null);
  const [saved, setSaved] = useState<boolean | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const set = (k: string, val: string | boolean) => setV((p) => ({ ...p, [k]: val }));
  const stateNames = useMemo(() => (states.data ?? []).map((s) => s.name), [states.data]);
  const cur = STEPS[step];

  const categoryOptions = (categories.data ?? []).filter((c) => !BRANCH_TEAM_CODES.includes(c.code)).map((c) => ({ value: c.code, label: c.name }));
  const categoryName = categories.data?.find((c) => c.code === categoryCode)?.name ?? "";
  const isSubPartner = ["BRANCH_DSA", "CONNECTOR"].includes(categoryCode);

  // ── Relationship Managers only, narrowed by the branch chosen first ──
  const rolesOf = useMemo(() => new Map((team.data ?? []).map((m) => [m.id, m.roles ?? []])), [team.data]);
  const isRm = (m: { id: string; designation: string | null }) =>
    (rolesOf.get(m.id) ?? []).some((r) => /relationship manager|\bRM\b/i.test(r)) || /relationship manager/i.test(m.designation ?? "");
  const allRms = useMemo(() => (people ?? []).filter(isRm).sort((a, b) => a.name.localeCompare(b.name)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [people, rolesOf]);
  const rmsHere = branchId && !showAllRm ? allRms.filter((m) => m.orgUnitId === branchId) : allRms;
  const rm = (people ?? []).find((m) => m.id === rmId);
  const branchName = (branches ?? []).find((b) => b.id === branchId)?.name ?? "";

  // ── validation (the same rules the partner's own application uses) ──
  const check = (s: Step): Record<string, string> => {
    const e: Record<string, string> = {};
    if (s.id === "account") {
      if (String(v.full_name ?? "").trim().length < 2) e.full_name = "Enter the partner's full name";
      if (!/^[6-9]\d{9}$/.test(String(v.phone ?? ""))) e.phone = "Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9";
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(v.email ?? "").trim())) e.email = "Enter a valid email, like name@example.com";
      if (String(v.password ?? "").length < 8) e.password = "The password needs at least 8 characters";
      if (!categoryCode) e.category = "Pick the partner category";
    }
    for (const f of s.fields ?? []) {
      const raw = v[f.key];
      const empty = raw === undefined || raw === "" || raw === false;
      if (fieldRequired(f, KIND, TYPE) && empty) { e[f.key] = f.type === "checkbox" ? "This confirmation is required" : "Required"; continue; }
      if (!empty && f.pattern && typeof raw === "string" && !f.pattern.test(f.upper ? raw.toUpperCase() : raw)) e[f.key] = f.patternMessage ?? "Invalid value";
    }
    return e;
  };
  const errors = tried ? check(cur) : {};

  const go = (i: number) => { setStep(i); setTried(false); setError(null); };
  const next = () => {
    setTried(true);
    if (Object.keys(check(cur)).length) return;
    const n = Math.min(step + 1, STEPS.length - 1);
    setStep(n); setReached((r) => Math.max(r, n)); setTried(false); setError(null);
  };

  const payload = (): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) if (k !== "password" && val !== undefined && val !== "" && val !== false) out[k] = val;
    out.category = categoryName;
    if (branchName) out.branch_name = branchName;
    if (rm) out.rm_name = rm.name;
    out.created_by_staff = true;
    out.received_at = new Date().toISOString();
    return out;
  };

  const saveProfile = async (id: string): Promise<boolean> => {
    setSaveError(null);
    const { error: e } = await requireSupabase().rpc("save_partner_profile" as never, { p_partner_id: id, p_form: payload() } as never);
    if (e) { setSaved(false); setSaveError(toAppError(e).message); return false; }
    setSaved(true);
    return true;
  };

  const submit = async () => {
    for (let i = 0; i < STEPS.length - 1; i++) {
      if (Object.keys(check(STEPS[i])).length) { setStep(i); setTried(true); setError(`Step ${i + 1} (${STEPS[i].label}) still needs attention.`); return; }
    }
    setBusy(true); setError(null);
    try {
      const r = await createPartner.mutateAsync({
        fullName: String(v.full_name).trim(), email: String(v.email).trim(), phone: String(v.phone), password: String(v.password),
        businessName: String(v.business_name ?? "").trim() || undefined, categoryCode,
        relationshipManagerEmployeeId: rmId || undefined, parentPartnerId: parentId || undefined, orgUnitId: branchId || undefined,
      });
      setCreated({ id: r.partnerId, email: r.email, password: String(v.password), name: String(v.full_name) });
      notify.success(`Partner ${String(v.full_name)} created`);
      onCreated?.();
      await saveProfile(r.partnerId);
    } catch (e) {
      setError(toAppError(e).message);
      notify.error(e, "Could not create the partner");
    } finally { setBusy(false); }
  };

  const copyCreds = async () => {
    if (!created) return;
    await navigator.clipboard.writeText(`Email: ${created.email}\nPassword: ${created.password}`);
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  };

  const reset = () => {
    setV({ password: generateStrongPassword() }); setCategoryCode(""); setParentId(""); setBranchId(""); setRmId(""); setShowAllRm(false);
    setStep(0); setReached(0); setTried(false); setBusy(false); setError(null); setCreated(null); setSaved(null); setSaveError(null);
  };
  const leave = () => { if (busy) return; onClose(); };

  const rows = (s: Step): Array<{ k: string; v: string }> => {
    const out: Array<{ k: string; v: string }> = [];
    if (s.id === "account") {
      out.push({ k: "Full name", v: String(v.full_name ?? "") }, { k: "Mobile", v: String(v.phone ?? "") }, { k: "Email", v: String(v.email ?? "") }, { k: "Category", v: categoryName });
      if (parentId) out.push({ k: "Master DSA", v: (parents ?? []).find((p) => p.id === parentId)?.full_name ?? "" });
    }
    for (const f of s.fields ?? []) {
      if (f.type === "checkbox") continue;
      const raw = v[f.key];
      if (raw === undefined || raw === "" || raw === false) continue;
      let text = f.type === "multi" ? String(raw).split("|").join(", ") : String(raw);
      if (f.key === "account_number") text = maskAccount(text);
      out.push({ k: f.label, v: text });
    }
    if (s.id === "assign") { if (branchName) out.push({ k: "Branch", v: branchName }); if (rm) out.push({ k: "Relationship Manager", v: rm.name }); }
    return out;
  };

  const fieldGrid = (fields: FormField[]) => (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {fields.map((f) => (
        <FieldInput key={f.key} field={f} required={fieldRequired(f, KIND, TYPE)} value={v[f.key]} error={errors[f.key]} states={stateNames}
          onChange={(x) => set(f.key, x)} values={v} errors={errors} onCell={(k, x) => set(k, x)} />
      ))}
    </div>
  );

  return (
    <div className="content-container space-y-5 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Create Partner"
        subtitle={created ? "Partner created" : `Step ${step + 1} of ${STEPS.length} — ${cur.label}`}
        icon={Handshake} iconColor="oklch(0.65 0.14 65)"
        actions={<Button type="button" variant="ghost" size="sm" disabled={busy} onClick={leave} className="cursor-pointer gap-1.5 text-xs"><ChevronLeft className="size-3.5" /> Back to partners</Button>}
      />
      <div className="mx-auto w-full max-w-5xl overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        {created ? (
          <div className="space-y-5 px-6 py-8">
            <div className="flex flex-col items-center text-center">
              <CheckCircle2 className="mb-3 size-11 text-success" />
              <p className="text-base font-semibold">Partner account created</p>
              <p className="mt-1 max-w-md text-xs text-muted-foreground">Share these sign-in details with {created.name} directly. The password is not shown again after you leave this page.</p>
            </div>
            <div className="mx-auto max-w-md space-y-2 rounded-xl border border-border bg-muted/40 p-4 font-mono text-sm">
              <div className="flex items-center justify-between gap-3"><span className="font-sans text-xs text-muted-foreground">Email</span><span>{created.email}</span></div>
              <div className="flex items-center justify-between gap-3"><span className="font-sans text-xs text-muted-foreground">Password</span><span>{created.password}</span></div>
            </div>
            <div className="mx-auto max-w-md space-y-2 text-xs">
              {saved === true && <p className="flex items-center gap-1.5 rounded-lg border border-border bg-muted/50 px-3 py-2"><Check className="size-3.5 text-success" /> The full partner form is saved on the partner.</p>}
              {saved === false && (
                <div className="space-y-1.5 rounded-lg border border-danger-border bg-danger-bg px-3 py-2 text-danger">
                  <p className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> The partner was created, but the form could not be saved on them: {saveError}</p>
                  <Button type="button" size="sm" disabled={busy} className="cursor-pointer" onClick={async () => { setBusy(true); await saveProfile(created.id); setBusy(false); }}>Try saving the form again</Button>
                </div>
              )}
            </div>
            <div className="flex flex-wrap justify-center gap-3">
              <Button type="button" variant="outline" className="cursor-pointer gap-1.5" onClick={() => void copyCreds()}>{copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? "Copied" : "Copy email & password"}</Button>
              <Button type="button" variant="outline" className="cursor-pointer" onClick={reset}>Create another</Button>
              <Button type="button" className="cursor-pointer" onClick={onClose}>Done</Button>
            </div>
          </div>
        ) : (
          <form className="flex flex-col" noValidate onSubmit={(e) => { e.preventDefault(); if (step < STEPS.length - 1) next(); }}>
            <StageStepper steps={STEPS} index={step} reached={reached} onGo={go} label="Partner form stages" />
            <div className="min-h-[26rem] space-y-5 px-5 py-6 sm:px-8">
              {error && <FormError>{error}</FormError>}
              <div>
                <h2 className="text-base font-semibold">{cur.title}</h2>
                <p className="text-xs text-muted-foreground">{cur.intro}</p>
              </div>

              {cur.id === "account" && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Full name" required error={errors.full_name}><Input value={String(v.full_name ?? "")} onChange={(e) => set("full_name", e.target.value)} placeholder="Ravi Kumar" autoComplete="off" aria-label="Full name" /></Field>
                  <Field label="Mobile number" required error={errors.phone}><Input value={String(v.phone ?? "")} onChange={(e) => set("phone", e.target.value.replace(/\D/g, "").slice(0, 10))} inputMode="tel" placeholder="9876543210" aria-label="Mobile number" /></Field>
                  <Field label="Email" required error={errors.email}><Input type="email" value={String(v.email ?? "")} onChange={(e) => set("email", e.target.value)} placeholder="ravi@example.com" aria-label="Email" /></Field>
                  <Field label="Password" required error={errors.password} hint="The account is active at once with this password — give it to the partner directly.">
                    <div className="flex gap-2">
                      <Input type={showPw ? "text" : "password"} value={String(v.password ?? "")} onChange={(e) => set("password", e.target.value)} className="font-mono" aria-label="Password" />
                      <Button type="button" variant="outline" size="icon" title={showPw ? "Hide" : "Show"} className="shrink-0 cursor-pointer" onClick={() => setShowPw((x) => !x)}>{showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</Button>
                      <Button type="button" variant="outline" size="icon" title="Generate a new password" className="shrink-0 cursor-pointer" onClick={() => set("password", generateStrongPassword())}><Dices className="size-4" /></Button>
                    </div>
                  </Field>
                  <Field label="Partner category" required error={errors.category}>
                    <Combobox options={categoryOptions} value={categoryCode} onChange={(x) => { setCategoryCode(x); setParentId(""); }} placeholder="Select category" searchPlaceholder="Search categories…" loading={categories.isLoading} />
                  </Field>
                  {isSubPartner && (
                    <Field label="Master DSA (parent)" hint="Branch DSAs and connectors usually report to a Master DSA — leave empty if this one works independently.">
                      <Combobox options={(parents ?? []).map((p) => ({ value: p.id, label: p.full_name, hint: p.partner_code }))} value={parentId} onChange={setParentId} placeholder="No parent — operates independently" searchPlaceholder="Search partners…" />
                    </Field>
                  )}
                </div>
              )}

              {cur.fields && cur.id !== "assign" && fieldGrid(cur.fields)}

              {cur.id === "assign" && (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-testid="assign-partner-rm">
                    <Field label="1. Branch" hint="Pick the branch first — it narrows the Relationship Manager list.">
                      <Combobox
                        options={(branches ?? []).map((b) => ({ value: b.id, label: b.name, hint: b.code }))}
                        value={branchId} onChange={(x) => { setBranchId(x); setRmId(""); }} placeholder="Any branch" searchPlaceholder="Search branches…"
                      />
                    </Field>
                    <Field label="2. Relationship Manager" hint={rmsHere.length === 0 ? "No Relationship Manager in this branch yet." : `${rmsHere.length} Relationship Manager${rmsHere.length === 1 ? "" : "s"} ${branchId && !showAllRm ? "in this branch" : "in all branches"} — only people who hold that role are listed.`}>
                      <Combobox
                        options={rmsHere.map((m) => ({ value: m.id, label: m.name, hint: [m.designation, m.unitName].filter(Boolean).join(" · ") || undefined }))}
                        value={rmId} onChange={setRmId} placeholder="No RM assigned" searchPlaceholder="Search Relationship Managers…" emptyText="No Relationship Manager here."
                      />
                      {branchId && (
                        <button type="button" className="cursor-pointer text-[11px] text-primary hover:underline" onClick={() => setShowAllRm((x) => !x)}>
                          {showAllRm ? "Show only this branch's RMs" : "Show RMs from every branch"}
                        </button>
                      )}
                    </Field>
                  </div>
                  <section className="space-y-3 border-t border-border pt-4">
                    <h3 className="text-sm font-semibold">7. Declaration & consent</h3>
                    {fieldGrid(cur.fields ?? [])}
                  </section>
                </>
              )}

              {cur.id === "review" && (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {STEPS.slice(0, -1).map((s, si) => {
                    const r = rows(s);
                    return (
                      <section key={s.id} className="rounded-xl border border-border bg-card p-3.5">
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{s.label}</h3>
                          <button type="button" onClick={() => go(si)} className="cursor-pointer text-xs font-medium text-primary hover:underline">Edit</button>
                        </div>
                        <dl className="divide-y divide-border/60">
                          {r.length ? r.map((x) => (
                            <div key={x.k} className="flex items-start justify-between gap-4 py-1 text-xs"><dt className="shrink-0 text-muted-foreground">{x.k}</dt><dd className="min-w-0 text-right font-medium">{x.v}</dd></div>
                          )) : <p className="py-1 text-xs text-muted-foreground">Nothing entered.</p>}
                        </dl>
                      </section>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="sticky bottom-0 z-20 flex items-center gap-3 border-t border-border bg-card/95 px-5 py-3.5 backdrop-blur sm:px-8">
              <Button type="button" variant="outline" disabled={busy} onClick={leave} className="cursor-pointer">Cancel</Button>
              <span className="flex-1" />
              {step > 0 && <Button type="button" variant="outline" disabled={busy} onClick={() => go(step - 1)} className="cursor-pointer gap-1"><ChevronLeft className="size-4" /> Back</Button>}
              {step < STEPS.length - 1
                ? <Button type="submit" className="cursor-pointer gap-1">Next <ChevronRight className="size-4" /></Button>
                : <Button type="button" disabled={busy} onClick={() => void submit()} className="cursor-pointer gap-1.5">{busy ? <Loader2 className="size-4 animate-spin" /> : <Handshake className="size-4" />}{busy ? "Creating…" : "Create partner"}</Button>}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
