/**
 * Are the "every permission works" database rules (migration 0092) installed?
 *
 * The website and the database are updated separately. Until the SQL has been run,
 * a restrictive tick (export, delete, raise a query, …) has not yet been given to
 * the roles that could already do the thing, so hiding the button on the tick alone
 * would take away something people have today. While this answers "no", those
 * buttons follow the old rule; once it answers "yes" the tick decides.
 */
import { useQuery } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";

export function useWiringReady(signedIn: boolean): boolean {
  const q = useQuery({
    queryKey: ["permission-wiring"],
    enabled: signedIn && isSupabaseConfigured,
    staleTime: 10 * 60 * 1000,
    retry: false,
    queryFn: async (): Promise<number> => {
      const { data, error } = await requireSupabase().rpc("permission_wiring_version");
      return error ? 0 : Number(data) || 0;
    },
  });
  return (q.data ?? 0) >= 1;
}
