import { useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { useStates } from "@/data/geography.ts";
import { usePermissions } from "@/hooks/use-iam.ts";
import { toAppError } from "@/lib/errors.ts";
import { ROLE_LABEL, useCandidateSensitive, useCreateCandidate, useRequest, useUpdateCandidate, type Candidate } from "@/data/hr-recruitment.ts";
import { FieldInput } from "@/pages/onboarding/application/_components/FieldInput.tsx";
import { DOC_CHECKLIST, EMPLOYEE_SECTIONS, splitForm } from "../fields.ts";

type Values = Record<string, string | boolean | undefined>;

/**
 * Employee application & personal-information form. Used to register a new
 * candidate against an authorised vacancy, or to edit one that already exists.
 * Bank, family and nominee sections only appear for HR / Head Office — a branch
 * manager can record the basics but never sees or writes those.
 */
export default function CandidateFormDialog({ open, onClose, requestId, candidate }: {
  open: boolean; onClose: () => void; requestId?: string; candidate?: Candidate;
}) {
  const p = usePermissions();
  const canSensitive = p.isSuperAdmin || p.can("hr_recruit", "edit");
  const states = useStates();
  const create = useCreateCandidate();
  const update = useUpdateCandidate();
  const sens = useCandidateSensitive(candidate?.id, canSensitive && !!candidate);
  // Branch and position come from the vacancy the candidate is applying against.
  const req = useRequest(requestId ?? candidate?.request_id);

  const initial = useMemo<Values>(() => ({
    full_name: candidate?.full_name ?? "", phone: candidate?.phone ?? "", email: candidate?.email ?? "",
    source: candidate?.source ?? "",
    ...(req.data ? {
      branch_location: req.data.org_units?.name ?? "",
      position_applied: ROLE_LABEL[req.data.role_type] ?? req.data.role_type,
      expected_joining: req.data.proposed_joining_date ?? "",
    } : {}),
    application_date: new Date().toISOString().slice(0, 10),
    ...(candidate?.form_data as Values | undefined),
    ...(sens.data as Values | undefined),
  }), [candidate?.id, sens.data, req.data?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return open ? (
    <FormBody key={(candidate?.id ?? "new") + (sens.data ? "s" : "") + (req.data ? "r" : "")} initial={initial} states={states.data?.map((s) => s.name) ?? []}
      onClose={onClose} canSensitive={canSensitive} requestId={requestId} candidate={candidate} create={create} update={update} />
  ) : null;
}

function FormBody({ initial, states, onClose, canSensitive, requestId, candidate, create, update }: {
  initial: Values; states: string[]; onClose: () => void; canSensitive: boolean; requestId?: string; candidate?: Candidate;
  create: ReturnType<typeof useCreateCandidate>; update: ReturnType<typeof useUpdateCandidate>;
}) {
  const [v, setV] = useState<Values>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: string, val: string | boolean) => { setV((p) => ({ ...p, [k]: val })); setErrors((e) => { const n = { ...e }; delete n[k]; return n; }); };
  const docs = ((v.docs_submitted as string) ?? "").split("|").filter(Boolean);

  const toggleDoc = (d: string, on: boolean) => set("docs_submitted", (on ? [...docs, d] : docs.filter((x) => x !== d)).join("|"));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const name = String(v.full_name ?? "").trim();
    if (name.length < 2) errs.full_name = "Required";
    if (!/^[6-9]\d{9}$/.test(String(v.phone ?? ""))) errs.phone = "Enter a valid 10-digit mobile number";
    if (v.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(v.email))) errs.email = "Enter a valid email";
    for (const s of EMPLOYEE_SECTIONS) {
      if (s.sensitive && !canSensitive) continue;
      for (const f of s.fields) {
        if (f.grid) continue;
        const val = v[f.key];
        if (typeof val === "string" && val && f.pattern && !f.pattern.test(f.upper ? val.toUpperCase() : val)) errs[f.key] = f.patternMessage ?? "Invalid";
      }
    }
    setErrors(errs);
    if (Object.keys(errs).length) { toast.error("Please fix the highlighted fields"); return; }

    const { full_name: _n, phone: _p, email: _e, source: _s, ...rest } = v;
    void _n; void _p; void _e; void _s;
    const { form, sensitive } = splitForm(rest);
    const onError = (err: unknown) => toast.error("Could not save", { description: toAppError(err).message });

    if (candidate) {
      update.mutate({ id: candidate.id, form, sensitive: canSensitive && Object.keys(sensitive).length ? sensitive : null }, {
        onSuccess: () => { toast.success("Candidate updated"); onClose(); }, onError,
      });
    } else {
      create.mutate({
        requestId: requestId!, name, phone: String(v.phone), email: String(v.email ?? ""), source: String(v.source ?? ""),
        form, sensitive: canSensitive ? sensitive : {},
      }, { onSuccess: () => { toast.success("Candidate registered"); onClose(); }, onError });
    }
  };

  const busy = create.isPending || update.isPending;

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{candidate ? `Edit ${candidate.full_name}` : "Register a candidate"}</DialogTitle>
          <DialogDescription>
            Employee application & personal information form. Nobody is promised a position — selection and offer need Head Office approval.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="space-y-6">
          <section className="grid gap-4 sm:grid-cols-2">
            <FieldInput required value={v.full_name} error={errors.full_name} states={states} onChange={(x) => set("full_name", x)}
              field={{ key: "full_name", label: "Full name", type: "text" }} />
            <FieldInput required value={v.phone} error={errors.phone} states={states} onChange={(x) => set("phone", x)}
              field={{ key: "phone", label: "Primary mobile number", type: "tel" }} />
            <FieldInput required={false} value={v.email} error={errors.email} states={states} onChange={(x) => set("email", x)}
              field={{ key: "email", label: "Personal email address", type: "email" }} />
            <FieldInput required={false} value={v.source} states={states} onChange={(x) => set("source", x)}
              field={{ key: "source", label: "Source of application", type: "select", options: ["Referral", "Walk-in", "Job portal", "Social media", "Branch sourcing", "Other"] }} />
          </section>

          {EMPLOYEE_SECTIONS.filter((s) => !s.legacy && (!s.sensitive || canSensitive)).map((s) => (
            <section key={s.id} className="space-y-3 rounded-xl border p-4">
              <div>
                <h3 className="text-sm font-semibold">{s.title}</h3>
                {s.description && <p className="text-xs text-muted-foreground">{s.description}</p>}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {s.fields.map((f) => (
                  <FieldInput key={f.key} field={f} required={false} value={v[f.key]} error={errors[f.key]} states={states} onChange={(x) => set(f.key, x)}
                    values={v} errors={errors} onCell={(k, x) => set(k, x)} />
                ))}
              </div>
            </section>
          ))}

          <section className="space-y-3 rounded-xl border p-4">
            <h3 className="text-sm font-semibold">Documents submitted for verification</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {DOC_CHECKLIST.map((d) => (
                <div key={d} className="flex items-center gap-2">
                  <Checkbox id={`doc-${d}`} checked={docs.includes(d)} onCheckedChange={(c) => toggleDoc(d, c === true)} />
                  <Label htmlFor={`doc-${d}`} className="text-sm font-normal">{d}</Label>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">Tick what was handed over. The files themselves are stored securely by HR.</p>
          </section>

          {!canSensitive && <p className="text-xs text-muted-foreground">Bank, family and insurance-nominee details are recorded by HR.</p>}

          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} {candidate ? "Save changes" : "Register candidate"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

