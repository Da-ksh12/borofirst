/**
 * The commission agreed with ONE partner, changed one term at a time.
 *
 * A change never overwrites a rate: the old term ends the day before and a new term starts, so loans already
 * disbursed keep the rate that applied to them. New terms wait for approval by someone who may approve finance.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Loader2, Pencil, Plus, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { Combobox } from "@/components/ui/combobox.tsx";
import { Field } from "@/components/ui/form-modal.tsx";
import { usePermissions } from "@/hooks/use-iam.ts";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { usePartnerEarnings, usePartnerTermActions, usePartnerTerms, type PartnerTerm } from "@/data/partner-admin.ts";

const today = () => new Date().toISOString().slice(0, 10);
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—");

function useNamed(table: "products" | "lenders") {
  return useQuery({
    queryKey: ["lookup", "partner-terms", table],
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await requireSupabase().from(table).select("id,name").is("deleted_at", null).order("name").limit(500);
      if (error) throw toAppError(error);
      return (data ?? []) as { id: string; name: string }[];
    },
  });
}

export default function PartnerCommissionTab({ partnerId, partnerName }: { partnerId: string; partnerName: string }) {
  const perms = usePermissions();
  const canEdit = perms.can("financials", "edit");
  const terms = usePartnerTerms(partnerId);
  const earned = usePartnerEarnings(partnerId);
  const act = usePartnerTermActions(partnerId);
  const products = useNamed("products");
  const lenders = useNamed("lenders");
  const [adding, setAdding] = useState(false);
  const [changing, setChanging] = useState<PartnerTerm | null>(null);
  const [rate, setRate] = useState("");
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState("");
  const [productId, setProductId] = useState("");
  const [lenderId, setLenderId] = useState("");

  const reset = () => { setAdding(false); setChanging(null); setRate(""); setFrom(today()); setTo(""); setProductId(""); setLenderId(""); };
  const fail = (e: unknown) => toast.error("Could not save", { description: toAppError(e).message });
  const rateOk = Number(rate) > 0 && Number(rate) <= 100;

  const submit = () => {
    if (!rateOk) { toast.error("Enter a rate between 0 and 100"); return; }
    if (changing) {
      act.changeRate.mutate({ old: changing, rate: Number(rate), from }, { onSuccess: () => { toast.success("New rate saved. It starts on the date you chose."); reset(); }, onError: fail });
    } else {
      if (to && to < from) { toast.error("The end date is before the start date"); return; }
      act.add.mutate({ productId: productId || null, lenderId: lenderId || null, rate: Number(rate), from, to: to || null }, { onSuccess: () => { toast.success("Commission term added"); reset(); }, onError: fail });
    }
  };

  const busy = act.add.isPending || act.changeRate.isPending;
  const showForm = adding || !!changing;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3">
        <p className="text-sm">Commission for <b>{partnerName}</b>. Each change is a new term with its own start date, so past loans keep the rate that applied to them.</p>
        <p className="text-sm text-muted-foreground">Earned so far: <b className="text-foreground">₹{(earned.data?.total ?? 0).toLocaleString("en-IN")}</b> ({earned.data?.count ?? 0} entries)</p>
      </div>

      {terms.isLoading ? <Skeleton className="h-24 w-full" /> : (terms.data ?? []).length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">No personal commission terms. This partner earns the general rates for their category. Add a term to give them their own rate.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead><tr className="bg-muted/50 text-left text-xs"><th className="p-2.5">Applies to</th><th className="p-2.5">Rate</th><th className="p-2.5">From</th><th className="p-2.5">Until</th><th className="p-2.5">Approval</th><th className="p-2.5" /></tr></thead>
            <tbody>
              {(terms.data ?? []).map((t) => {
                const live = t.is_active && (!t.effective_to || t.effective_to >= today());
                return (
                  <tr key={t.id} className="border-t">
                    <td className="p-2.5">{t.products?.name ?? "All products"} · {t.lenders?.name ?? "All banks"}</td>
                    <td className="p-2.5 font-semibold">{t.rate_percent != null ? `${Number(t.rate_percent)}%` : "—"}</td>
                    <td className="p-2.5">{day(t.effective_from)}</td>
                    <td className="p-2.5">{day(t.effective_to)}{!t.is_active && " (ended)"}</td>
                    <td className="p-2.5"><StatusChip status={t.approval_status} size="sm" /></td>
                    <td className="p-2.5">
                      {canEdit && (
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {t.approval_status !== "approved" && <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" disabled={act.approve.isPending} onClick={() => act.approve.mutate(t.id, { onSuccess: () => toast.success("Term approved"), onError: fail })}><Check className="size-3" aria-hidden="true" /> Approve</Button>}
                          {live && <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" onClick={() => { setAdding(false); setChanging(t); setRate(String(t.rate_percent ?? "")); setFrom(today()); }}><Pencil className="size-3" aria-hidden="true" /> Change rate</Button>}
                          {live && <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs text-danger hover:text-danger" disabled={act.end.isPending} onClick={() => { if (window.confirm("Stop using this term from today?")) act.end.mutate(t.id, { onSuccess: () => toast.success("Term ended"), onError: fail }); }}><XCircle className="size-3" aria-hidden="true" /> End</Button>}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {canEdit && !showForm && <Button size="sm" className="gap-1.5" onClick={() => { reset(); setAdding(true); }}><Plus className="size-4" aria-hidden="true" /> Add a commission term</Button>}

      {canEdit && showForm && (
        <div className="space-y-3 rounded-xl border bg-muted/20 p-4">
          <p className="text-sm font-semibold">{changing ? `Change the rate for ${changing.products?.name ?? "all products"} · ${changing.lenders?.name ?? "all banks"}` : "New commission term"}</p>
          <div className="grid gap-3 sm:grid-cols-4">
            {!changing && <Field label="Product" hint="Empty = every product"><Combobox options={(products.data ?? []).map((x) => ({ value: x.id, label: x.name }))} value={productId} onChange={setProductId} loading={products.isLoading} searchPlaceholder="Search products…" emptyText="None." /></Field>}
            {!changing && <Field label="Bank" hint="Empty = every bank"><Combobox options={(lenders.data ?? []).map((x) => ({ value: x.id, label: x.name }))} value={lenderId} onChange={setLenderId} loading={lenders.isLoading} searchPlaceholder="Search banks…" emptyText="None." /></Field>}
            <Field label={changing ? "New rate (% of loan)" : "Rate (% of loan)"} required><Input type="number" min="0" max="100" step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} className="h-9 text-sm" /></Field>
            <Field label="Starts on" required><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 text-sm" /></Field>
            {!changing && <Field label="Ends on"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 text-sm" /></Field>}
          </div>
          <div className="flex gap-2">
            <Button size="sm" disabled={busy} onClick={submit}>{busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Save term</Button>
            <Button size="sm" variant="outline" onClick={reset} disabled={busy}>Cancel</Button>
          </div>
          <p className="text-xs text-muted-foreground">The term waits for approval before it is used to calculate commission.</p>
        </div>
      )}
    </div>
  );
}
