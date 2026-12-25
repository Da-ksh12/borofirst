/**
 * Credit assessment + decision drawer.
 *
 * Two RPCs, called in sequence on one submit: `submit_credit_assessment()`
 * writes the risk grade and the server-computed FOIR/LTV/EMI as a new
 * versioned row; `record_credit_decision()` then actually advances the
 * application's workflow stage (forward, back to sales, on hold, or
 * rejected) — submitting an assessment alone moves nothing. See
 * `data/credit.ts` for why FOIR/LTV are never computed here client-side.
 */
import { useState } from "react";
import { useEscapeToClose } from "@/hooks/use-escape.ts";
import { motion, AnimatePresence } from "motion/react";
import {
  X, User, Banknote, ShieldAlert, History, Gauge, AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { usePermissions } from "@/hooks/use-iam.ts";
import { formatCurrency } from "@/data/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { notify } from "@/lib/toast.ts";
import {
  useApplicationCreditContext, useReasonCodes,
  useSubmitCreditAssessment, useRecordCreditDecision,
  type CreditRiskGrade, type CreditDecision,
} from "@/data/credit.ts";

const RISK_GRADES: CreditRiskGrade[] = ["A", "B", "C", "D", "E"];

const DECISIONS: { value: CreditDecision; label: string }[] = [
  { value: "recommended", label: "Recommend" },
  { value: "recommended_with_conditions", label: "Recommend with conditions" },
  { value: "query", label: "Query — send back for documents" },
  { value: "hold", label: "Hold" },
  { value: "declined", label: "Decline" },
];

// `record_credit_decision()` requires a reason code exactly for these three.
const NEEDS_REASON: CreditDecision[] = ["declined", "query", "hold"];
const REASON_TYPE_FOR: Record<string, string> = {
  declined: "rejection", query: "query", hold: "hold",
};

// Only a file actually sitting for credit review can be decided from here.
const DECIDABLE_STAGES = new Set(["credit_review"]);

type Props = {
  applicationId: string | null;
  onClose: () => void;
};

export default function CreditAssessmentDrawer({ applicationId, onClose }: Props) {
  useEscapeToClose(Boolean(applicationId), onClose);
  const perms = usePermissions();
  const canDecide = perms.can("credit", "edit");

  const ctx = useApplicationCreditContext(applicationId ?? undefined);
  const submitAssessment = useSubmitCreditAssessment();
  const recordDecision = useRecordCreditDecision();

  const [riskGrade, setRiskGrade] = useState<CreditRiskGrade | "">("");
  const [decision, setDecision] = useState<CreditDecision | "">("");
  const [proposedEmi, setProposedEmi] = useState("");
  const [interestRate, setInterestRate] = useState("");
  const [tenureMonths, setTenureMonths] = useState("");
  const [eligibleAmount, setEligibleAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [reasonCodeId, setReasonCodeId] = useState("");

  const reasonType = decision && NEEDS_REASON.includes(decision) ? REASON_TYPE_FOR[decision] : null;
  const reasons = useReasonCodes(reasonType ? [reasonType] : []);

  const resetForm = () => {
    setRiskGrade(""); setDecision(""); setProposedEmi(""); setInterestRate("");
    setTenureMonths(""); setEligibleAmount(""); setNotes(""); setReasonCodeId("");
  };

  const handleClose = () => { resetForm(); onClose(); };

  const busy = submitAssessment.isPending || recordDecision.isPending;

  const handleSubmit = async () => {
    if (!applicationId || !riskGrade || !decision) return;
    if (reasonType && !reasonCodeId) {
      notify.error(`A reason is required for "${DECISIONS.find((d) => d.value === decision)?.label}".`);
      return;
    }
    const selectedReason = reasons.data?.find((r) => r.id === reasonCodeId);

    try {
      await submitAssessment.mutateAsync({
        application_id: applicationId,
        risk_grade: riskGrade,
        decision,
        proposed_emi: proposedEmi ? Number(proposedEmi) : null,
        interest_rate: interestRate ? Number(interestRate) : null,
        tenure_months: tenureMonths ? Number(tenureMonths) : null,
        eligible_amount: eligibleAmount ? Number(eligibleAmount) : null,
        decision_notes: notes.trim() || null,
      });
      await recordDecision.mutateAsync({
        application_id: applicationId,
        decision,
        notes: notes.trim() || null,
        reason_code: selectedReason?.code ?? null,
      });
      notify.success("Credit decision recorded", DECISIONS.find((d) => d.value === decision)?.label);
      resetForm();
      handleClose();
    } catch (err) {
      notify.error(toAppError(err).message, "Could not record decision");
    }
  };

  const data = ctx.data;
  const canAct = canDecide && data && DECIDABLE_STAGES.has(data.stage);

  return (
    <AnimatePresence>
      {applicationId && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-40 bg-black/25 backdrop-blur-sm"
            onClick={handleClose}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] as const }}
            className="fixed inset-0 z-50 m-auto flex h-fit max-h-[92vh] w-[94vw] max-w-3xl flex-col overflow-hidden rounded-2xl bg-card shadow-2xl"
          >
            <div
              className="flex-shrink-0 px-5 py-4 border-b border-border"
              style={{ background: "linear-gradient(135deg, color-mix(in oklch, var(--brand-blue) 9%, var(--card)), var(--card))" }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-foreground truncate">
                    {ctx.isLoading ? "Loading…" : data?.customer_name ?? "Unknown"}
                  </h2>
                  <p className="text-xs text-muted-foreground font-mono">{data?.application_number}</p>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {data && <StatusChip status={data.stage} size="sm" />}
                  <button type="button" onClick={handleClose} className="p-1.5 rounded-lg hover:bg-muted cursor-pointer transition-colors">
                    <X className="w-4 h-4 text-muted-foreground" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {ctx.isLoading || !data ? (
                <div className="space-y-3">
                  <Skeleton className="h-20 w-full rounded-xl" />
                  <Skeleton className="h-20 w-full rounded-xl" />
                  <Skeleton className="h-40 w-full rounded-xl" />
                </div>
              ) : (
                <>
                  <Section title="Applicant" icon={User}>
                    <InfoRow label="Profile" value={data.employment?.profile_type ?? "Not declared"} />
                    <InfoRow
                      label={data.employment?.employer_name ? "Employer" : "Business"}
                      value={data.employment?.employer_name ?? data.employment?.business_name ?? "—"}
                    />
                    <InfoRow
                      label="Net income"
                      value={data.employment?.net_monthly_income ? `${formatCurrency(data.employment.net_monthly_income)}/mo` : "Not declared"}
                    />
                  </Section>

                  <Section title="Loan" icon={Banknote}>
                    <InfoRow label="Requested" value={formatCurrency(data.requested_amount)} />
                    <InfoRow label="Property value" value={data.property_value ? formatCurrency(data.property_value) : "N/A"} />
                    <InfoRow label="Tenure" value={data.requested_tenure_months ? `${data.requested_tenure_months} months` : "—"} />
                  </Section>

                  <Section title="Bureau" icon={ShieldAlert}>
                    {data.bureau ? (
                      <>
                        <InfoRow label="Score" value={data.bureau.score_is_nh ? "No history (NH)" : String(data.bureau.score ?? "—")} />
                        <InfoRow label="Outstanding" value={formatCurrency(data.bureau.total_outstanding)} />
                        <InfoRow label="Existing EMI" value={formatCurrency(data.bureau.total_emi)} />
                        <InfoRow label="Overdue" value={formatCurrency(data.bureau.overdue_amount)} />
                      </>
                    ) : (
                      <p className="text-xs text-muted-foreground">Bureau report not pulled yet.</p>
                    )}
                  </Section>

                  {data.assessments.length > 0 && (
                    <Section title="Assessment history" icon={History}>
                      <div className="space-y-2">
                        {data.assessments.map((a) => (
                          <div key={a.id} className="flex items-center justify-between text-xs">
                            <span className="text-muted-foreground">
                              v{a.version}{a.is_current && <span className="ml-1 font-semibold text-foreground">(current)</span>}
                            </span>
                            <span className="flex items-center gap-2">
                              {a.risk_grade && <StatusChip status={`Grade ${a.risk_grade}`} size="sm" hideDot />}
                              {a.foir_percent !== null && <span className="text-muted-foreground">FOIR {a.foir_percent}%</span>}
                              {a.ltv_percent !== null && <span className="text-muted-foreground">LTV {a.ltv_percent}%</span>}
                              {a.decision && <StatusChip status={a.decision} size="sm" />}
                            </span>
                          </div>
                        ))}
                      </div>
                    </Section>
                  )}

                  {!canDecide && (
                    <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" /> You can view this file but not decide it.
                    </p>
                  )}
                  {canDecide && data && !DECIDABLE_STAGES.has(data.stage) && (
                    <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" /> This file is not currently in credit review — no decision can be recorded from here.
                    </p>
                  )}

                  {canAct && (
                    <Section title="New assessment" icon={Gauge}>
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <Label className="text-xs">Risk grade *</Label>
                            <Select value={riskGrade} onValueChange={(v) => setRiskGrade(v as CreditRiskGrade)}>
                              <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Grade" /></SelectTrigger>
                              <SelectContent>
                                {RISK_GRADES.map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs">Decision *</Label>
                            <Select value={decision} onValueChange={(v) => setDecision(v as CreditDecision)}>
                              <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Decision" /></SelectTrigger>
                              <SelectContent>
                                {DECISIONS.map((d) => <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>)}
                              </SelectContent>
                            </Select>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <Label className="text-xs">Eligible amount</Label>
                            <Input type="number" min="0" value={eligibleAmount} onChange={(e) => setEligibleAmount(e.target.value)} placeholder={String(data.requested_amount)} className="h-9 text-sm" />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs">Tenure (months)</Label>
                            <Input type="number" min="1" value={tenureMonths} onChange={(e) => setTenureMonths(e.target.value)} placeholder={String(data.requested_tenure_months ?? "")} className="h-9 text-sm" />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <Label className="text-xs">Interest rate (%)</Label>
                            <Input type="number" min="0" step="0.01" value={interestRate} onChange={(e) => setInterestRate(e.target.value)} className="h-9 text-sm" />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs">Proposed EMI</Label>
                            <Input type="number" min="0" value={proposedEmi} onChange={(e) => setProposedEmi(e.target.value)} placeholder="Computed if left blank" className="h-9 text-sm" />
                          </div>
                        </div>

                        {reasonType && (
                          <div className="space-y-1">
                            <Label className="text-xs">Reason *</Label>
                            <Select value={reasonCodeId} onValueChange={setReasonCodeId}>
                              <SelectTrigger className="h-9 text-sm"><SelectValue placeholder={reasons.isLoading ? "Loading…" : "Select a reason"} /></SelectTrigger>
                              <SelectContent>
                                {(reasons.data ?? []).map((r) => (
                                  <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            {reasonType && reasons.data?.length === 0 && !reasons.isLoading && (
                              <p className="text-[11px] text-amber-700">
                                No "{reasonType}" reason codes are configured yet — ask an admin to add them under Reason Codes.
                              </p>
                            )}
                          </div>
                        )}

                        <div className="space-y-1">
                          <Label className="text-xs">Notes</Label>
                          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="text-sm min-h-16" placeholder="Assessment rationale, conditions, or query detail" />
                        </div>
                      </div>
                    </Section>
                  )}
                </>
              )}
            </div>

            {canAct && (
              <div className="flex-shrink-0 px-5 py-4 border-t border-border flex gap-2">
                <Button variant="outline" onClick={handleClose} className="flex-1 cursor-pointer" disabled={busy}>Cancel</Button>
                <Button
                  onClick={() => void handleSubmit()}
                  disabled={!riskGrade || !decision || busy}
                  className="flex-1 cursor-pointer"
                >
                  {busy ? "Recording…" : "Record decision"}
                </Button>
              </div>
            )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

function Section({ title, icon: Icon, children }: { title: string; icon: React.ElementType; children: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-2.5">
        <Icon className="w-3.5 h-3.5 text-muted-foreground" />
        <p className="text-xs font-bold text-muted-foreground uppercase tracking-wide">{title}</p>
      </div>
      <div className="bg-muted/50 rounded-xl p-3 space-y-2">{children}</div>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center gap-2.5 text-xs">
      <span className="text-muted-foreground w-24 flex-shrink-0">{label}</span>
      <span className="font-medium text-foreground truncate">{value}</span>
    </div>
  );
}
