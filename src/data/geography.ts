/**
 * Geography reference data — states, seeded from the client's own documented
 * list (BUG-03, `database/seed/0001_geography_india.sql`, 36 states/UTs).
 *
 * Districts and cities are still seeded for Madhya Pradesh only (4 districts,
 * 4 cities), pending the rest from the client — see
 * `docs/templates/README.md`. `useDistricts`/`useCities` below are real,
 * cascading, database-backed pickers, not a stub — they just come back
 * `[]` for the 35 states with no data yet, which the caller must render as
 * an honest "not available for this state" state, never a silent dead
 * dropdown pretending to be populated.
 */
import { useQuery } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";

export type StateRow = { id: string; code: string; name: string };

export function useStates() {
  return useQuery({
    queryKey: ["states"],
    enabled: isSupabaseConfigured,
    staleTime: Infinity,
    queryFn: async (): Promise<StateRow[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("states")
        .select("id,code,name")
        .eq("is_active", true)
        .order("name");
      if (error) throw toAppError(error);
      return (data ?? []) as unknown as StateRow[];
    },
  });
}

export type DistrictRow = { id: string; code: string | null; name: string };

export function useDistricts(stateId: string | undefined) {
  return useQuery({
    queryKey: ["districts", stateId],
    enabled: isSupabaseConfigured && Boolean(stateId),
    staleTime: Infinity,
    queryFn: async (): Promise<DistrictRow[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("districts")
        .select("id,code,name")
        .eq("state_id", stateId!)
        .eq("is_active", true)
        .order("name");
      if (error) throw toAppError(error);
      return (data ?? []) as unknown as DistrictRow[];
    },
  });
}

export type CityRow = { id: string; name: string; tier: number | null };

export function useCities(districtId: string | undefined) {
  return useQuery({
    queryKey: ["cities", districtId],
    enabled: isSupabaseConfigured && Boolean(districtId),
    staleTime: Infinity,
    queryFn: async (): Promise<CityRow[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("cities")
        .select("id,name,tier")
        .eq("district_id", districtId!)
        .eq("is_active", true)
        .order("name");
      if (error) throw toAppError(error);
      return (data ?? []) as unknown as CityRow[];
    },
  });
}
