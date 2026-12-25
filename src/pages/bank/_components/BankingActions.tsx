/**
 * Banking desk row actions — the buttons the three banking queues were missing.
 *
 *   Submit to lender    a login-ready file → pick the lender, record the login reference
 *   Update bank stage   move a logged-in file through the lender's stages; record the
 *                       sanction when it arrives, or the reason when it is rejected
 *   Record disbursement customer acceptance of the sanction, then each payout (full / tranche)
 *
 * Phase 7: Bank Login Workflow → Track Processing → Sanction Process → Disbursement Process.
 */
import { useEffect, useMemo, useState } from "react";
import { Send, Workflow, Banknote, Landmark, TrendingUp, CheckCircle2, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Combobox } from "@/components/ui/combobox.tsx";
import { FormModal, FormFooter, FormError, Field } from "@/components/ui/form-modal.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { formatCurrency } from "@/data/client.ts";
import { agreementState, lenderTypeLabel, useLenders } from "@/data/lenders.ts";
import {
  BANK_STATUSES, useAcceptSanction, useWorkflowState, useBankLogin, useRecordBankStage, useRecordDisbursement, useRecordSanction,
  useSanction, useSubmitToLender,
} from "@/data/banking.ts";
import type { BankingQueueRow } from "@/data/queues.ts";
import { DisbursementSteps } from "./DisbursementSteps.tsx";

/**
 * Days a banking file has been waiting (or is overdue / due) — computed here because
 * `banking_queue()` returns `created_at` and `target_sanction_at`, not a `days_pending`
 * column. The three queue pages used to read `r.days_pending.toFixed(0)`; the function
 * never returned it, so every banking page crashed the moment its first row appeared.
 */
export function waiting(r: BankingQueueRow): { n: number; label: string; overdue: boolean } | null {
  const day = 86_400_000;
  if (r.target_sanction_at) {
    const d = Math.round((new Date(r.target_sanction_at).getTime() - Date.now()) / day);
    return d < 0 ? { n: -d, label: `${-d}d overdue`, overdue: true } : { n: d, label: d === 0 ? "due today" : `due in ${d}d`, overdue: false };
  }
  if (!r.created_at) return null;
  const n = Math.max(0, Math.floor((Date.now() - new Date(r.created_at).getTime()) / day));
  return { n, label: `${n}d waiting`, overdue: false };
}

const today = () => new Date().toISOString().slice(0, 10);
const num = (s: string) => (s.trim() === "" ? null : Number(s));
const TERMINAL = ["rejected", "withdrawn", "expired"];

type Which = "submit" | "stage" | "disburse" | null;

export function BankingRowActions({ row, canEdit, canApprove }: { row: BankingQueueRow; canEdit: boolean; canApprove: boolean }) {
  const [which, setWhich] = useState<Which>(null);
  if (!canEdit) return null;

  const status = row.bank_status;
  const canSubmit = !status && row.stage === "login_ready";
  const canStage = !!status && !TERMINAL.includes(status);
  const sanctioned = status === "sanctioned" || (row.sanctioned_amount ?? 0) > 0;
  const canDisburse = sanctioned && (row.disbursed_amount ?? 0) < (row.sanctioned_amount ?? Infinity);

  return (
    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
      {canSubmit && <Button size="sm" className="h-7 gap-1.5 px-2.5 text-xs cursor-pointer" onClick={() => setWhich("submit")}><Send className="size-3.5" /> Submit to lender</Button>}
      {canStage && <Button size="sm" variant="outline" className="h-7 gap-1.5 px-2.5 text-xs cursor-pointer" onClick={() => setWhich("stage")}><Workflow className="size-3.5" /> Update stage</Button>}
      {canDisburse && <Button size="sm" variant="outline" className="h-7 gap-1.5 px-2.5 text-xs cursor-pointer" onClick={() => setWhich("disburse")}><Banknote className="size-3.5" /> Disbursement</Button>}
      {which === "submit" && <SubmitDialog row={row} onClose={() => setWhich(null)} />}
      {which === "stage" && <StageDialog row={row} canApprove={canApprove} onClose={() => setWhich(null)} />}
      {which === "disburse" && <DisbursementDialog row={row} onClose={() => setWhich(null)} />}
    </div>
  );
}

// ── Submit to lender ─────────────────────────────────────────────────────────

