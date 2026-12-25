/**
 * Name, designation and branch of employees the signed-in person may not be allowed to open
 * (typically their own manager at another office). Backed by employee_labels() (0100).
 * If that function is not installed yet the query simply fails and the screens fall back to what they had.
 */
import { useQuery } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";

export type EmployeeLabel = { employee_id: string; full_name: string; designation_name: string | null; org_unit_name: string | null };

export function useEmployeeLabels(ids: Array<string | null | undefined>) {
  const list = [...new Set(ids.filter((x): x is string => !!x))].sort().slice(0, 200);
  return useQuery({
    queryKey: ["employee-labels", list.join(",")],
    enabled: isSupabaseConfigured && list.length > 0,
    staleTime: 5 * 60 * 1000,
    retry: false,
    queryFn: async (): Promise<Map<string, EmployeeLabel>> => {
      const { data, error } = await (requireSupabase() as unknown as {
        rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: EmployeeLabel[] | null; error: { message: string } | null }>;
      }).rpc("employee_labels", { p_ids: list });
      if (error) throw new Error(error.message);
      return new Map((data ?? []).map((r) => [r.employee_id, r]));
    },
  });
}
