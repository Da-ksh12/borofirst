/**
 * Activity Logs.
 *
 * `/activity` used to redirect to `AnalyticsPage` — a stub, not a bug (see
 * docs/RUNTIME_APPLICATION_AUDIT.md RC-2).
 *
 * `audit.record_changes` (the generic before/after column-change log this
 * session has read directly from Postgres many times) is NOT usable here:
 * PostgREST only exposes the `public` and `graphql_public` schemas
 * (confirmed live earlier this session — `audit` returns
 * `PGRST106 Invalid schema`). `domain_events` is the real alternative,
 * already built for exactly this purpose: `domain_events_read` (0031) is
 * gated by `is_super_admin() OR company scope OR own org unit/department OR
 * own actions OR has_permission('audit_logs','audit_view')` — a permission
 * that exists specifically to view this log — and the table is genuinely
 * append-only (no INSERT/UPDATE/DELETE policy at all; only `emit_event()`,
 * SECURITY DEFINER, writes to it). This is the system's real activity feed,
 * not a repurposed table.
 */
import { useQuery } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";

export type ActivityEvent = {
  id: number;
  event_code: string;
  entity_type: string;
  entity_id: string | null;
  actor_name: string | null;
  actor_role: string | null;
  occurred_at: string;
  payload: Record<string, unknown>;
};

type Raw = Omit<ActivityEvent, "actor_name"> & {
  users: { full_name: string } | null;
};

const SELECT = `
  id, event_code, entity_type, entity_id, actor_role, occurred_at, payload,
  users!domain_events_actor_user_id_fkey ( full_name )
`;

export type ActivityFilters = {
  entityType?: string;
  eventPrefix?: string;
  search?: string;
  limit?: number;
};

export function useActivityLog(filters: ActivityFilters = {}) {
  const { entityType, eventPrefix, search, limit = 100 } = filters;
  return useQuery({
    queryKey: ["activity-log", entityType ?? "all", eventPrefix ?? "all", search ?? "", limit],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<ActivityEvent[]> => {
      const supabase = requireSupabase();
      let q = supabase
        .from("domain_events")
        .select(SELECT)
        .order("occurred_at", { ascending: false })
        .limit(limit);

      if (entityType && entityType !== "All") q = q.eq("entity_type", entityType);
      if (eventPrefix && eventPrefix !== "All") q = q.like("event_code", `${eventPrefix}.%`);
      if (search?.trim()) q = q.ilike("event_code", `%${search.trim()}%`);

      const { data, error } = await q;
      if (error) throw toAppError(error);
      return ((data ?? []) as unknown as Raw[]).map((r) => {
        const { users, ...rest } = r;
        return { ...rest, actor_name: users?.full_name ?? null };
      });
    },
  });
}

/** Distinct entity types seen recently — drives the filter dropdown from
 *  real data instead of a hardcoded, driftable list. */
export function useActivityEntityTypes() {
  return useQuery({
    queryKey: ["activity-log", "entity-types"],
    enabled: isSupabaseConfigured,
    staleTime: 60 * 1000,
    queryFn: async (): Promise<string[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("domain_events")
        .select("entity_type")
        .order("entity_type")
        .limit(2000);
      if (error) throw toAppError(error);
      const types = new Set((data ?? []).map((r) => (r as { entity_type: string }).entity_type));
      return [...types].sort();
    },
  });
}
