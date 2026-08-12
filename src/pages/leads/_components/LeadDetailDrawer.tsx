/**
 * Lead detail drawer.
 *
 * Rewired from `MockLead` to the real `Lead` type. Two consequences of that:
 *
 *  - Fields the mock invented and the database does not have (city/state,
 *    employment type, monthly income, a free-text `source` string, a
 *    free-text `assignedTo` name) are gone. Showing them would mean inventing
 *    data for a real row — exactly what this diagnostic sprint exists to stop.
 *  - "Update Status" now calls `useUpdateLeadStatus()` — it had no handler at
 *    all before, on a dialog that otherwise looked completely finished.
 */
import { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  X, Phone, Mail, MapPin, Banknote, User,
  FileText, TrendingUp, UserCheck, Pencil,
  Clock, CheckCircle2, Circle, AlertCircle,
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
  const updateStatus = useUpdateLeadStatus();
  const [pendingStatus, setPendingStatus] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const perms = usePermissions();
  const canAssign = perms.can("leads", "assign");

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
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] as const }}
            className="fixed right-0 top-0 bottom-0 z-50 w-full max-w-md bg-white shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div
              className="flex-shrink-0 px-5 py-4 border-b border-slate-100"
              style={{ background: "linear-gradient(135deg, oklch(0.97 0.01 245), white)" }}
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div
                    className="w-11 h-11 rounded-xl flex items-center justify-center text-sm font-bold text-white"
                    style={{ background: "linear-gradient(135deg, oklch(0.42 0.18 245), oklch(0.38 0.16 260))" }}
                  >
                    {lead.first_name.charAt(0)}{(lead.last_name ?? "").charAt(0)}
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-slate-800">
                      {lead.first_name} {lead.last_name}
                    </h2>
                    <p className="text-xs text-slate-500">{lead.lead_number}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <LeadStatusBadge status={lead.status} />
                  <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer transition-colors">
                    <X className="w-4 h-4 text-slate-400" />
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
                  label="Assigned"
                  value={lead.assigned_to_id ? "Assigned" : "Unassigned"}
                />
                <InfoRow
                  icon={Clock}
                  label="Created"
                  value={new Date(lead.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                />
              </Section>

              <Section title="Notes" icon={FileText}>
                {lead.notes ? (
                  <p className="text-xs text-slate-700 whitespace-pre-wrap">{lead.notes}</p>
                ) : (
                  <p className="text-xs text-slate-400">No notes yet. Use Edit to add one.</p>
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
                                  ? "linear-gradient(135deg, oklch(0.42 0.18 245), oklch(0.38 0.16 260))"
                                  : "linear-gradient(135deg, oklch(0.54 0.15 155), oklch(0.40 0.14 175))"
                                : "oklch(0.93 0.01 245)",
                            }}
                          >
                            {isDone && !isCurrent
                              ? <CheckCircle2 className="w-3.5 h-3.5 text-white" />
                              : isCurrent
                                ? <Circle className="w-3 h-3 text-white fill-white" />
                                : <Circle className="w-3 h-3 text-slate-300" />}
                          </div>
                          {!isLast && (
                            <div className={cn("w-0.5 flex-1 my-0.5 rounded-full", isDone ? "bg-emerald-300" : "bg-slate-200")} style={{ minHeight: 16 }} />
                          )}
                        </div>
                        <div className="pb-3 min-w-0">
                          <p className={cn("text-xs font-semibold leading-none mb-0.5", isDone ? isCurrent ? "text-blue-700" : "text-slate-700" : "text-slate-400")}>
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

            {/* Footer: real status transition, not a dead button */}
            <div className="flex-shrink-0 px-5 py-4 border-t border-slate-100 flex gap-2.5">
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
                style={{ background: "linear-gradient(135deg, oklch(0.42 0.18 245), oklch(0.38 0.16 260))" }}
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
        <p className="text-xs font-bold text-slate-500 uppercase tracking-wide">{title}</p>
      </div>
      <div className="bg-slate-50 rounded-xl p-3 space-y-2">{children}</div>
    </div>
  );
}

function InfoRow({ icon: Icon, label, value }: { icon: React.ElementType; label: string; value: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <Icon className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
      <span className="text-xs text-slate-500 w-24 flex-shrink-0">{label}</span>
      <span className="text-xs font-medium text-slate-700 truncate">{value}</span>
    </div>
  );
}
