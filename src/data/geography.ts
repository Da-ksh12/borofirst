/**
 * Geography reference data — states, seeded from the client's own documented
 * list (BUG-03, `database/seed/0001_geography_india.sql`, 36 states/UTs).
 *
 * Districts and cities are seeded for Madhya Pradesh only, pending the rest
 * from the client — see `docs/templates/README.md`. No `useCities()` hook
 * exists yet for that reason: a cascading picker that's empty for 35 of 36
 * states would look broken rather than honestly incomplete. State selection
 * alone is fully real and used here.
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