function SubmitDialog({ row, onClose }: { row: BankingQueueRow; onClose: () => void }) {
  const submit = useSubmitToLender();
  const lenders = useLenders();
  const [lenderId, setLenderId] = useState("");
  const [ref, setRef] = useState("");
  const [loginMode, setLoginMode] = useState("self_portal");
  const [amount, setAmount] = useState(row.requested_amount != null ? String(row.requested_amount) : "");
  const [tenure, setTenure] = useState("");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const usable = useMemo(() => (lenders.data ?? []).filter((l) => l.is_active), [lenders.data]);
  const chosen = usable.find((l) => l.id === lenderId);
  const ag = chosen ? agreementState(chosen.agreement_valid_till).state : null;
  const options = usable
    .sort((a, b) => Number(b.is_empanelled) - Number(a.is_empanelled) || a.name.localeCompare(b.name))
    .map((l) => ({ value: l.id, label: l.name, hint: `${lenderTypeLabel(l.lender_type)}${l.is_empanelled ? "" : " · not empanelled"}` }));

  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!lenderId) errs.lender = "Pick the bank or lender";
    if (ref.trim().length < 3) errs.ref = "Enter the login reference number the lender's portal gave (at least 3 characters)";
    const a = num(amount);
    if (a !== null && (!Number.isFinite(a) || a <= 0)) errs.amount = "Enter an amount greater than zero";
    const t = num(tenure);
    if (t !== null && (!Number.isInteger(t) || t < 1 || t > 600)) errs.tenure = "Enter whole months between 1 and 600";
    setErrors(errs);
    if (Object.keys(errs).length) { setError("Please fix the highlighted fields."); return; }
    try {
      await submit.mutateAsync({ applicationId: row.application_id, lenderId, loginReference: ref.trim(), amount: a, tenureMonths: t, notes: notes.trim() || null, loginMode });
      notify.success(`${row.application_number} submitted to ${chosen?.name ?? "the lender"}`, "Track it under Lender Tracking.");
      onClose();
    } catch (err) {
      setError(toAppError(err).message);
    }
  };

  return (
    <FormModal open onClose={onClose} busy={submit.isPending} icon={Send} title="Submit to lender" subtitle={`${row.application_number} · ${row.customer_name}`}>
      <form onSubmit={(e) => void go(e)} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {error && <FormError>{error}</FormError>}
        <Field label="Bank / lender" required error={errors.lender} hint={usable.length === 0 && !lenders.isLoading ? "No active lenders — add one in the Bank Master first." : undefined}>
          <Combobox options={options} value={lenderId} onChange={(v) => { setLenderId(v); setErrors((x) => ({ ...x, lender: "" })); }} loading={lenders.isLoading} placeholder="Select the lender" searchPlaceholder="Search lenders…" emptyText="No matching lender." />
        </Field>
        {chosen && (!chosen.is_empanelled || ag === "expired") && (
          <p role="note" className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-bg px-3 py-2 text-xs text-warning-fg">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {!chosen.is_empanelled ? "This lender is not marked as empanelled — confirm there is a signed DSA agreement before logging in." : "This lender's DSA agreement has expired — renew it before logging in."}
          </p>
        )}
        <Field label="How is it being logged in?">
          <Select value={loginMode} onValueChange={setLoginMode}>
            <SelectTrigger className="h-9 w-full text-sm" aria-label="Login method"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="self_portal">Self login on the bank's portal</SelectItem>
              <SelectItem value="banker_email">Sent to the banker by email</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="Login reference number" required error={errors.ref} hint="From the lender's portal or the banker's acknowledgement. Email dispatch alone is not a login.">
          <Input value={ref} onChange={(e) => { setRef(e.target.value); setErrors((x) => ({ ...x, ref: "" })); }} placeholder="HDFC/LAP/2026/118842" autoComplete="off" className="h-9 font-mono text-sm" aria-invalid={!!errors.ref} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Amount submitted (₹)" error={errors.amount} hint={row.requested_amount ? `Customer asked for ${formatCurrency(row.requested_amount)}` : undefined}>
            <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="numeric" className="h-9 text-sm" aria-invalid={!!errors.amount} />
          </Field>
          <Field label="Tenure (months)" error={errors.tenure}>
            <Input value={tenure} onChange={(e) => setTenure(e.target.value)} inputMode="numeric" placeholder="240" className="h-9 text-sm" aria-invalid={!!errors.tenure} />
          </Field>
        </div>
        <Field label="Notes"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-16 text-sm" placeholder="RM spoken to, anything the next person should know" /></Field>
        <FormFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={submit.isPending} className="flex-1 cursor-pointer">Cancel</Button>
          <Button type="submit" disabled={submit.isPending} className="flex-1 cursor-pointer">{submit.isPending ? "Submitting…" : "Submit to lender"}</Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}

