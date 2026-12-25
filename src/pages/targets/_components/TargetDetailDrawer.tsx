import { useState } from "react";
import { useEscapeToClose } from "@/hooks/use-escape.ts";
import { motion, AnimatePresence } from "motion/react";
import { X, Crosshair, Check, Ban } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { formatCurrency, formatNumber, formatPercent } from "@/data/client.ts";
import { notify } from "@/lib/toast.ts";
import { usePermissions } from "@/hooks/use-iam.ts";
import DeleteRecordButton from "@/components/DeleteRecordButton.tsx";
import {
  useActivateTarget, useCancelTarget, type TargetWithAchievement,
} from "@/data/targets.ts";

function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between py-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium text-right">{value ?? "—"}</span>
    </div>
  );
}

function formatValue(value: number | null, unit: string): string {
  if (value === null) return "—";
  if (unit === "currency") return formatCurrency(value);
  if (unit === "percent") return formatPercent(value);
  if (unit === "days") return `${value.toFixed(1)}d`;
  return formatNumber(value);
}

type Props = {
  item: TargetWithAchievement | null;
  scopeLabel: string;
  onClose: () => void;
};

export default function TargetDetailDrawer({ item, scopeLabel, onClose }: Props) {
  useEscapeToClose(Boolean(item), onClose);
  const perms = usePermissions();
  const activate = useActivateTarget();
  const cancel = useCancelTarget();
  const [cancelReason, setCancelReason] = useState("");
  const [showCancel, setShowCancel] = useState(false);

  const canApprove = perms.isSuperAdmin || perms.can("targets", "approve");
  const canEdit = perms.isSuperAdmin || perms.can("targets", "edit");

  if (!item) return null;
  const { target: t, achievement: a } = item;
  const pct = a.achieved_percent;

  const handleActivate = () => {
    activate.mutate(t.id, {
      onSuccess: () => notify.success("Target activated"),
      onError: (e) => notify.error(e, "Could not activate"),
    });
  };

  const handleCancel = () => {
    if (!cancelReason.trim()) return;
    cancel.mutate({ targetId: t.id, reason: cancelReason }, {
      onSuccess: () => { notify.success("Target cancelled"); setShowCancel(false); onClose(); },
      onError: (e) => notify.error(e, "Could not cancel"),
    });
  };

  return (
    <AnimatePresence>
      {item && (
        <>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 bg-black/30 backdrop-blur-sm" onClick={onClose} />
          <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }} transition={{ type: "spring", damping: 28, stiffness: 260 }}
            className="fixed inset-0 z-50 m-auto flex h-fit max-h-[92vh] w-[94vw] max-w-xl flex-col overflow-hidden rounded-2xl bg-card shadow-2xl">
            <div className="px-6 py-4 flex items-center justify-between border-b border-border flex-shrink-0" style={{ background: "linear-gradient(135deg, color-mix(in oklch, var(--brand-blue) 9%, var(--card)), var(--card))" }}>
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "linear-gradient(135deg, var(--brand-blue), var(--brand-navy))" }}>
                  <Crosshair className="w-4 h-4 text-white" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-foreground capitalize">{t.category.replace(/_/g, " ")}</h2>
                  <p className="text-xs text-muted-foreground uppercase tracking-wide">{t.level}</p>
                </div>
              </div>
              <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-muted cursor-pointer"><X className="w-4 h-4 text-muted-foreground" /></button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <div className="rounded-xl border border-border p-4 space-y-3" style={{ background: "oklch(0.985 0.005 245)" }}>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Achievement</span>
                  <StatusChip status={a.status_band} size="sm" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-bold">{formatValue(a.actual_value, t.unit)}</span>
                  <span className="text-sm text-muted-foreground">/ {formatValue(t.target_value, t.unit)}</span>
                </div>
                <div className="h-2 rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.min(100, Math.max(0, pct ?? 0))}%`,
                      background: (pct ?? 0) >= 100 ? "oklch(0.62 0.15 155)" : (pct ?? 0) >= 75 ? "oklch(0.65 0.15 90)" : "oklch(0.58 0.2 25)",
                    }}
                  />
                </div>
                <p className="text-xs text-muted-foreground">{pct !== null ? `${pct.toFixed(1)}% of target` : "No data in this period yet"}</p>
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">Scope</h3>
                <InfoRow label="Assigned to" value={scopeLabel} />
                <InfoRow label="Period" value={`${t.period_start} → ${t.period_end}`} />
                <InfoRow label="Period type" value={<span className="capitalize">{t.period_type.replace(/_/g, " ")}</span>} />
                <InfoRow label="Status" value={<StatusChip status={t.status} size="sm" />} />
              </div>

              {t.notes && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">Notes</h3>
                  <p className="text-sm whitespace-pre-wrap">{t.notes}</p>
                </div>
              )}

              {showCancel && (
                <div className="rounded-lg border border-danger-border bg-danger-bg p-3 space-y-2">
                  <textarea
                    className="w-full text-sm rounded-md border border-border p-2"
                    rows={2}
                    placeholder="Reason for cancelling…"
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                  />
                  <div className="flex gap-2">
                    <Button size="sm" variant="destructive" disabled={!cancelReason.trim() || cancel.isPending} onClick={handleCancel} className="cursor-pointer">
                      Confirm cancel
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setShowCancel(false)} className="cursor-pointer">Back</Button>
                  </div>
                </div>
              )}
            </div>

            {(canApprove || canEdit) && !showCancel && t.status !== "cancelled" && t.status !== "achieved" && t.status !== "missed" && (
              <div className="p-4 border-t border-border flex gap-2 flex-shrink-0">
                {canApprove && t.status === "draft" && (
                  <Button size="sm" className="flex-1 gap-1.5 cursor-pointer" disabled={activate.isPending} onClick={handleActivate}>
                    <Check className="size-3.5" /> Activate
                  </Button>
                )}
                {canEdit && (
                  <Button size="sm" variant="outline" className="flex-1 gap-1.5 cursor-pointer text-danger" onClick={() => setShowCancel(true)}>
                    <Ban className="size-3.5" /> Cancel target
                  </Button>
                )}
              </div>
            )}
            {perms.allow("targets.delete", false) && perms.wired && (t.status === "draft" || t.status === "cancelled") && (
              <div className="p-4 border-t border-border flex-shrink-0">
                <DeleteRecordButton table="performance_targets" id={t.id} what="this target" className="w-full" onDone={onClose} />
              </div>
            )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
