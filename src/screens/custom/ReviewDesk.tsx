/**
 * The shared frame of the Legal and Valuation desks: the list of reviews, and
 * "open a review" — picking the loan file and its property (recording the
 * property first if the file has none).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { Plus } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { FormModal, FormFooter, FormError } from "@/components/ui/form-modal.tsx";
import { usePermissions, useAuthContext } from "@/hooks/use-iam.ts";
import DeleteRecordButton from "@/components/DeleteRecordButton.tsx";
import { toAppError } from "@/lib/errors.ts";
import { notify } from "@/lib/toast.ts";
import { db, must, call, nice, useRunner, Text, Pick, Search } from "./shared.tsx";

export type Review = Record<string, any>;

export default function ReviewDesk({ kind, table, openFn, vendorType, vendorArg, detail }: {
  kind: "legal" | "technical";
  table: "legal_reviews" | "technical_reviews";
  openFn: "open_legal_review" | "open_technical_review";
  vendorType: "advocate" | "valuer";
  vendorArg: "p_advocate_id" | "p_valuer_id";
  detail: (review: Review, canWrite: boolean, refresh: () => void) => React.ReactNode;
}) {
  const qc = useQueryClient();
  const perms = usePermissions();
  const canWrite = perms.isSuperAdmin || perms.can(kind, "edit") || perms.can(kind, "approve");
  const [selected, setSelected] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const q = useQuery({
    queryKey: ["screen", table],
    queryFn: () => must<Review[]>(db().from(table)
      .select("*,applications(application_number,requested_amount,stage,customers(first_name,last_name)),properties(property_code,address_line1,pincode),panel_vendors(full_name)")
      .eq("is_current", true).order("created_at", { ascending: false })),
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["screen", table] });
  const current = q.data?.find((r) => r.id === selected) ?? null;
  const who = (r: Review) => [r.applications?.customers?.first_name, r.applications?.customers?.last_name].filter(Boolean).join(" ");

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        {canWrite && <Button size="sm" className="gap-1.5 text-xs cursor-pointer" data-testid="screen-add" onClick={() => setOpening(true)}><Plus className="size-3.5" /> Open a review</Button>}
      </div>
      {q.isLoading ? <Skeleton className="h-40 w-full" /> : q.error ? <FormError>{toAppError(q.error).message}</FormError> : !q.data?.length ? (
        <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">No reviews yet. Open one for a loan file that has property.</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {q.data.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => setSelected(r.id)} aria-pressed={selected === r.id}
                className={`w-full cursor-pointer rounded-xl border p-3 text-left ${selected === r.id ? "border-primary bg-primary/10" : "border-border bg-card hover:bg-muted/60"}`}>
                <span className="flex items-center justify-between gap-2"><span className="font-mono text-xs">{r.applications?.application_number}</span><StatusChip status={r.status} size="sm" /></span>
                <span className="mt-1 block text-sm font-semibold">{who(r) || "—"}</span>
                <span className="block truncate text-xs text-muted-foreground">{r.properties?.address_line1}</span>
                <span className="mt-1 block text-xs text-muted-foreground">{r.risk_grade ? `Risk ${r.risk_grade} · ` : ""}{r.panel_vendors?.full_name ?? nice(vendorType) + " not assigned"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {current && (
        <div key={current.id} className="space-y-4">
          {canWrite && current.status === "pending" && <Assign review={current} vendorType={vendorType} onDone={refresh} />}
          {perms.wired && perms.allow("properties.delete", false) && current.property_id && (
            <DeleteRecordButton table="properties" id={current.property_id} what="this property" label="Delete property" detail="The property is removed from the register. Reviews already done on it keep their history." onDone={refresh} />
          )}
          {detail(current, canWrite && current.status === "pending", refresh)}
        </div>
      )}
      {opening && <OpenDialog openFn={openFn} vendorType={vendorType} vendorArg={vendorArg} onClose={() => setOpening(false)} onDone={(id) => { refresh(); setSelected(id); }} />}
    </div>
  );
}

/** The desks record a decision only while the file sits at that review. */
export const atReview = (r: Review, stage: "legal_review" | "technical_review") => r.applications?.stage === stage;

function Assign({ review, vendorType, onDone }: { review: Review; vendorType: "advocate" | "valuer"; onDone: () => void }) {
  const [vendor, setVendor] = useState(review[vendorType === "advocate" ? "panel_advocate_id" : "panel_valuer_id"] ?? "");
  const { busy, run } = useRunner(onDone);
  const vendors = useQuery({ queryKey: ["lookup", "panel", vendorType], queryFn: () => must<any[]>(db().from("panel_vendors").select("id,full_name,firm_name").eq("vendor_type", vendorType).eq("is_active", true).is("deleted_at", null)) });
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-card p-3">
      <div className="min-w-56"><Pick label={vendorType === "advocate" ? "Panel advocate" : "Panel valuer"} value={vendor} onChange={setVendor} placeholder="Not assigned"
        options={(vendors.data ?? []).map((v) => [v.id, v.firm_name ? `${v.full_name} (${v.firm_name})` : v.full_name])} /></div>
      <Button size="sm" variant="outline" className="h-9 cursor-pointer" disabled={busy || !vendor}
        onClick={() => void run(() => call(vendorType === "advocate" ? "assign_panel_advocate" : "assign_panel_valuer",
          vendorType === "advocate" ? { p_review_id: review.id, p_advocate_id: vendor, p_notes: null } : { p_review_id: review.id, p_valuer_id: vendor, p_notes: null }), "Assigned")}>Assign</Button>
    </div>
  );
}

