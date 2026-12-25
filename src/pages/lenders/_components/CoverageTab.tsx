/** Locations a lender serves, grouped by state, with a clear "whole state" vs "city" distinction. */
import { useMemo, useState } from "react";
import { MapPin, Plus, X, Ban } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { notify } from "@/lib/toast.ts";
import { useLenderCoverage, useRemoveCoverage } from "@/data/lenders.ts";
import CoverageDialog from "./CoverageDialog.tsx";

export default function CoverageTab({ lenderId, canWrite }: { lenderId: string; canWrite: boolean }) {
  const q = useLenderCoverage(lenderId);
  const remove = useRemoveCoverage();
  const [adding, setAdding] = useState(false);

  const groups = useMemo(() => {
    const m = new Map<string, { state: string; whole: { id: string; ok: boolean } | null; cities: { id: string; name: string; ok: boolean }[] }>();
    for (const r of q.data ?? []) {
      const key = r.state_id ?? "none";
      const g = m.get(key) ?? { state: r.state_name ?? "Other", whole: null, cities: [] };
      if (r.city_id) g.cities.push({ id: r.id, name: r.city_name ?? "City", ok: r.is_serviceable });
      else g.whole = { id: r.id, ok: r.is_serviceable };
      m.set(key, g);
    }
    return [...m.values()].sort((a, b) => a.state.localeCompare(b.state));
  }, [q.data]);

  const del = (id: string) => remove.mutate(id, { onSuccess: () => notify.success("Location removed"), onError: (e) => notify.error(e, "Could not remove location") });

  return (
    <div className="space-y-3">
      {canWrite && (
        <div className="flex justify-end">
          <Button size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => setAdding(true)}><Plus className="size-3.5" /> Add location</Button>
        </div>
      )}
      {q.isLoading ? <Skeleton className="h-32 w-full" /> : groups.length === 0 ? (
        <EmptyState variant="first-run" size="sm" title="No locations recorded"
          description="Record the states and cities this lender accepts applications from. When a file's city is outside every lender's coverage, Credit sees it right away."
          action={canWrite ? { label: "Add a location", onClick: () => setAdding(true), icon: Plus } : undefined} />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {groups.map((g) => (
            <div key={g.state} className="rounded-xl border border-border bg-card p-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-sm font-semibold"><MapPin className="size-4 text-primary" />{g.state}</p>
                {g.whole && (
                  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${g.whole.ok ? "bg-success-bg text-success" : "bg-danger-bg text-danger"}`}>
                    {g.whole.ok ? "Whole state served" : <><Ban className="size-3" /> Not served</>}
                    {canWrite && <button type="button" aria-label="Remove" className="ml-1 cursor-pointer opacity-70 hover:opacity-100" onClick={() => del(g.whole!.id)}><X className="size-3" /></button>}
                  </span>
                )}
              </div>
              {g.cities.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {g.cities.map((c) => (
                    <span key={c.id} className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs ${c.ok ? "border-border bg-muted/40" : "border-danger-border bg-danger-bg text-danger line-through"}`}>
                      {c.name}
                      {canWrite && <button type="button" aria-label={`Remove ${c.name}`} className="cursor-pointer opacity-60 hover:opacity-100" onClick={() => del(c.id)}><X className="size-3" /></button>}
                    </span>
                  ))}
                </div>
              ) : g.whole ? <p className="text-xs text-muted-foreground">No city-level exceptions recorded.</p> : null}
            </div>
          ))}
        </div>
      )}
      <CoverageDialog open={adding} onClose={() => setAdding(false)} lenderId={lenderId} />
    </div>
  );
}