// ── Update stage / record sanction ───────────────────────────────────────────

function StageDialog({ row, canApprove, onClose }: { row: BankingQueueRow; canApprove: boolean; onClose: () => void }) {
  const login = useBankLogin(row.application_id);
  const stage = useRecordBankStage();
  const sanction = useRecordSanction();
  const [status, setStatus] = useState("");
  const [remarks, setRemarks] = useState("");
  const [s, setS] = useState({ amount: "", tenure: "", rate: "", rateType: "floating", on: today(), until: "", ref: "", fee: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const busy = stage.isPending || sanction.isPending;
  const isSanction = status === "sanctioned";

  useEffect(() => { if (login.data && !status) setS((x) => ({ ...x, amount: x.amount || (login.data!.submitted_amount != null ? String(login.data!.submitted_amount) : ""), tenure: x.tenure || (login.data!.submitted_tenure_months != null ? String(login.data!.submitted_tenure_months) : "") })); }, [login.data, status]);

  const choices = BANK_STATUSES.filter((o) => o.value !== login.data?.status);
  const ss = (p: Partial<typeof s>) => { setS((x) => ({ ...x, ...p })); setErrors({}); };

  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!login.data) return;
    const errs: Record<string, string> = {};
    if (!status) errs.status = "Pick the lender's new stage";
    if (["rejected", "withdrawn"].includes(status) && remarks.trim().length < 5) errs.remarks = "Give the reason (at least a few words)";
    if (isSanction) {
      const amt = num(s.amount), ten = num(s.tenure), rate = num(s.rate), fee = num(s.fee);
      if (amt === null || !Number.isFinite(amt) || amt <= 0) errs.amount = "Enter the sanctioned amount";
      if (ten === null || !Number.isInteger(ten) || ten < 1 || ten > 600) errs.tenure = "Enter the sanctioned tenure in whole months";
      if (rate === null || !Number.isFinite(rate) || rate <= 0 || rate > 60) errs.rate = "Enter the interest rate, like 9.25";
      if (fee !== null && (!Number.isFinite(fee) || fee < 0)) errs.fee = "Fee can't be negative";
      if (!s.on) errs.on = "Give the sanction date";
      if (s.until && s.until < s.on) errs.until = "The sanction can't be valid for a date before it was issued";
      if (!canApprove) errs.status = "Recording a sanction needs banking approval permission — ask your Banking Manager.";
    }
    setErrors(errs);
    if (Object.keys(errs).length) { setError("Please fix the highlighted fields."); return; }
    try {
      if (isSanction) {
        await sanction.mutateAsync({
          bankLoginId: login.data.id, amount: Number(s.amount), tenureMonths: Number(s.tenure), rate: Number(s.rate), sanctionedOn: s.on,
          validUntil: s.until || null, reference: s.ref.trim() || null, fee: num(s.fee), rateType: s.rateType,
        });
        notify.success(`Sanction recorded for ${row.application_number}`, "The customer can now accept it; then record the disbursement.");
      } else {
        await stage.mutateAsync({ bankLoginId: login.data.id, status, remarks: remarks.trim() || null });
        notify.success(`${row.application_number} moved to ${BANK_STATUSES.find((o) => o.value === status)?.label ?? status}`);
      }
      onClose();
    } catch (err) {
      setError(toAppError(err).message);
    }
  };

  return (
    <FormModal open onClose={onClose} busy={busy} size="md" icon={Workflow} title="Update bank stage" subtitle={`${row.application_number} · ${row.customer_name}${row.lender_name ? ` · ${row.lender_name}` : ""}`}>
      <form onSubmit={(e) => void go(e)} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {error && <FormError>{error}</FormError>}
        {login.isLoading ? <p className="text-sm text-muted-foreground">Loading the bank login…</p> : !login.data ? (
          <FormError>This file has no bank login yet. Submit it to a lender first.</FormError>
        ) : (
          <>
            <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              Now: <strong className="text-foreground">{BANK_STATUSES.find((o) => o.value === login.data!.status)?.label ?? login.data.status}</strong>
              {login.data.login_reference ? <> · reference <span className="font-mono">{login.data.login_reference}</span></> : null}
            </p>
            <Field label="Lender's new stage" required error={errors.status}>
              <Select value={status} onValueChange={(v) => { setStatus(v); setErrors({}); setError(null); }}>
                <SelectTrigger className="h-9 w-full text-sm" aria-invalid={!!errors.status}><SelectValue placeholder="Select the stage" /></SelectTrigger>
                <SelectContent>{choices.map((o) => <SelectItem key={o.value} value={o.value}><span>{o.label}</span><span className="ml-2 text-xs text-muted-foreground">{o.hint}</span></SelectItem>)}</SelectContent>
              </Select>
            </Field>

            {isSanction ? (
              <fieldset className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
                <legend className="flex items-center gap-1.5 px-1 text-xs font-semibold text-muted-foreground"><TrendingUp className="size-3.5" /> Sanction terms</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Sanctioned amount (₹)" required error={errors.amount}><Input value={s.amount} onChange={(e) => ss({ amount: e.target.value })} inputMode="numeric" className="h-9 text-sm" aria-invalid={!!errors.amount} /></Field>
                  <Field label="Tenure (months)" required error={errors.tenure}><Input value={s.tenure} onChange={(e) => ss({ tenure: e.target.value })} inputMode="numeric" className="h-9 text-sm" aria-invalid={!!errors.tenure} /></Field>
                  <Field label="Interest rate (% p.a.)" required error={errors.rate}><Input value={s.rate} onChange={(e) => ss({ rate: e.target.value })} inputMode="decimal" placeholder="9.25" className="h-9 text-sm" aria-invalid={!!errors.rate} /></Field>
                  <Field label="Rate type">
                    <Select value={s.rateType} onValueChange={(v) => ss({ rateType: v })}>
                      <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="floating">Floating</SelectItem><SelectItem value="fixed">Fixed</SelectItem></SelectContent>
                    </Select>
                  </Field>
                  <Field label="Sanctioned on" required error={errors.on}><Input type="date" value={s.on} onChange={(e) => ss({ on: e.target.value })} className="h-9 text-sm" aria-invalid={!!errors.on} /></Field>
                  <Field label="Valid until" error={errors.until} hint="Sanctions lapse; the system alerts before expiry"><Input type="date" value={s.until} onChange={(e) => ss({ until: e.target.value })} className="h-9 text-sm" aria-invalid={!!errors.until} /></Field>
                  <Field label="Sanction letter reference"><Input value={s.ref} onChange={(e) => ss({ ref: e.target.value })} autoComplete="off" className="h-9 font-mono text-sm" /></Field>
                  <Field label="Processing fee (₹)" error={errors.fee}><Input value={s.fee} onChange={(e) => ss({ fee: e.target.value })} inputMode="numeric" className="h-9 text-sm" aria-invalid={!!errors.fee} /></Field>
                </div>
              </fieldset>
            ) : (
              <Field label={["rejected", "withdrawn"].includes(status) ? "Reason" : "Remarks"} required={["rejected", "withdrawn"].includes(status)} error={errors.remarks}>
                <Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} className="min-h-20 text-sm" placeholder="What the lender said, who told you, any query raised" aria-invalid={!!errors.remarks} />
              </Field>
            )}
          </>
        )}
        <FormFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy} className="flex-1 cursor-pointer">Cancel</Button>
          <Button type="submit" disabled={busy || !login.data} className="flex-1 cursor-pointer">{busy ? "Saving…" : isSanction ? "Record sanction" : "Update stage"}</Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}