function OpenDialog({ openFn, vendorType, vendorArg, onClose, onDone }: { openFn: string; vendorType: string; vendorArg: string; onClose: () => void; onDone: (id: string) => void }) {
  const employeeId = useAuthContext()?.employee?.id ?? null;
  const [file, setFile] = useState("");
  const [vendor, setVendor] = useState("");
  const [property, setProperty] = useState("");
  const [p, setP] = useState({ type: "", address: "", pincode: "", state: "", value: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const files = useQuery({ queryKey: ["lookup", "desk-files"], queryFn: () => must<any[]>(db().from("applications").select("id,application_number,customers(first_name,last_name)").is("deleted_at", null).in("stage", ["draft", "customer_registered", "documents_pending", "documents_received", "credit_review", "credit_approved", "operations_review", "legal_review", "technical_review"]).limit(500)) });
  const linked = useQuery({ queryKey: ["lookup", "desk-linked", file], enabled: !!file, queryFn: () => must<any[]>(db().from("application_properties").select("property_id,properties(property_code,address_line1)").eq("application_id", file)) });
  const types = useQuery({ queryKey: ["lookup", "property-types"], queryFn: () => must<any[]>(db().from("property_types").select("code,name").order("name")) });
  const states = useQuery({ queryKey: ["lookup", "states-desk"], queryFn: () => must<any[]>(db().from("states").select("id,name").order("name")) });
  const vendors = useQuery({ queryKey: ["lookup", "panel", vendorType], queryFn: () => must<any[]>(db().from("panel_vendors").select("id,full_name,firm_name").eq("vendor_type", vendorType).eq("is_active", true).is("deleted_at", null)) });
  const hasProperty = (linked.data?.length ?? 0) > 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!file) return setError("Pick the loan file.");
    if (!hasProperty && (!p.type || p.address.trim().length < 5)) return setError("Give the property type and address.");
    if (hasProperty && !property && linked.data!.length > 1) return setError("Pick which property.");
    if (p.pincode && !/^[1-9][0-9]{5}$/.test(p.pincode)) return setError("PIN code is 6 digits.");
    setBusy(true);
    try {
      let propertyId = property || linked.data?.[0]?.property_id;
      if (!hasProperty) {
        propertyId = await call<string>("register_property", { p_property_type_code: p.type, p_address_line1: p.address.trim(), p_state_id: p.state || null, p_pincode: p.pincode || null });
        await call("link_property_to_application", { p_application_id: file, p_property_id: propertyId, p_declared_value: p.value ? Number(p.value) : null });
      }
      const id = await call<string>(openFn, { p_application_id: file, p_property_id: propertyId, p_officer_id: employeeId, [vendorArg]: vendor || null });
      notify.success("Review opened");
      onDone(id);
      onClose();
    } catch (err) {
      setError(toAppError(err).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormModal open onClose={onClose} busy={busy} size="lg" title="Open a review" icon={Plus}>
      <form onSubmit={(e) => void submit(e)} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {error && <FormError>{error}</FormError>}
        <Search label="Loan file" required value={file} onChange={(v) => { setFile(v); setProperty(""); }}
          options={(files.data ?? []).map((a) => ({ value: a.id, label: a.application_number, hint: [a.customers?.first_name, a.customers?.last_name].filter(Boolean).join(" ") }))} />
        {file && hasProperty && linked.data!.length > 1 && (
          <Pick label="Property" value={property} onChange={setProperty} options={linked.data!.map((l) => [l.property_id, `${l.properties?.property_code} — ${l.properties?.address_line1}`])} />
        )}
        {file && !linked.isLoading && !hasProperty && (
          <div className="grid gap-3 sm:grid-cols-2">
            <p className="text-xs text-muted-foreground sm:col-span-full">This file has no property yet. Record it here.</p>
            <Pick label="Property type" required value={p.type} onChange={(type) => setP({ ...p, type })} options={(types.data ?? []).map((t) => [t.code, t.name])} />
            <Pick label="State" value={p.state} onChange={(state) => setP({ ...p, state })} options={(states.data ?? []).map((s) => [s.id, s.name])} />
            <Text label="Address" required area value={p.address} onChange={(address) => setP({ ...p, address })} />
            <Text label="PIN code" value={p.pincode} onChange={(pincode) => setP({ ...p, pincode })} />
            <Text label="Declared value (₹)" type="number" value={p.value} onChange={(value) => setP({ ...p, value })} />
          </div>
        )}
        <Pick label={vendorType === "advocate" ? "Panel advocate" : "Panel valuer"} value={vendor} onChange={setVendor} placeholder="Assign later"
          options={(vendors.data ?? []).map((v) => [v.id, v.firm_name ? `${v.full_name} (${v.firm_name})` : v.full_name])} />
        <FormFooter>
          <Button type="button" variant="outline" className="flex-1 cursor-pointer" onClick={onClose}>Cancel</Button>
          <Button type="submit" className="flex-1 cursor-pointer" disabled={busy}>{busy ? "Opening…" : "Open review"}</Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}
