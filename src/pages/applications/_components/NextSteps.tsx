/**
 * "What happens next" for a loan file: the moves the workflow allows from the
 * current stage, for this person.
 *
 * Without this, a file created from a lead could not be moved from Draft to
 * documents, credit, operations or "ready for the bank" from any screen — only
 * the later banking steps had buttons.
 *
 * Moves that carry their own record (credit decision, bank submission, sanction,
 * disbursement) are done in their own screen, so those are linked, not offered
 * here; moving the stage alone would leave that record missing.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { rpc } from "@/data/client.ts";
import { useWorkflowState } from "@/data/banking.ts";

type Transition = {
  to_stage_code: string; to_stage_name: string; action: string; label: string | null;
  requires_note: boolean; permitted: boolean;
};

const ELSEWHERE: Record<string, { text: string; to: string; link: string }> = {
  credit_approved: { text: "Record the credit assessment and decision in Credit.", to: "/credit", link: "Open Credit" },
  logged_in: { text: "Send the file to the bank from Eligible Files.", to: "/bank/eligible", link: "Open Eligible Files" },
  query_raised: { text: "Record the bank's progress (query, credit, sanction) in Approval Workflow.", to: "/bank/approvals", link: "Open Approval Workflow" },
  query_resolved: { text: "Record the bank's progress in Approval Workflow.", to: "/bank/approvals", link: "Open Approval Workflow" },
  under_lender_credit: { text: "Record the bank's progress in Approval Workflow.", to: "/bank/approvals", link: "Open Approval Workflow" },
  sanctioned: { text: "Record the sanction in Approval Workflow.", to: "/bank/approvals", link: "Open Approval Workflow" },
  sanction_accepted: { text: "Record the customer's acceptance from the file's Disbursement button in Approval Workflow.", to: "/bank/approvals", link: "Open Approval Workflow" },
  partially_disbursed: { text: "Record each payment from the bank in Approval Workflow.", to: "/bank/approvals", link: "Open Approval Workflow" },
  fully_disbursed: { text: "Record each payment from the bank in Approval Workflow.", to: "/bank/approvals", link: "Open Approval Workflow" },
};
/** Shown by the "Before disbursement" checklist on the same panel. */
const CHECKLIST = ["documentation_pending", "documentation_complete", "disbursement_initiated"];

const verb = (t: Transition) =>
  t.action === "forward" ? `Move to: ${t.to_stage_name}`
    : t.action === "backward" ? `Send back to: ${t.to_stage_name}`
      : t.label || `${t.action.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())} → ${t.to_stage_name}`;

export default function NextSteps({ applicationId, onMoved }: { applicationId: string; onMoved: () => void }) {
  const qc = useQueryClient();
  const wf = useWorkflowState(applicationId);
  const instanceId = wf.data?.instanceId;
  const q = useQuery({
    queryKey: ["banking", "transitions", instanceId, wf.data?.stage],
    enabled: !!instanceId,
    queryFn: () => rpc<Transition[]>("available_transitions", { p_instance_id: instanceId }),
  });
  const [asking, setAsking] = useState<Transition | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const done = () => {
    void qc.invalidateQueries({ queryKey: ["banking"] });
    void qc.invalidateQueries({ queryKey: ["applications"] });
    void qc.invalidateQueries({ queryKey: ["credit"] });
    void qc.invalidateQueries({ queryKey: ["screen"] });
    onMoved();
  };

  const run = async (work: () => Promise<unknown>, message: string) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      notify.success(message);
      setAsking(null);
      setNote("");
      done();
    } catch (e) {
      setError(toAppError(e).message);
    } finally {
      setBusy(false);
    }
  };

  const move = (t: Transition, notes: string | null) =>
    run(() => rpc("advance_workflow", { p_instance_id: instanceId, p_to_stage_code: t.to_stage_code, p_action: t.action, p_notes: notes, p_context_patch: null }),
      `Moved to: ${t.to_stage_name}`);

  if (wf.isLoading) return <p className="text-xs text-muted-foreground">Checking the next step…</p>;
  const stage = wf.data?.stage;
  if (stage && ["closed", "rejected", "cancelled"].includes(stage)) return <p className="text-xs text-muted-foreground">This file is finished.</p>;
  if (!instanceId) {
    return (
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">Processing has not started for this file.</p>
        <Button size="sm" className="text-xs cursor-pointer" disabled={busy} onClick={() => void run(() => rpc("start_application_workflow", { p_application_id: applicationId }), "Processing started")}>Start processing</Button>
        {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      </div>
    );
  }

  const all = q.data ?? [];
  const forward = all.filter((t) => t.action === "forward" && !CHECKLIST.includes(t.to_stage_code));
  const buttons = forward.filter((t) => !ELSEWHERE[t.to_stage_code]);
  const links = [...new Map(forward.filter((t) => ELSEWHERE[t.to_stage_code]).map((t) => [ELSEWHERE[t.to_stage_code]!.to + ELSEWHERE[t.to_stage_code]!.text, ELSEWHERE[t.to_stage_code]!])).values()];
  const other = all.filter((t) => t.action !== "forward");
  const choose = (t: Transition) => { setError(null); setNote(""); if (t.requires_note || t.action !== "forward") setAsking(t); else void move(t, null); };

  return (
    <div className="space-y-2.5">
      {q.isLoading && <p className="text-xs text-muted-foreground">Checking the next step…</p>}
      {q.error && <p role="alert" className="text-xs text-danger">{toAppError(q.error).message}</p>}
      {buttons.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {buttons.map((t) => (
            <Button key={t.to_stage_code} size="sm" className="gap-1.5 text-xs cursor-pointer" disabled={busy || !t.permitted}
              title={t.permitted ? undefined : "Another team owns this step"} onClick={() => choose(t)}>
              {verb(t)} <ArrowRight className="size-3.5" />
            </Button>
          ))}
        </div>
      )}
      {links.map((l) => (
        <p key={l.to + l.text} className="text-xs text-muted-foreground">
          {l.text}{" "}
          <Link to={l.to} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">{l.link} <ArrowUpRight className="size-3" /></Link>
        </p>
      ))}
      {other.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {other.map((t) => (
            <Button key={t.action + t.to_stage_code} size="sm" variant="ghost" className="h-7 px-2 text-xs cursor-pointer text-muted-foreground" disabled={busy || !t.permitted} onClick={() => choose(t)}>
              {verb(t)}
            </Button>
          ))}
        </div>
      )}
      {asking && (
        <div className="space-y-2 rounded-lg border border-border bg-card p-2.5">
          <label className="text-xs font-medium" htmlFor="ns-note">Reason for “{verb(asking)}”</label>
          <Textarea id="ns-note" value={note} onChange={(e) => setNote(e.target.value)} className="min-h-16 text-sm" />
          <div className="flex gap-2">
            <Button size="sm" className="text-xs cursor-pointer" disabled={busy || !note.trim()} onClick={() => void move(asking, note.trim())}>Confirm</Button>
            <Button size="sm" variant="outline" className="text-xs cursor-pointer" onClick={() => setAsking(null)}>Cancel</Button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}
