/**
 * The steps between a customer accepting a sanction and money moving (Phase 7 →
 * Disbursement Process): documentation by Operations, then Banking approves the
 * disbursement. Shown in two places because two teams own the steps — Banking sees
 * it on the file's disbursement dialog; Operations, who cannot open the banking
 * pages, sees it on the loan application itself.
 *
 * Who may take each step is enforced by `advance_workflow()`; the panel simply
 * offers the next one and shows the database's answer if it is not yours.
 */
import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { DISBURSEMENT_PATH, nextDisbursementStage, useAdvanceStage, useWorkflowState } from "@/data/banking.ts";

/** Application stages in which these steps are relevant. */
export const DISBURSEMENT_STAGES = ["sanction_accepted", "documentation_pending", "documentation_complete", "disbursement_initiated"];

export function DisbursementSteps({ applicationId, fallbackStage }: { applicationId: string; fallbackStage?: string | null }) {
  const wf = useWorkflowState(applicationId);
  const advance = useAdvanceStage();
  const [error, setError] = useState<string | null>(null);

  const stage = wf.data?.stage ?? fallbackStage ?? null;
  const open = stage === "disbursement_initiated" || stage === "partially_disbursed";
  const next = nextDisbursementStage(stage);
  const at = DISBURSEMENT_PATH.findIndex((p) => p.stage === stage);
  // "Documentation in progress" is a step you are IN, not one you have finished.
  const isDone = (i: number) => open || i < at || (i === at && i !== 1);
  const currentIndex = DISBURSEMENT_PATH.findIndex((_, i) => !isDone(i));

  const move = async () => {
    if (!wf.data?.instanceId || !next) return;
    setError(null);
    try {
      await advance.mutateAsync({ instanceId: wf.data.instanceId, toStage: next, notes: null });
      notify.success(`Moved to: ${DISBURSEMENT_PATH.find((p) => p.stage === next)?.label ?? next}`);
    } catch (e) {
      setError(toAppError(e).message);
    }
  };

  return (
    <ol aria-label="Steps before disbursement" className="space-y-1.5 rounded-xl border border-border p-3">
      {DISBURSEMENT_PATH.map((p, i) => {
        const done = isDone(i);
        const current = !open && !done && currentIndex === i;
        return (
          <li key={p.stage} className="flex items-start gap-2.5 text-sm">
            {done
              ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="Done" />
              : <span className={`mt-0.5 size-4 shrink-0 rounded-full border-2 ${current ? "border-primary" : "border-border"}`} aria-label={current ? "Current step" : "Not reached"} />}
            <span className="min-w-0"><span className={done ? "text-muted-foreground" : "font-medium"}>{p.label}</span><span className="block text-xs text-muted-foreground">{p.who}</span></span>
          </li>
        );
      })}
      {!open && next && (
        <li className="pt-1.5">
          <Button type="button" size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer" disabled={advance.isPending || !wf.data?.instanceId} onClick={() => void move()}>
            {advance.isPending ? "Moving…" : `Move to: ${DISBURSEMENT_PATH.find((p) => p.stage === next)?.label}`}
          </Button>
          {error
            ? <p role="alert" className="mt-1 text-xs text-danger">{error}</p>
            : <p className="mt-1 text-xs text-muted-foreground">Each step is allowed only for the team that owns it.</p>}
        </li>
      )}
    </ol>
  );
}
