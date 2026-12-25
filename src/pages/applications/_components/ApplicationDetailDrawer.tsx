/**
 * Application detail — the application as the central transaction object,
 * pulling together Credit, Legal, Technical, Banking and Finance in one
 * view. Read-only summary: each section's own workbench (Credit, etc.) is
 * where the actual decision actions live — this is "what's the state of
 * this file", not a re-implementation of every department's console.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useEscapeToClose } from "@/hooks/use-escape.ts";
import { DisbursementSteps, DISBURSEMENT_STAGES } from "@/pages/bank/_components/DisbursementSteps.tsx";
import { motion, AnimatePresence } from "motion/react";
import {
  X, User, Banknote, Landmark, Calculator, Scale, Wrench, FileCheck,
  Receipt, Wallet, History, ArrowUpRight,
} from "lucide-react";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { formatCurrency } from "@/data/client.ts";
import { useApplicationDetail } from "@/data/applications.ts";
import NextSteps from "./NextSteps.tsx";
import { ApplicationFormDialog, useApplicationForm } from "./loan-form-view.tsx";

type Props = {
  applicationId: string | null;
  onClose: () => void;
};

export default function ApplicationDetailDrawer({ applicationId, onClose }: Props) {
  useEscapeToClose(Boolean(applicationId), onClose);
  const ctx = useApplicationDetail(applicationId ?? undefined);
  const data = ctx.data;
  const formQ = useApplicationForm(applicationId ?? undefined);
  const [formOpen, setFormOpen] = useState(false);

  return (
    <AnimatePresence>
      {applicationId && (
        <>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-40 bg-black/25 backdrop-blur-sm" onClick={onClose} />
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] as const }}
            className="fixed inset-0 z-50 m-auto flex h-fit max-h-[92vh] w-[94vw] max-w-3xl flex-col overflow-hidden rounded-2xl bg-card shadow-2xl"
          >
            <div className="flex-shrink-0 px-5 py-4 border-b border-border" style={{ background: "linear-gradient(135deg, color-mix(in oklch, var(--brand-blue) 9%, var(--card)), var(--card))" }}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-foreground truncate">
                    {ctx.isLoading ? "Loading…" : data?.customer_name ?? "Unknown"}
                  </h2>
                  <p className="text-xs text-muted-foreground font-mono">{data?.application_number}</p>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {data && <StatusChip status={data.stage} size="sm" />}
                  <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-muted cursor-pointer transition-colors">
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
                  <Skeleton className="h-32 w-full rounded-xl" />
                </div>
              ) : ctx.error ? (
                <p className="text-sm text-danger">Could not load this application.</p>
              ) : (
                <>
                  {applicationId && (
                    <Section title="Next step" icon={ArrowUpRight}>
                      <NextSteps applicationId={applicationId} onMoved={() => void ctx.refetch()} />
                    </Section>
                  )}

                  {/* Operations owns the documentation steps but cannot open the banking pages,
                      so the same steps are offered here, on the application. */}
                  {applicationId && DISBURSEMENT_STAGES.includes(data.stage) && (
                    <Section title="Before disbursement" icon={Banknote}>
                      <DisbursementSteps applicationId={applicationId} fallbackStage={data.stage} />
                    </Section>
                  )}

                  <Section title="Overview" icon={Banknote}>
                    <InfoRow label="Product" value={data.product_name ?? "—"} />
                    <InfoRow label="Purpose" value={data.loan_purpose ?? "—"} />
                    <InfoRow label="Requested" value={formatCurrency(data.requested_amount)} />
                    <InfoRow label="Approved" value={data.approved_amount ? formatCurrency(data.approved_amount) : "—"} />
                    <InfoRow label="Disbursed" value={formatCurrency(data.disbursed_amount)} />
                    <InfoRow label="Tenure" value={data.requested_tenure_months ? `${data.requested_tenure_months} months` : "—"} />
                    {data.rejection_notes && <InfoRow label="Rejection" value={data.rejection_notes} />}
                  </Section>

                  <Section title="Attribution" icon={User}>
                    <InfoRow label="Customer" value={data.customer_name} />
                    <InfoRow label="Owner" value={data.assigned_to_name ?? "Unassigned"} />
                    <InfoRow label="Branch" value={data.branch_name ?? "—"} />
                    <InfoRow label="Partner" value={data.partner_name ?? "Direct / no partner"} />
                    {(["bsm", "rsm", "zsm", "nsm"] as const).map((level) =>
                      data.salesHierarchy[level] ? (
                        <InfoRow key={level} label={level.toUpperCase()} value={data.salesHierarchy[level]!.name} />
                      ) : null,
                    )}
                    {data.lead_id && (
                      <Link to="/leads" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                        View source lead <ArrowUpRight className="w-3 h-3" />
                      </Link>
                    )}
                  </Section>

                  <Section title="Lender" icon={Landmark}>
                    <InfoRow label="Selected lender" value={data.lender_name ?? "Not selected yet"} />
                    {data.interest_rate && <InfoRow label="Rate" value={`${data.interest_rate}%`} />}
                  </Section>

                  <Section title="Credit" icon={Calculator}>
                    {data.credit ? (
                      <>
                        <InfoRow label="Risk grade" value={data.credit.risk_grade ?? "—"} />
                        <InfoRow label="Decision" value={data.credit.decision ?? "—"} />
                        <InfoRow label="FOIR" value={data.credit.foir_percent !== null ? `${data.credit.foir_percent}%` : "—"} />
                        <InfoRow label="LTV" value={data.credit.ltv_percent !== null ? `${data.credit.ltv_percent}%` : "—"} />
                        <Link to="/credit" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                          Open in Credit <ArrowUpRight className="w-3 h-3" />
                        </Link>
                      </>
                    ) : (
                      <p className="text-xs text-muted-foreground">No assessment yet.</p>
                    )}
                  </Section>

                  <Section title="Loan application form" icon={FileCheck}>
                    {formQ.data?.form ? (
                      <>
                        <p className="text-xs text-muted-foreground">The full BOROFIRST Loan Application Form was filled in for this file.</p>
                        <button type="button" onClick={() => setFormOpen(true)} className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-primary hover:underline">
                          View or print the form <ArrowUpRight className="w-3 h-3" />
                        </button>
                      </>
                    ) : (
                      <p className="text-xs text-muted-foreground">{formQ.isLoading ? "Checking…" : "No detailed form on this file. Files created with the New Application form carry it."}</p>
                    )}
                  </Section>

                  <Section title="Documents" icon={FileCheck}>
                    {data.documents.total === 0 ? (
                      <p className="text-xs text-muted-foreground">No document checklist generated yet.</p>
                    ) : (
                      <>
                        <InfoRow label="Verified" value={`${data.documents.received} of ${data.documents.total}`} />
                        <InfoRow label="Outstanding" value={String(data.documents.missing)} />
                        <Link to="/documents" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                          Open Documents <ArrowUpRight className="w-3 h-3" />
                        </Link>
                      </>
                    )}
                  </Section>

                  {(data.legal || data.technical) && (
                    <Section title="Legal & Technical" icon={Scale}>
                      {data.legal && (
                        <div className="flex items-center gap-2">
                          <Scale className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                          <span className="text-xs text-muted-foreground w-20 flex-shrink-0">Legal</span>
                          <StatusChip status={data.legal.status} size="sm" />
                          {data.legal.risk_grade && <span className="text-xs text-muted-foreground">Grade {data.legal.risk_grade}</span>}
                        </div>
                      )}
                      {data.technical && (
                        <div className="flex items-center gap-2">
                          <Wrench className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                          <span className="text-xs text-muted-foreground w-20 flex-shrink-0">Technical</span>
                          <StatusChip status={data.technical.status} size="sm" />
                          {data.technical.market_value && <span className="text-xs text-muted-foreground">{formatCurrency(data.technical.market_value)}</span>}
                        </div>
                      )}
                    </Section>
                  )}

                  {data.sanction && (
                    <Section title="Sanction" icon={Receipt}>
                      <InfoRow label="Amount" value={formatCurrency(data.sanction.sanctioned_amount)} />
                      <InfoRow label="Tenure" value={`${data.sanction.sanctioned_tenure_months} months`} />
                      <InfoRow label="Rate" value={`${data.sanction.interest_rate}%`} />
                      {data.sanction.sanction_reference && <InfoRow label="Reference" value={data.sanction.sanction_reference} />}
                    </Section>
                  )}

                  {data.disbursements.length > 0 && (
                    <Section title="Disbursement" icon={Wallet}>
                      {data.disbursements.map((d) => (
                        <div key={d.id} className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground">Tranche {d.tranche_number} · {new Date(d.disbursed_on).toLocaleDateString("en-IN")}</span>
                          <span className="font-medium text-foreground">{formatCurrency(d.amount)}</span>
                        </div>
                      ))}
                    </Section>
                  )}

                  {data.commission.length > 0 && (
                    <Section title="Finance" icon={Banknote}>
                      {data.commission.map((c, i) => (
                        <div key={i} className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground">Net {formatCurrency(c.net_amount)}</span>
                          <StatusChip status={c.status} size="sm" />
                        </div>
                      ))}
                    </Section>
                  )}

                  {data.history.length > 0 && (
                    <Section title="Activity" icon={History}>
                      <div className="space-y-2">
                        {data.history.slice(0, 8).map((h, i) => (
                          <div key={i} className="flex items-start gap-2 text-xs">
                            <span className="text-muted-foreground flex-shrink-0 w-24">
                              {new Date(h.entered_at).toLocaleDateString("en-IN")}
                            </span>
                            <span className="text-muted-foreground">
                              {h.from_stage ? `${h.from_stage.replace(/_/g, " ")} → ` : "Started at "}
                              <span className="font-medium text-foreground">{h.to_stage.replace(/_/g, " ")}</span>
                            </span>
                          </div>
                        ))}
                      </div>
                    </Section>
                  )}
                </>
              )}
            </div>
          </motion.div>
          {applicationId && <ApplicationFormDialog applicationId={applicationId} open={formOpen} onClose={() => setFormOpen(false)} />}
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
