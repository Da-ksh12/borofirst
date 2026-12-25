/**
 * Add a location a lender serves (or explicitly does not serve). A state with no
 * city means "the whole state"; a city narrows it. The lender matching engine
 * (`eligible_lenders_for`) uses these rows to drop lenders that don't cover the
 * customer's city.
 */
import { useEffect, useState } from "react";
import { MapPinned } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { FormModal, FormFooter, FormError, Field } from "@/components/ui/form-modal.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { useStates } from "@/data/geography.ts";
import { DistrictSelect, CitySelect } from "@/components/PlaceSelect.tsx";
import { useAddCoverage } from "@/data/lenders.ts";

type Props = { open: boolean; onClose: () => void; lenderId: string };

export default function CoverageDialog({ open, onClose, lenderId }: Props) {
  const add = useAddCoverage();
  const states = useStates();
  const [stateId, setStateId] = useState("");
  const [districtId, setDistrictId] = useState("");
  const [cityId, setCityId] = useState("");
  const [serviceable, setServiceable] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (open) { setStateId(""); setDistrictId(""); setCityId(""); setServiceable(true); setError(null); } }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stateId) { setError("Pick a state — the lender must serve (or exclude) at least a whole state or a city."); return; }
    // Only a whole state or a city can be recorded; a district alone would silently mean the whole state.
    if (districtId && !cityId) { setError("Pick the city, or set District back to Whole state."); return; }
    try {
      await add.mutateAsync({ lender_id: lenderId, state_id: stateId, city_id: cityId || null, is_serviceable: serviceable });
      notify.success(serviceable ? "Location added" : "Location marked as not served");
      onClose();
    } catch (err) {
      setError(toAppError(err).message);
    }
  };

  return (
    <FormModal open={open} onClose={onClose} busy={add.isPending} size="sm" icon={MapPinned} title="Add location" subtitle="Where this lender accepts applications">
      <form onSubmit={(e) => void submit(e)} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {error && <FormError>{error}</FormError>}
        <Field label="State" required>
          <Select value={stateId} onValueChange={(v) => { setStateId(v); setDistrictId(""); setCityId(""); setError(null); }}>
            <SelectTrigger className="h-9 w-full text-sm"><SelectValue placeholder="Select state" /></SelectTrigger>
            <SelectContent className="max-h-64">{(states.data ?? []).map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        {stateId && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="District" hint="Optional">
              <DistrictSelect stateId={stateId} value={districtId} allLabel="Whole state" onChange={(v) => { setDistrictId(v); setCityId(""); setError(null); }} />
            </Field>
            <Field label="City" hint="Needed to limit it to one place">
              <CitySelect stateId={stateId} districtId={districtId} value={cityId} onChange={(v) => { setCityId(v); setError(null); }} />
            </Field>
          </div>
        )}
        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm">
          <span><span className="font-medium">The lender serves this location</span><span className="block text-xs text-muted-foreground">Turn off to record a place it does NOT serve.</span></span>
          <Switch checked={serviceable} onCheckedChange={setServiceable} />
        </label>
        <FormFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={add.isPending} className="flex-1 cursor-pointer">Cancel</Button>
          <Button type="submit" disabled={add.isPending} className="flex-1 cursor-pointer">{add.isPending ? "Adding…" : "Add location"}</Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}
