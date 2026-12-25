/** Property legal scrutiny: checklist, opinion with risk grade, decision. */
import { useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Panel } from "@/pages/products/_components/parts.tsx";
import ReviewDesk, { atReview, type Review } from "./ReviewDesk.tsx";
import { call, nice, useRunner, Text, Pick } from "./shared.tsx";

const GOOD: [string, string][] = [
  ["title_clear", "Title is clear"], ["chain_verified", "Chain of title verified"], ["ownership_verified", "Ownership verified"],
  ["boundaries_verified", "Boundaries verified"], ["area_consistent", "Area matches the papers"], ["building_plan_approved", "Building plan approved"],
  ["layout_approved", "Layout approved"], ["land_use_compliant", "Land use permitted"], ["has_occupancy_certificate", "Occupancy certificate"],
  ["has_completion_certificate", "Completion certificate"],
];
const BAD: [string, string][] = [
  ["has_existing_mortgage", "Already mortgaged"], ["has_court_attachment", "Court attachment"], ["has_govt_acquisition", "Government acquisition"],
  ["has_tax_dues", "Property tax dues"], ["has_society_dues", "Society dues"], ["has_litigation", "Litigation"],
];

function Detail({ r, canWrite, refresh }: { r: Review; canWrite: boolean; refresh: () => void }) {
  const { busy, run } = useRunner(refresh);
  const [checks, setChecks] = useState<Record<string, boolean>>(() => Object.fromEntries([...GOOD, ...BAD].map(([k]) => [k, !!r[k]])));
  const [years, setYears] = useState(r.chain_years_verified ? String(r.chain_years_verified) : "");
  const [litigation, setLitigation] = useState(r.litigation_details ?? "");
  const [grade, setGrade] = useState(r.risk_grade ?? "");
  const [opinion, setOpinion] = useState(r.opinion_summary ?? "");
  const [conditions, setConditions] = useState(r.conditions ?? "");
  const [note, setNote] = useState("");

  const scrutiny = () => run(() => call("record_legal_scrutiny", {
    p_review_id: r.id, ...Object.fromEntries(Object.entries(checks).map(([k, v]) => [`p_${k}`, v])),
    p_chain_years_verified: years ? Number(years) : null, p_litigation_details: litigation || null,
  }), "Checklist saved");
  const decide = (decision: string, done: string) => run(() => call("decide_legal", { p_review_id: r.id, p_decision: decision, p_notes: note || null, p_reason_code: null }), done);

  const box = (list: [string, string][]) => (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {list.map(([k, label]) => (
        <label key={k} className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
          <Checkbox checked={checks[k]} disabled={!canWrite} onCheckedChange={(v) => setChecks({ ...checks, [k]: v === true })} /> {label}
        </label>
      ))}
    </div>
  );

  return (
    <>
      <Panel title="1. Scrutiny checklist" action={canWrite && <Button size="sm" className="text-xs cursor-pointer" disabled={busy} onClick={() => void scrutiny()}>Save checklist</Button>}>
        <div className="space-y-3">
          {box(GOOD)}
          <p className="text-xs font-medium text-muted-foreground">Problems found</p>
          {box(BAD)}
          <div className="grid gap-3 sm:grid-cols-2">
            <Text label="Years of title chain checked" type="number" value={years} onChange={setYears} />
            {checks.has_litigation && <Text label="Litigation details" area value={litigation} onChange={setLitigation} />}
          </div>
        </div>
      </Panel>
      <Panel title="2. Legal opinion" action={canWrite && (
        <Button size="sm" className="text-xs cursor-pointer" disabled={busy || !grade || !opinion.trim()}
          onClick={() => void run(() => call("record_legal_opinion", { p_review_id: r.id, p_risk_grade: grade, p_opinion_summary: opinion.trim(), p_conditions: conditions.trim() || null }), "Opinion saved")}>Save opinion</Button>
      )}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Pick label="Risk grade" required value={grade} onChange={setGrade} options={[["L1", "L1 — clear"], ["L2", "L2 — minor points"], ["L3", "L3 — serious points"], ["L4", "L4 — not acceptable"]]} />
          <Text label="Opinion" required area value={opinion} onChange={setOpinion} />
          <Text label="Conditions" area value={conditions} onChange={setConditions} />
        </div>
      </Panel>
      <Panel title="3. Decision" hint={r.status !== "pending" ? `Decided: ${nice(r.status)}` : "Save the opinion and grade first."}>
        {canWrite && !atReview(r, "legal_review") && (
          <p className="rounded-lg border border-warning-border bg-warning-bg p-3 text-sm text-warning-fg">
            The decision is recorded while the file is at Legal Review. It is at {nice(r.applications?.stage)} — move it in Loan Applications → Next step.
          </p>
        )}
        {canWrite && atReview(r, "legal_review") && (
          <div className="space-y-3">
            <Text label="Note (needed to reject, return or hold)" area value={note} onChange={setNote} />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" className="cursor-pointer" disabled={busy} onClick={() => void decide("approve", "Approved")}>Approve</Button>
              <Button size="sm" variant="outline" className="cursor-pointer" disabled={busy} onClick={() => void decide("approve_with_conditions", "Approved with conditions")}>Approve with conditions</Button>
              <Button size="sm" variant="outline" className="cursor-pointer" disabled={busy} onClick={() => void decide("return", "Returned")}>Return</Button>
              <Button size="sm" variant="outline" className="cursor-pointer" disabled={busy} onClick={() => void decide("hold", "On hold")}>Hold</Button>
              <Button size="sm" variant="destructive" className="cursor-pointer" disabled={busy} onClick={() => void decide("reject", "Rejected")}>Reject</Button>
            </div>
          </div>
        )}
      </Panel>
    </>
  );
}

export default function LegalDesk() {
  return <ReviewDesk kind="legal" table="legal_reviews" openFn="open_legal_review" vendorType="advocate" vendorArg="p_advocate_id"
    detail={(r, canWrite, refresh) => <Detail r={r} canWrite={canWrite} refresh={refresh} />} />;
}
