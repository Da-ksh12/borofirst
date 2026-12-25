/**
 * Lead detail drawer.
 *
 * Rewired from `MockLead` to the real `Lead` type. Fields the mock invented
 * that the database has no column for (a free-text `source` string, a
 * free-text `assignedTo` name) are gone — showing them would mean inventing
 * data for a real row. Employment type / monthly income / DOB / city are
 * genuine self-reported values, not invented ones — they come back through
 * `onboarding_capture` (0067) when the lead was created by the customer
 * onboarding wizard, see the "Self-Submitted Details" section below.
 * "Update Status" calls `useUpdateLeadStatus()` — it had no handler at all
 * before, on a dialog that otherwise looked completely finished.
 */
import { useState } from "react";
import { useEscapeToClose } from "@/hooks/use-escape.ts";
import { useManagers } from "@/data/users.ts";
import { motion, AnimatePresence } from "motion/react";
import {
  X, Phone, Mail, MapPin, Banknote, User,
  FileText, TrendingUp, UserCheck, Pencil,
  Clock, CheckCircle2, Circle, AlertCircle, ArrowRightCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import LeadStatusBadge from "@/components/ui/lead-status-badge.tsx";
import { ALL_LEAD_STATUSES, leadStatusConfig, type LeadStatus } from "@/lib/lead-status.ts";
import { useUpdateLeadStatus, type Lead } from "@/data/leads.ts";
import { notify } from "@/lib/toast.ts";
import { cn } from "@/lib/utils.ts";
import { usePermissions } from "@/hooks/use-iam.ts";
import EditLeadModal from "@/pages/leads/_components/EditLeadModal.tsx";
import AssignLeadModal from "@/pages/leads/_components/AssignLeadModal.tsx";
import ConvertLeadModal from "@/pages/leads/_components/ConvertLeadModal.tsx";

import DeleteRecordButton from "@/components/DeleteRecordButton.tsx";
const TERMINAL_LEAD_STATUSES = new Set(["closed", "lost", "rejected", "disbursed"]);

// The client's documented forward path. `lost` and `rejected` are terminal
// exits reachable from anywhere, so they are offered separately rather than
// pretending they sit at a fixed point in this line.
const FORWARD_STATUSES: LeadStatus[] = [
  "new", "assigned", "contacted", "follow_up", "interested",
  "documents_pending", "documents_received", "credit_review",
  "login_ready", "logged_in", "sanctioned", "disbursed", "closed",
];

type Props = {
  lead: Lead | null;
  onClose: () => void;
};

export default function LeadDetailDrawer({ lead, onClose }: Props) {
  useEscapeToClose(Boolean(lead), onClose);
  const updateStatus = useUpdateLeadStatus();
  const [pendingStatus, setPendingStatus] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);
  const perms = usePermissions();
  const { data: people } = useManagers();
  const assigneeName = lead?.assigned_to_id ? (people ?? []).find((e) => e.id === lead.assigned_to_id)?.name : undefined;
  const canAssign = perms.can("leads", "assign");
  const canConvert = perms.can("applications", "create");

  const currentOrder = lead ? FORWARD_STATUSES.indexOf(lead.status as LeadStatus) : -1;

  const handleUpdateStatus = () => {
    if (!lead || !pendingStatus || pendingStatus === lead.status) return;
    updateStatus.mutate(
      { id: lead.id, status: pendingStatus },
      {
        onSuccess: () => {
          notify.success(`Status updated to ${leadStatusConfig(pendingStatus).label}`);
          setPendingStatus(null);
        },
        onError: (e) => notify.error(e, "Could not update status"),
      },
    );
  };

  return (
    <AnimatePresence>
      {lead && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-40 bg-black/25 backdrop-blur-sm"
            onClick={onClose}
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] as const }}
            className="fixed inset-0 z-50 m-auto flex h-fit max-h-[92vh] w-[94vw] max-w-2xl flex-col overflow-hidden rounded-2xl bg-card shadow-2xl"
          >
            {/* Header */}
            <div
              className="flex-shrink-0 px-5 py-4 border-b border-border"
              style={{ background: "linear-gradient(135deg, color-mix(in oklch, var(--brand-blue) 9%, var(--card)), var(--card))" }}
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div
                    className="w-11 h-11 rounded-xl flex items-center justify-center text-sm font-bold text-white"
                    style={{ background: "linear-gradient(135deg, var(--brand-blue), var(--brand-navy))" }}
                  >
                    {lead.first_name.charAt(0)}{(lead.last_name ?? "").charAt(0)}
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-foreground">
                      {lead.first_name} {lead.last_name}
                    </h2>
                    <p className="text-xs text-muted-foreground">{lead.lead_number}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <LeadStatusBadge status={lead.status} />
                  <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-muted cursor-pointer transition-colors">
                    <X className="w-4 h-4 text-muted-foreground" />
                  </button>
                </div>
              </div>

              {/* Quick actions */}
              <div className="flex gap-2 mt-3">
                <Button asChild size="sm" variant="outline" className="flex-1 gap-1.5 text-xs cursor-pointer">
                  <a href={`tel:${lead.phone}`}>
                    <Phone className="w-3.5 h-3.5" /> Call
                  </a>
                </Button>
                <Button
                  asChild
                  size="sm"
                  variant="outline"
                  className="flex-1 gap-1.5 text-xs cursor-pointer"
                  disabled={!lead.email}
                >
                  <a href={lead.email ? `mailto:${lead.email}` : undefined} aria-disabled={!lead.email}>
                    <Mail className="w-3.5 h-3.5" /> Email
                  </a>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5 text-xs cursor-pointer"
                  onClick={() => setEditOpen(true)}
                >
                  <Pencil className="w-3.5 h-3.5" /> Edit
                </Button>
                {canAssign && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5 text-xs cursor-pointer"
                    onClick={() => setAssignOpen(true)}
                  >
                    <UserCheck className="w-3.5 h-3.5" /> {lead.assigned_to_id ? "Reassign" : "Assign"}
                  </Button>
                )}
              </div>
            </div>

            {/* Scrollable body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              <Section title="Contact Information" icon={User}>
                <InfoRow icon={Phone} label="Phone" value={lead.phone} />
                <InfoRow icon={Mail} label="Email" value={lead.email ?? "—"} />
                <InfoRow icon={MapPin} label="Location" value={lead.property_location ?? "—"} />
              </Section>

              <Section title="Loan Details" icon={Banknote}>
                <InfoRow
                  icon={Banknote}
                  label="Requested"
                  value={
                    lead.requested_amount
                      ? `₹${lead.requested_amount.toLocaleString("en-IN")}`
                      : "—"
                  }
                />
                <InfoRow
                  icon={AlertCircle}
                  label="Priority"
                  value={lead.priority ? lead.priority.charAt(0).toUpperCase() + lead.priority.slice(1) : "—"}
                />
              </Section>

              <Section title="Assignment" icon={UserCheck}>
                <InfoRow
                  icon={UserCheck}
                  label="Assigned to"
                  value={lead.assigned_to_id ? (assigneeName ?? "Assigned") : "Unassigned"}
                />
                <InfoRow
                  icon={Clock}
                  label="Created"
                  value={new Date(lead.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                />
              </Section>

              {(lead.requested_product_label || lead.date_of_birth || lead.gender || lead.employment_type
                || lead.employment_category || lead.monthly_income || lead.existing_emi || lead.business_name
                || lead.onboarding_capture?.city) && (
                <Section title="Self-Submitted Details" icon={UserCheck}>
                  <p className="text-[10px] text-muted-foreground -mt-0.5 mb-1.5">
                    From the customer's own onboarding form — not yet verified. Copy into the customer record during conversion.
                  </p>
                  {lead.requested_product_label && (
                    <InfoRow icon={Banknote} label="Wants" value={lead.requested_product_label} />
                  )}
                  {lead.date_of_birth && (
                    <InfoRow icon={Clock} label="DOB" value={lead.date_of_birth} />
                  )}
                  {lead.gender && (
                    <InfoRow icon={User} label="Gender" value={lead.gender} />
                  )}
                  {lead.onboarding_capture?.city && (
                    <InfoRow icon={MapPin} label="City" value={lead.onboarding_capture.city} />
                  )}
                  {lead.employment_type && (
                    <InfoRow icon={User} label="Employment" value={lead.employment_type} />
                  )}
                  {lead.employment_category && (
                    <InfoRow icon={User} label="Employer Type" value={lead.employment_category} />
                  )}
                  {lead.monthly_income != null && (
                    <InfoRow icon={Banknote} label="Monthly Income" value={`₹${lead.monthly_income.toLocaleString("en-IN")}`} />
                  )}
                  {lead.existing_emi != null && (
                    <InfoRow icon={Banknote} label="Existing EMI" value={`₹${lead.existing_emi.toLocaleString("en-IN")}/mo`} />
                  )}
                  {lead.business_name && (
                    <InfoRow icon={FileText} label="Company" value={lead.business_name} />
                  )}
                </Section>
              )}

              <Section title="Notes" icon={FileText}>
                {lead.notes ? (
                  <p className="text-xs text-foreground whitespace-pre-wrap">{lead.notes}</p>
                ) : (
                  <p className="text-xs text-muted-foreground">No notes yet. Use Edit to add one.</p>
                )}
              </Section>

              {/* Timeline */}
              <Section title="Lead Journey" icon={TrendingUp}>
                <div className="space-y-0">
                  {FORWARD_STATUSES.map((status, idx) => {
                    const isDone = idx <= currentOrder;
                    const isCurrent = idx === currentOrder;
                    const isLast = idx === FORWARD_STATUSES.length - 1;
                    const cfg = leadStatusConfig(status);
                    return (
                      <div key={status} className="flex gap-3">
                        <div className="flex flex-col items-center">
                          <div
                            className={cn(
                              "w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 transition-all",
                              isCurrent && "ring-2 ring-blue-300 ring-offset-1",
                            )}
                            style={{
                              background: isDone
                                ? isCurrent
                                  ? "linear-gradient(135deg, var(--brand-blue), var(--brand-navy))"
                                  : "linear-gradient(135deg, var(--brand-green), var(--brand-green-deep))"
                                : "oklch(0.93 0.01 245)",
                            }}
                          >
                            {isDone && !isCurrent
                              ? <CheckCircle2 className="w-3.5 h-3.5 text-white" />
                              : isCurrent
                                ? <Circle className="w-3 h-3 text-white fill-white" />
                                : <Circle className="w-3 h-3 text-muted-foreground/60" />}
                          </div>
                          {!isLast && (
                            <div className={cn("w-0.5 flex-1 my-0.5 rounded-full", isDone ? "bg-emerald-300" : "bg-muted")} style={{ minHeight: 16 }} />
                          )}
                        </div>
                        <div className="pb-3 min-w-0">
                          <p className={cn("text-xs font-semibold leading-none mb-0.5", isDone ? isCurrent ? "text-blue-700" : "text-foreground" : "text-muted-foreground")}>
                            {cfg.label}
                          </p>
                          {isCurrent && <p className="text-[10px] text-blue-500">Current stage</p>}
                        </div>
                      </div>
                    );
                  })}
                  {(lead.status === "lost" || lead.status === "rejected") && (
                    <div className="flex gap-3">
                      <div className="w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 ring-2 ring-red-300 ring-offset-1"
                        style={{ background: "linear-gradient(135deg, oklch(0.58 0.2 25), oklch(0.5 0.18 20))" }}>
                        <Circle className="w-3 h-3 text-white fill-white" />
                      </div>
                      <p className="text-xs font-semibold text-red-700">{leadStatusConfig(lead.status).label}</p>
                    </div>
                  )}
                </div>
              </Section>
            </div>

            {/* Convert to Application — the bridge into the real credit/
                banking/disbursement engine. Hidden once a lead is terminal
                or already converted; the backend refuses either case too,
                this just keeps the button from inviting a click that can't
                succeed. */}
            {canConvert && !TERMINAL_LEAD_STATUSES.has(lead.status ?? "") && (
              <div className="flex-shrink-0 px-5 pt-4">
                <Button
                  type="button"
                  className="w-full gap-2 cursor-pointer"
                  style={{ background: "linear-gradient(135deg, var(--brand-green), var(--brand-green-deep))", color: "white", border: "none" }}
                  onClick={() => setConvertOpen(true)}
                >
                  <ArrowRightCircle className="w-4 h-4" />
                  Convert to Application
                </Button>
              </div>
            )}

            {perms.allow("leads.delete", false) && perms.wired && (
              <div className="flex-shrink-0 px-5 pt-3">
                <DeleteRecordButton table="leads" id={lead.id} what="this lead" className="w-full" onDone={onClose} />
              </div>
            )}

            {/* Footer: real status transition, not a dead button */}
            <div className="flex-shrink-0 px-5 py-4 border-t border-border flex gap-2.5">
              <Select
                value={pendingStatus ?? lead.status ?? undefined}
                onValueChange={setPendingStatus}
              >
                <SelectTrigger className="flex-1 h-9 text-xs">
                  <SelectValue placeholder="Change status" />
                </SelectTrigger>
                <SelectContent>
                  {ALL_LEAD_STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>{leadStatusConfig(s).label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                onClick={handleUpdateStatus}
                disabled={!pendingStatus || pendingStatus === lead.status || updateStatus.isPending}
                className="cursor-pointer"
              >
                {updateStatus.isPending ? "Updating…" : "Update"}
              </Button>
            </div>
          </motion.div>

          {editOpen && (
            <EditLeadModal lead={lead} open={editOpen} onClose={() => setEditOpen(false)} />
          )}
          {assignOpen && (
            <AssignLeadModal lead={lead} open={assignOpen} onClose={() => setAssignOpen(false)} />
          )}
          {convertOpen && (
            <ConvertLeadModal lead={lead} open={convertOpen} onClose={() => setConvertOpen(false)} />
          )}
        </>
      )}
    </AnimatePresence>
  );
}

function Section({ title, icon: Icon, children }: { title: string; icon: React.ElementType; children: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-2.5">
        <Icon className="w-3.5 h-3.5 text-blue-600" />
        <p className="text-xs font-bold text-muted-foreground uppercase tracking-wide">{title}</p>
      </div>
      <div className="bg-muted/50 rounded-xl p-3 space-y-2">{children}</div>
    </div>
  );
}

function InfoRow({ icon: Icon, label, value }: { icon: React.ElementType; label: string; value: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <Icon className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
      <span className="text-xs text-muted-foreground w-24 flex-shrink-0">{label}</span>
      <span className="text-xs font-medium text-foreground truncate">{value}</span>
    </div>
  );
}
