/**
 * Realtime React bindings.
 *
 * Usage is deliberately one line per screen:
 *
 *   useRealtime("credit");        // Credit queue page
 *   useRealtime("verification");  // Legal + Technical queue
 *
 * The screen's React Query hooks then update themselves — no manual refetch,
 * no polling, no `refetchInterval`.
 */
import { useEffect, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { realtime, type ConnectionState } from "./manager.ts";
import { AREA_TABLES, type RealtimeArea } from "./registry.ts";

/**
 * Subscribe this screen to an area's tables for as long as it is mounted.
 *
 * Areas rather than raw table names so a page cannot silently drift out of
 * sync with what it actually reads — the mapping lives in one file.
 */
export function useRealtime(area: RealtimeArea, filter?: string): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    realtime.attach(queryClient);
  }, [queryClient]);

  useEffect(() => {
    const tables = AREA_TABLES[area];
    const unsubs = tables.map((t) => realtime.subscribe(t, filter));
    return () => unsubs.forEach((u) => u());
  }, [area, filter]);
}

/**
 * Subscribe to specific tables. Prefer `useRealtime(area)`; reach for this only
 * when a screen genuinely needs a table outside its area, or a row-scoped
 * filter such as `id=eq.<uuid>` on a detail view.
 */
export function useRealtimeTables(tables: readonly string[], filter?: string): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    realtime.attach(queryClient);
  }, [queryClient]);

  // Serialised so a fresh array literal on each render does not resubscribe.
  const key = tables.join(",");
  useEffect(() => {
    const unsubs = key.split(",").filter(Boolean).map((t) => realtime.subscribe(t, filter));
    return () => unsubs.forEach((u) => u());
  }, [key, filter]);
}

/**
 * Current connection state, for `<LiveDot>` and the offline banner.
 *
 * `useSyncExternalStore` rather than useState+useEffect so the value is correct
 * on the very first render and stays consistent under concurrent rendering.
 */
export function useRealtimeStatus(): {
  state: ConnectionState;
  connected: boolean;
} {
  const state = useSyncExternalStore(
    (cb) => realtime.subscribeToState(cb),
    () => realtime.getState(),
    () => "disabled" as ConnectionState,
  );

  return { state, connected: state === "connected" };
}
