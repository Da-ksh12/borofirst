/**
 * Status change history — an audit trail, not a place to make changes.
 * Status transitions happen through the entity's own screen (e.g. the lead
 * status dropdown on Lead Detail); this reads what was already recorded
 * there via `change_status()` (migration 0027). `status_history_read` RLS
 * lets any employee read the full table, but "My Status" narrows to the
 * caller's own changes client-side to match what the page promises.
 */
import { useQuery } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";

export type StatusHistoryEntry = {
  id: number;
  status_domain: string;
  entity_type: string;
  entity_id: string;
  from_status: string | null;
  to_status: string;
  reason: string | null;
  notes: string | null;
  changed_at: string;
};

export function useMyStatusHistory(userId: string | undefined, limit = 200) {
  return useQuery({
    queryKey: ["status-history", "mine", userId, limit],
    enabled: isSupabaseConfigured && Boolean(userId),
    queryFn: async (): Promise<StatusHistoryEntry[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("status_history")
        .select("id,status_domain,entity_type,entity_id,from_status,to_status,reason,notes,changed_at")
        .eq("changed_by", userId!)
        .order("changed_at", { ascending: false })
        .limit(limit);
      if (error) throw toAppError(error);
      return (data ?? []) as StatusHistoryEntry[];
    },
  });
}
