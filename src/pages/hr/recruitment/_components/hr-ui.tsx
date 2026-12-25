import { toast } from "sonner";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { toAppError } from "@/lib/errors.ts";
import { CANDIDATE_STATUS_LABEL, REQUEST_STATUS_LABEL } from "@/data/hr-recruitment.ts";

export function useOk() {
  return (label: string, after?: () => void) => ({
    onSuccess: () => { toast.success(label); after?.(); },
    onError: (e: unknown) => toast.error("Action failed", { description: toAppError(e).message }),
  });
}

export function Box({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-xl border bg-muted/30 p-4">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

export function Remarks({ id, label = "Remarks", value, onChange, required = true, rows = 2 }: {
  id: string; label?: string; value: string; onChange: (v: string) => void; required?: boolean; rows?: number;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}{required && <span className="text-danger"> *</span>}</Label>
      <Textarea id={id} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

const REQ_TONE: Record<string, "success" | "danger" | "warning" | "progress" | "neutral"> = {
  approved: "success", filled: "success", rejected: "danger", cancelled: "neutral", draft: "neutral",
  returned: "warning", under_rsm_review: "progress", under_nsm_review: "progress", pending_head_office: "progress",
};
const CAND_TONE: Record<string, "success" | "danger" | "warning" | "progress" | "neutral"> = {
  active: "success", rejected: "danger", withdrawn: "neutral", offer_declined: "danger", applied: "neutral",
  offer_accepted: "success", ready_for_login: "warning",
};

export const RequestChip = ({ status, size = "sm" }: { status: string; size?: "sm" | "md" | "lg" }) => (
  <StatusChip tone={REQ_TONE[status] ?? "progress"} label={REQUEST_STATUS_LABEL[status] ?? status} size={size} />
);
export const CandidateChip = ({ status, size = "sm" }: { status: string; size?: "sm" | "md" | "lg" }) => (
  <StatusChip tone={CAND_TONE[status] ?? "progress"} label={CANDIDATE_STATUS_LABEL[status] ?? status} size={size} />
);

export function Timeline({ events }: { events: Array<{ id: string; action: string; remarks: string | null; actor_name: string | null; created_at: string }> | undefined }) {
  if (!events?.length) return <p className="text-sm text-muted-foreground">No activity yet.</p>;
  return (
    <ol className="relative space-y-4 border-l border-border pl-5">
      {events.map((e) => (
        <li key={e.id} className="relative">
          <span className="absolute -left-[1.62rem] top-1.5 size-2.5 rounded-full border-2 border-background bg-primary" aria-hidden="true" />
          <p className="text-sm font-medium capitalize">{e.action.replace(/_/g, " ")}</p>
          {e.remarks && <p className="mt-0.5 text-sm text-muted-foreground">{e.remarks}</p>}
          <p className="mt-0.5 text-xs text-muted-foreground">
            {new Date(e.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
            {e.actor_name ? ` · ${e.actor_name}` : ""}
          </p>
        </li>
      ))}
    </ol>
  );
}
