/** Property valuation: visit, inspection, 12 photographs, values, decision. */
import { useState } from "react";
import { Camera, CheckCircle2 } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Panel } from "@/pages/products/_components/parts.tsx";
import ReviewDesk, { atReview, type Review } from "./ReviewDesk.tsx";
import { call, db, must, nice, useRunner, Text, Pick } from "./shared.tsx";

const PHOTOS = ["front_elevation", "rear_view", "left_side", "right_side", "interior", "kitchen", "bedroom", "hall", "staircase", "terrace", "road_access", "neighbourhood"];
const QUALITY: [string, string][] = [["excellent", "Excellent"], ["good", "Good"], ["average", "Average"], ["poor", "Poor"]];

function Detail({ r, canWrite, refresh }: { r: Review; canWrite: boolean; refresh: () => void }) {
  const qc = useQueryClient();
  const { busy, run } = useRunner(refresh);
  const [visit, setVisit] = useState(r.site_visit_scheduled_at ? String(r.site_visit_scheduled_at).slice(0, 16) : "");
  const s = (v: unknown) => (v == null ? "" : String(v));
  const [insp, setInsp] = useState({
    address: !!r.address_matched, road: !!r.road_access, encroach: !!r.encroachment_observed,
    plot: s(r.measured_plot_area_sqft), built: s(r.measured_builtup_area_sqft), stage: s(r.construction_stage_percent),
    quality: r.quality_rcc ?? "", neighbourhood: r.neighbourhood ?? "", occupancy: r.occupancy ?? "",
  });
  const [val, setVal] = useState({ market: s(r.market_value), circle: s(r.circle_rate_value), distress: s(r.distress_value), eligible: s(r.eligible_value) });
  const [grade, setGrade] = useState(r.risk_grade ?? "");
  const [note, setNote] = useState("");
  const [conditions, setConditions] = useState(r.conditions ?? "");
  const n = (v: string) => (v ? Number(v) : null);

  const photos = useQuery({ queryKey: ["screen", "photos", r.id], queryFn: () => must<{ photo_type: string }[]>(db().from("technical_review_photos").select("photo_type").eq("technical_review_id", r.id)) });
  const have = new Set((photos.data ?? []).map((p) => p.photo_type));

  const upload = (type: string, file: File) => run(async () => {
    if (file.size > 10 * 1024 * 1024) throw new Error("Photos can be up to 10 MB.");
    const path = `properties/${r.property_id}/${r.id}/${type}-${Date.now()}.${file.type === "image/png" ? "png" : "jpg"}`;
    const up = await db().storage.from("property").upload(path, file, { contentType: file.type });
    if (up.error) throw up.error;
    await call("add_inspection_photo", { p_review_id: r.id, p_photo_type: type, p_storage_path: path });
    await qc.invalidateQueries({ queryKey: ["screen", "photos", r.id] });
  }, `${nice(type)} photo added`);

  const saveInspection = () => run(() => call("record_site_inspection", {
    p_review_id: r.id, p_address_matched: insp.address, p_road_access: insp.road, p_encroachment_observed: insp.encroach,
    p_plot_area_sqft: n(insp.plot), p_builtup_area_sqft: n(insp.built), p_construction_stage_percent: n(insp.stage),
    p_quality_rcc: insp.quality || null, p_neighbourhood: insp.neighbourhood || null, p_occupancy: insp.occupancy || null,
  }), "Inspection saved");
  const decide = (decision: string, done: string) => run(() => call("decide_technical", {
    p_review_id: r.id, p_decision: decision, p_risk_grade: grade || null, p_notes: note || null, p_conditions: conditions || null, p_reason_code: null,
  }), done);

  const tick = (k: "address" | "road" | "encroach", label: string) => (
    <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
      <Checkbox checked={insp[k]} disabled={!canWrite} onCheckedChange={(v) => setInsp({ ...insp, [k]: v === true })} /> {label}
    </label>
  );

  return (
    <>
      <Panel title="1. Site visit">
        <div className="flex flex-wrap items-end gap-2">
          <Text label="Visit date and time" type="datetime-local" value={visit} onChange={setVisit} />
          {canWrite && <Button size="sm" className="cursor-pointer" disabled={busy || !visit} onClick={() => void run(() => call("schedule_site_visit", { p_review_id: r.id, p_scheduled_at: new Date(visit).toISOString() }), "Visit scheduled")}>Schedule</Button>}
        </div>
      </Panel>
      <Panel title="2. Inspection" action={canWrite && <Button size="sm" className="text-xs cursor-pointer" disabled={busy} onClick={() => void saveInspection()}>Save inspection</Button>}>
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-3">{tick("address", "Address matches")}{tick("road", "Has road access")}{tick("encroach", "Encroachment seen")}</div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Text label="Plot area (sq ft)" type="number" value={insp.plot} onChange={(plot) => setInsp({ ...insp, plot })} />
            <Text label="Built-up area (sq ft)" type="number" value={insp.built} onChange={(built) => setInsp({ ...insp, built })} />
            <Text label="Construction complete (%)" type="number" value={insp.stage} onChange={(stage) => setInsp({ ...insp, stage })} />
            <Pick label="Construction quality" value={insp.quality} onChange={(quality) => setInsp({ ...insp, quality })} options={QUALITY} />
            <Pick label="Neighbourhood" value={insp.neighbourhood} onChange={(neighbourhood) => setInsp({ ...insp, neighbourhood })} options={["prime", "good", "developing", "rural", "high_risk"].map((x) => [x, nice(x)])} />
            <Pick label="Occupancy" value={insp.occupancy} onChange={(occupancy) => setInsp({ ...insp, occupancy })} options={["self_occupied", "vacant", "tenant_occupied", "commercial_use", "industrial_use", "mixed_use"].map((x) => [x, nice(x)])} />
          </div>
        </div>
      </Panel>
      <Panel title={`3. Photographs (${PHOTOS.filter((p) => have.has(p)).length} of ${PHOTOS.length})`} hint="All twelve are needed before approval.">
        <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {PHOTOS.map((type) => (
            <label key={type} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${canWrite ? "cursor-pointer" : ""} ${have.has(type) ? "border-success-border bg-success-bg text-success-fg" : "border-border"}`}>
              {have.has(type) ? <CheckCircle2 className="size-4 shrink-0" aria-label="Added" /> : <Camera className="size-4 shrink-0 text-muted-foreground" />}
              <span className="truncate">{nice(type)}</span>
              {canWrite && <input type="file" accept="image/jpeg,image/png" className="sr-only" aria-label={`Upload ${nice(type)}`} disabled={busy}
                onChange={(e) => { const file = e.target.files?.[0]; if (file) void upload(type, file); e.target.value = ""; }} />}
            </label>
          ))}
        </div>
      </Panel>
      <Panel title="4. Valuation" action={canWrite && (
        <Button size="sm" className="text-xs cursor-pointer" disabled={busy || !val.market}
          onClick={() => void run(() => call("record_valuation", { p_review_id: r.id, p_market_value: n(val.market), p_circle_rate_value: n(val.circle), p_distress_value: n(val.distress), p_eligible_value: n(val.eligible) }), "Valuation saved")}>Save valuation</Button>
      )}>
        <div className="grid gap-3 sm:grid-cols-4">
          <Text label="Market value (₹)" required type="number" value={val.market} onChange={(market) => setVal({ ...val, market })} />
          <Text label="Circle-rate value (₹)" type="number" value={val.circle} onChange={(circle) => setVal({ ...val, circle })} />
          <Text label="Distress value (₹)" type="number" value={val.distress} onChange={(distress) => setVal({ ...val, distress })} />
          <Text label="Eligible value (₹)" type="number" value={val.eligible} onChange={(eligible) => setVal({ ...val, eligible })} />
        </div>
      </Panel>
      <Panel title="5. Decision" hint={r.status !== "pending" ? `Decided: ${nice(r.status)}` : undefined}>
        {canWrite && !atReview(r, "technical_review") && (
          <p className="rounded-lg border border-warning-border bg-warning-bg p-3 text-sm text-warning-fg">
            The decision is recorded while the file is at Technical Review. It is at {nice(r.applications?.stage)} — move it in Loan Applications → Next step.
          </p>
        )}
        {canWrite && atReview(r, "technical_review") && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Pick label="Risk grade" value={grade} onChange={setGrade} options={[["T1", "T1 — sound"], ["T2", "T2 — minor points"], ["T3", "T3 — serious points"], ["T4", "T4 — not acceptable"]]} />
              <Text label="Conditions" value={conditions} onChange={setConditions} />
              <Text label="Note (needed to reject, return or hold)" area value={note} onChange={setNote} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" className="cursor-pointer" disabled={busy} onClick={() => void decide("approve", "Approved")}>Approve</Button>
              <Button size="sm" variant="outline" className="cursor-pointer" disabled={busy} onClick={() => void decide("approve_with_conditions", "Approved with conditions")}>Approve with conditions</Button>
              <Button size="sm" variant="outline" className="cursor-pointer" disabled={busy} onClick={() => void decide("return", "Returned")}>Return</Button>
              <Button size="sm" variant="destructive" className="cursor-pointer" disabled={busy} onClick={() => void decide("reject", "Rejected")}>Reject</Button>
            </div>
          </div>
        )}
      </Panel>
    </>
  );
}

export default function ValuationDesk() {
  return <ReviewDesk kind="technical" table="technical_reviews" openFn="open_technical_review" vendorType="valuer" vendorArg="p_valuer_id"
    detail={(r, canWrite, refresh) => <Detail r={r} canWrite={canWrite} refresh={refresh} />} />;
}
