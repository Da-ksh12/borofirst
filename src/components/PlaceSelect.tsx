/**
 * District and city pickers. Always a searchable dropdown: what is saved in
 * Location Master, plus the standard India list. Picking a standard name, or
 * typing a new one, saves it to Location Master. Saving needs permission to
 * change master data; others choose from what is already saved.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Combobox, type ComboboxOption } from "@/components/ui/combobox.tsx";
import { useCities, useDistricts, useStates } from "@/data/geography.ts";
import { usePermissions } from "@/hooks/use-iam.ts";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { notify } from "@/lib/toast.ts";

type Places = Record<string, { districts: string[]; cities: string[] }>;
const ALL = "__all";
const NEW = "new:";

/** Loaded only when a form with a location is opened. */
function useStandardPlaces(stateId: string) {
  const states = useStates();
  const q = useQuery({
    queryKey: ["india-places"],
    staleTime: Infinity,
    queryFn: async () => (await import("@/data/india-places.json")).default as Places,
  });
  const name = states.data?.find((s) => s.id === stateId)?.name ?? "";
  const key = Object.keys(q.data ?? {}).find((k) => k.toLowerCase() === name.toLowerCase());
  return { stateName: name, places: key ? q.data![key]! : { districts: [], cities: [] } };
}

const useCanAddPlaces = () => {
  const perms = usePermissions();
  return perms.isSuperAdmin || perms.can("settings", "configure") || perms.can("masters", "configure");
};

async function addPlace(table: "districts" | "cities", column: "state_id" | "district_id", parent: string, name: string): Promise<string> {
  const sb = requireSupabase() as any;
  const added = await sb.from(table).insert({ [column]: parent, name }).select("id").single();
  if (!added.error) return added.data.id;
  if (added.error.code === "23505") {
    // Already there (added a moment ago, or switched off): use that one.
    const found = await sb.from(table).select("id").eq(column, parent).ilike("name", name).maybeSingle();
    if (found.data) return found.data.id;
  }
  throw toAppError(added.error);
}

const byLabel = (a: ComboboxOption, b: ComboboxOption) => a.label.localeCompare(b.label);

type Common = { value: string; onChange: (id: string) => void; allLabel?: string };

export function DistrictSelect({ stateId, value, onChange, allLabel }: Common & { stateId: string }) {
  const qc = useQueryClient();
  const saved = useDistricts(stateId || undefined);
  const { places } = useStandardPlaces(stateId);
  const canAdd = useCanAddPlaces();
  const [busy, setBusy] = useState(false);

  const have = new Set((saved.data ?? []).map((d) => d.name.toLowerCase()));
  const options: ComboboxOption[] = [
    ...(saved.data ?? []).map((d) => ({ value: d.id, label: d.name })),
    ...(canAdd ? places.districts.filter((n) => !have.has(n.toLowerCase())).map((n) => ({ value: NEW + n, label: n })) : []),
  ].sort(byLabel);

  const create = async (name: string) => {
    setBusy(true);
    try {
      const id = await addPlace("districts", "state_id", stateId, name);
      await qc.invalidateQueries({ queryKey: ["districts", stateId] });
      onChange(id);
    } catch (e) {
      notify.error(toAppError(e).message, "Could not add the district");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Combobox
      options={allLabel ? [{ value: ALL, label: allLabel }, ...options] : options}
      value={value || (allLabel ? ALL : "")}
      onChange={(v) => (v.startsWith(NEW) ? void create(v.slice(NEW.length)) : onChange(v === ALL ? "" : v))}
      onCreate={canAdd ? (name) => void create(name) : undefined}
      disabled={!stateId}
      loading={busy || (!!stateId && saved.isLoading)}
      placeholder={stateId ? "Select district" : "Pick a state first"}
      searchPlaceholder={canAdd ? "Search, or type a new district…" : "Search districts…"}
      emptyText={canAdd ? "Type the name to add it." : "Not listed. Ask an administrator to add it."}
    />
  );
}

export function CitySelect({ stateId, districtId, value, onChange, allLabel }: Common & { stateId: string; districtId: string }) {
  const qc = useQueryClient();
  const saved = useCities(districtId || undefined);
  const { stateName, places } = useStandardPlaces(stateId);
  const canAdd = useCanAddPlaces();
  const [busy, setBusy] = useState(false);

  const have = new Set((saved.data ?? []).map((c) => c.name.toLowerCase()));
  const options: ComboboxOption[] = [
    ...(saved.data ?? []).map((c) => ({ value: c.id, label: c.name })).sort(byLabel),
    // The public list knows a town's state but not its district, so say so.
    ...(canAdd ? places.cities.filter((n) => !have.has(n.toLowerCase())).map((n) => ({ value: NEW + n, label: n, group: `Towns in ${stateName} — check the district` })) : []),
  ];

  const create = async (name: string) => {
    setBusy(true);
    try {
      const id = await addPlace("cities", "district_id", districtId, name);
      await qc.invalidateQueries({ queryKey: ["cities", districtId] });
      onChange(id);
    } catch (e) {
      notify.error(toAppError(e).message, "Could not add the city");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Combobox
      options={allLabel ? [{ value: ALL, label: allLabel }, ...options] : options}
      value={value || (allLabel ? ALL : "")}
      onChange={(v) => (v.startsWith(NEW) ? void create(v.slice(NEW.length)) : onChange(v === ALL ? "" : v))}
      onCreate={canAdd ? (name) => void create(name) : undefined}
      disabled={!districtId}
      loading={busy || (!!districtId && saved.isLoading)}
      placeholder={districtId ? "Select city" : "Pick a district first"}
      searchPlaceholder={canAdd ? "Search, or type a new city…" : "Search cities…"}
      emptyText={canAdd ? "Type the name to add it." : "Not listed. Ask an administrator to add it."}
    />
  );
}
