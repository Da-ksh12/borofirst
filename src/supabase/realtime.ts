/**
 * Supabase Realtime infrastructure.
 *
 * Phase 03 scope: INFRASTRUCTURE ONLY — no business module subscribes here yet.
 *
 * Why this exists: Convex made every `useQuery` a live subscription implicitly.
 * Supabase does not. Each place that relied on that behaviour must opt in
 * explicitly during Phase 03b, and this module is the single seam for it so the
 * pattern stays consistent (and so channels are actually cleaned up).
 *
 * Realtime must also be enabled per table on the server:
 *   ALTER PUBLICATION supabase_realtime ADD TABLE public.<table>;
 */
import type {
  RealtimeChannel,
  RealtimePostgresChangesPayload,
} from "@supabase/supabase-js";
import { getSupabase } from "./client.ts";
import { createLogger } from "@/lib/logger.ts";

const log = createLogger("supabase:realtime");

export type ChangeEvent = "INSERT" | "UPDATE" | "DELETE" | "*";

export type TableSubscription = {
  /** Table name in the `public` schema. */
  table: string;
  /** Which events to listen for. Defaults to all. */
  event?: ChangeEvent;
  /** PostgREST filter, e.g. `assigned_to_id=eq.<uuid>`. */
  filter?: string;
};

export type Unsubscribe = () => void;

/**
 * Subscribe to Postgres changes on a table.
 *
 * Returns an unsubscribe function; callers MUST invoke it on unmount or the
 * channel leaks and the connection cap is reached under load.
 *
 * No-ops safely (returning a no-op unsubscribe) when Supabase is unconfigured,
 * so call sites need no environment guard of their own.
 */
export function subscribeToTable<T extends Record<string, unknown>>(
  sub: TableSubscription,
  onChange: (payload: RealtimePostgresChangesPayload<T>) => void,
): Unsubscribe {
  const supabase = getSupabase();
  if (!supabase) {
    log.debug(`Skipping subscription to "${sub.table}" — not configured.`);
    return () => {};
  }

  const channelName = `realtime:${sub.table}:${sub.filter ?? "all"}`;

  const channel: RealtimeChannel = supabase
    .channel(channelName)
    .on(
      "postgres_changes",
      {
        event: sub.event ?? "*",
        schema: "public",
        table: sub.table,
        ...(sub.filter ? { filter: sub.filter } : {}),
      },
      (payload: RealtimePostgresChangesPayload<T>) => {
        log.debug(`${sub.table} ${payload.eventType}`);
        onChange(payload);
      },
    )
    .subscribe((status) => {
      log.debug(`Channel "${channelName}" → ${status}`);
    });

  return () => {
    void supabase.removeChannel(channel);
    log.debug(`Channel "${channelName}" removed.`);
  };
}

/** Remove every open channel. Useful on sign-out. */
export function removeAllChannels(): void {
  const supabase = getSupabase();
  if (!supabase) return;
  void supabase.removeAllChannels();
  log.info("All channels removed.");
}
