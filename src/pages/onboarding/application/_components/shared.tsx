import { Check, Circle, Clock } from "lucide-react";
import { cn } from "@/lib/utils.ts";
import { displayValue, filledGridRows, type Field } from "../fields.ts";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import {
  STAGE_FLOW, STAGE_LABEL, type OnboardingApp, type OnboardingEvent, type OnboardingStage,
} from "@/data/onboarding.ts";

/** Stage → chip tone. A pending stage is "progress", terminal states use their own. */
export function StageChip({ app, size = "md" }: { app: Pick<OnboardingApp, "stage" | "is_on_hold" | "clarification_requested">; size?: "sm" | "md" | "lg" }) {
  if (app.is_on_hold) return <StatusChip status="on_hold" label="On hold" size={size} />;
  if (app.clarification_requested) return <StatusChip status="pending" label="Clarification needed" size={size} />;
  const s = app.stage;
  const tone = s === "active" ? "success" : s === "rejected" ? "danger" : s === "withdrawn" ? "neutral" : s === "draft" ? "neutral" : "progress";
  return <StatusChip tone={tone} label={STAGE_LABEL[s] ?? s} size={size} />;
}

/** Horizontal progress through the linear onboarding path. */
export function StageTracker({ stage, feeApplicable }: { stage: OnboardingStage; feeApplicable: boolean }) {
  const flow = STAGE_FLOW.filter((s) => s !== "fee" || feeApplicable);
  const terminal = stage === "rejected" || stage === "withdrawn";
  const idx = terminal ? -1 : flow.indexOf(stage);

  return (
    <ol className="flex w-full items-start overflow-x-auto pb-1" aria-label="Application progress">
      {flow.map((s, i) => {
        const done = !terminal && (i < idx || stage === "active");
        const current = !terminal && i === idx && stage !== "active";
        return (
          <li key={s} className="flex min-w-[5.5rem] flex-1 flex-col items-center text-center">
            <div className="flex w-full items-center">
              <div className={cn("h-0.5 flex-1", i === 0 ? "bg-transparent" : done || current ? "bg-primary" : "bg-border")} />
              <div
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-semibold",
                  done && "border-primary bg-primary text-primary-foreground",
                  current && "border-primary bg-background text-primary ring-4 ring-primary/15",
                  !done && !current && "border-border bg-background text-muted-foreground",
                )}
                aria-current={current ? "step" : undefined}
              >
                {done ? <Check className="size-4" aria-hidden="true" /> : current ? <Clock className="size-3.5" aria-hidden="true" /> : <Circle className="size-2.5" aria-hidden="true" />}
              </div>
              <div className={cn("h-0.5 flex-1", i === flow.length - 1 ? "bg-transparent" : done ? "bg-primary" : "bg-border")} />
            </div>
            <span className={cn("mt-1.5 px-1 text-[11px] leading-tight", current ? "font-semibold text-foreground" : "text-muted-foreground")}>
              {STAGE_LABEL[s]}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

const ACTION_LABEL: Record<string, string> = {
  registered: "Application registered", submitted: "Application submitted",
  document_uploaded: "Document uploaded", documents_verified: "Documents verified",
  background_verified: "Background verification completed",
  recommended_for_approval: "Recommended for approval",
  recommended_for_rejection: "Recommended for rejection",
  escalated: "Escalated", on_hold: "Placed on hold", resumed: "Resumed",
  clarification_requested: "Clarification requested", resubmitted: "Re-submitted by applicant",
  returned_by_admin: "Returned by Admin", admin_forwarded: "Forwarded for final approval",
  approved: "Approved by Head Office", rejected: "Rejected", reviewer_assigned: "Reviewer assigned",
  agreement_issued: "Agreement issued", agreement_signed: "Agreement signed",
  joining_completed: "Joining completed", activated: "Partner activated", withdrawn: "Withdrawn",
  fee_paid: "Fee payment confirmed", fee_payment_initiated: "Fee payment reported",
  fee_waived: "Fee waived", fee_failed: "Fee payment failed",
};

export function labelForAction(a: string): string {
  if (ACTION_LABEL[a]) return ACTION_LABEL[a];
  if (a.startsWith("check_")) return "Check: " + a.slice(6).replace(/_/g, " ");
  if (a.startsWith("document_")) return "Document " + a.slice(9).replace(/_/g, " ");
  if (a.startsWith("joining_item")) return "Joining checklist updated";
  return a.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

export function EventTimeline({ events, showActor = true }: { events: OnboardingEvent[] | undefined; showActor?: boolean }) {
  if (!events?.length) return <p className="text-sm text-muted-foreground">No activity yet.</p>;
  return (
    <ol className="relative space-y-4 border-l border-border pl-5">
      {events.map((e) => (
        <li key={e.id} className="relative">
          <span className="absolute -left-[1.62rem] top-1.5 size-2.5 rounded-full border-2 border-background bg-primary" aria-hidden="true" />
          <p className="text-sm font-medium">{labelForAction(e.action)}</p>
          {e.remarks && <p className="mt-0.5 text-sm text-muted-foreground">{e.remarks}</p>}
          <p className="mt-0.5 text-xs text-muted-foreground">
            {new Date(e.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
            {showActor && e.actor_name ? ` · ${e.actor_name}` : ""}
          </p>
        </li>
      ))}
    </ol>
  );
}

/** Read-only value of one form field: plain text, ticked options, or a small table. */
export function FieldValue({ field: f, values, mask }: { field: Field; values: Record<string, unknown>; mask?: (v: string) => string }) {
  if (f.grid) {
    const rows = filledGridRows(f, values);
    return (
      <div className="min-w-0 sm:col-span-2">
        <dt className="text-xs text-muted-foreground">{f.label}</dt>
        <dd className="mt-1 overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[28rem] text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr><th className="px-2 py-1.5 text-left font-medium">{f.grid.rowHeader ?? ""}</th>{f.grid.columns.map((c) => <th key={c.key} className="px-2 py-1.5 text-left font-medium">{c.label}</th>)}</tr>
            </thead>
            <tbody>{rows.map((r) => (
              <tr key={r.label} className="border-t"><th scope="row" className="px-2 py-1.5 text-left text-xs font-medium">{r.label}</th>{r.cells.map((c, i) => <td key={i} className="px-2 py-1.5">{c || "—"}</td>)}</tr>
            ))}</tbody>
          </table>
        </dd>
      </div>
    );
  }
  const raw = displayValue(f, values[f.key]);
  return <KeyValue label={f.label} value={mask ? mask(raw) : raw} />;
}

export function KeyValue({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm font-medium">{value === null || value === undefined || value === "" ? "—" : value}</dd>
    </div>
  );
}