// ── Customer acceptance + disbursement ───────────────────────────────────────

function DisbursementDialog({ row, onClose }: { row: BankingQueueRow; onClose: () => void }) {
  const q = useSanction(row.application_id);
  const wf = useWorkflowState(row.application_id);
  const accept = useAcceptSanction();
  const disburse = useRecordDisbursement();
  const [amount, setAmount] = useState("");
  const [on, setOn] = useState(today());
  const [utr, setUtr] = useState("");
  const [type, setType] = useState("full");
  const [who, setWho] = useState(row.customer_name);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const s = q.data;
  const remaining = s ? Math.max(0, s.sanctioned_amount - s.disbursed_so_far) : 0;
  useEffect(() => { if (s && !amount) setAmount(String(remaining)); }, [s, remaining, amount]);

  const doAccept = async () => {
    if (!s) return;
    try {
      await accept.mutateAsync({ sanctionId: s.id, notes: "Customer acceptance recorded by the banking desk" });
      notify.success("Customer acceptance recorded");
    } catch (e) { setError(toAppError(e).message); }
  };

  const stage = wf.data?.stage ?? row.stage ?? null;
  const open = stage === "disbursement_initiated" || stage === "partially_disbursed";

  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!s) return;
    const errs: Record<string, string> = {};
    const a = Number(amount);
    if (!amount.trim() || !Number.isFinite(a) || a <= 0) errs.amount = "Enter the amount paid out";
    else if (a > remaining) errs.amount = `Only ${formatCurrency(remaining)} of the sanction is left to disburse`;
    if (!on) errs.on = "Give the date the money was paid";
    if (utr.trim().length < 4) errs.utr = "Enter the UTR / transaction reference from the lender's advice";
    setErrors(errs);
    if (Object.keys(errs).length) { setError("Please fix the highlighted fields."); return; }
    try {
      await disburse.mutateAsync({ sanctionId: s.id, amount: a, disbursedOn: on, utr: utr.trim(), type, beneficiary: who.trim() || null });
      notify.success(`${formatCurrency(a)} disbursement recorded`, a >= remaining ? "The file is fully disbursed — Finance can now raise the invoice." : "Record the next tranche when it is paid.");
      onClose();
    } catch (err) {
      setError(toAppError(err).message);
    }
  };

  return (
    <FormModal open onClose={onClose} busy={disburse.isPending || accept.isPending} icon={Banknote} title="Record disbursement" subtitle={`${row.application_number} · ${row.customer_name}${row.lender_name ? ` · ${row.lender_name}` : ""}`}>
      <form onSubmit={(e) => void go(e)} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {error && <FormError>{error}</FormError>}
        {q.isLoading ? <p className="text-sm text-muted-foreground">Loading the sanction…</p> : !s ? (
          <FormError>No sanction is recorded for this file. Record the sanction first (Update stage → Sanctioned).</FormError>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2 text-center">
              {[["Sanctioned", formatCurrency(s.sanctioned_amount)], ["Disbursed", formatCurrency(s.disbursed_so_far)], ["Left", formatCurrency(remaining)]].map(([k, v]) => (
                <div key={k} className="rounded-lg border border-border bg-muted/30 p-2.5"><p className="text-[11px] text-muted-foreground">{k}</p><p className="text-sm font-semibold tabular-nums">{v}</p></div>
              ))}
            </div>
            {!s.accepted_by_customer && (
              <div role="note" className="space-y-2 rounded-lg border border-warning-border bg-warning-bg p-3 text-sm text-warning-fg">
                <p className="flex items-start gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />The customer has not accepted this sanction yet. Money cannot be disbursed before they do.</p>
                <Button type="button" size="sm" variant="outline" disabled={accept.isPending || !!s.is_expired} className="gap-1.5 text-xs cursor-pointer" onClick={() => void doAccept()}>
                  <CheckCircle2 className="size-3.5" /> {accept.isPending ? "Recording…" : "Record customer acceptance"}
                </Button>
                {s.is_expired && <p className="text-xs">The sanction has expired — it must be renewed by the lender.</p>}
              </div>
            )}
            {s.accepted_by_customer && <DisbursementSteps applicationId={row.application_id} fallbackStage={row.stage} />}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Amount paid out (₹)" required error={errors.amount}><Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="numeric" className="h-9 text-sm" disabled={!open} aria-invalid={!!errors.amount} /></Field>
              <Field label="Paid on" required error={errors.on}><Input type="date" value={on} onChange={(e) => setOn(e.target.value)} className="h-9 text-sm" disabled={!open} aria-invalid={!!errors.on} /></Field>
              <Field label="UTR / reference" required error={errors.utr} hint="From the lender's disbursement advice"><Input value={utr} onChange={(e) => setUtr(e.target.value)} autoComplete="off" className="h-9 font-mono text-sm" disabled={!open} aria-invalid={!!errors.utr} /></Field>
              <Field label="Type">
                <Select value={type} onValueChange={setType} disabled={!open}>
                  <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="full">Full disbursement</SelectItem><SelectItem value="partial">Partial</SelectItem><SelectItem value="tranche">Tranche</SelectItem></SelectContent>
                </Select>
              </Field>
            </div>
            <Field label="Paid to" hint="Customer, builder or seller, as per the advice"><Input value={who} onChange={(e) => setWho(e.target.value)} autoComplete="off" className="h-9 text-sm" disabled={!open} /></Field>
            <p className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground"><Landmark className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />After disbursement, email the banker to confirm the amount, date and reference, and save the confirmation (Mail Confirmation is not built yet — attach it to the file's documents for now).</p>
          </>
        )}
        <FormFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={disburse.isPending} className="flex-1 cursor-pointer">Cancel</Button>
          <Button type="submit" disabled={disburse.isPending || !s || !open} className="flex-1 cursor-pointer">{disburse.isPending ? "Saving…" : "Record disbursement"}</Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}
