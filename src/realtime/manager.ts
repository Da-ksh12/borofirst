/**
 * Realtime subscription manager.
 *
 * Three problems this exists to solve, none of which a bare
 * `supabase.channel()` call per component handles:
 *
 *  1. CHANNEL EXPLOSION. A dashboard with eight widgets that each subscribe to
 *     `applications` opens eight WebSocket channels for identical data.
 *     Supabase caps concurrent channels per client, and every channel costs a
 *     server-side subscription. Here, subscriptions are REFERENCE-COUNTED: the
 *     first subscriber to a table opens the channel, the last one to leave
 *     closes it.
 *
 *  2. INVALIDATION STORMS. Approving 50 documents in bulk fires 50 UPDATE
 *     events. Invalidating per event would trigger 50 refetches of the same
 *     queue. Invalidations are COALESCED into a single flush per animation
 *     frame, so a bulk operation costs one refetch.
 *
 *  3. LYING ABOUT CONNECTEDNESS. A "Live" badge that stays green after the
 *     socket drops is worse than no badge. Connection state is tracked and
 *     published so the UI can tell the truth, and refetches on reconnect to
 *     close the gap of events missed while offline.
 */
import type { RealtimeChannel } from "@supabase/supabase-js";
import type { QueryClient } from "@tanstack/react-query";
import { getSupabase } from "@/supabase/client.ts";
import { createLogger } from "@/lib/logger.ts";
import { queryKeysForTable } from "./registry.ts";

const log = createLogger("realtime");

// ── Connection state ─────────────────────────────────────────────────────────

export type ConnectionState = "connecting" | "connected" | "disconnected" | "disabled";

type StateListener = (state: ConnectionState) => void;

// ── Manager ──────────────────────────────────────────────────────────────────

type Entry = {
  channel: RealtimeChannel;
  refCount: number;
  /** What this channel last reported: true = receiving, false = failed, undefined = not heard from yet. */
  ok?: boolean;
  /** Tells a late message from a channel that was already closed apart from the current one. */
  token: symbol;
};

class RealtimeManager {
  private entries = new Map<string, Entry>();
  private queryClient: QueryClient | null = null;
  private state: ConnectionState = "disabled";
  private listeners = new Set<StateListener>();

  /** Query keys awaiting the next coalesced flush. */
  private pending = new Set<string>();
  private flushHandle: number | null = null;

  /** Tables that saw a change while disconnected, refetched on reconnect. */
  private missedWhileOffline = new Set<string>();

  // ── Wiring ─────────────────────────────────────────────────────────────────

  attach(client: QueryClient): void {
    this.queryClient = client;
  }

  // ── State ──────────────────────────────────────────────────────────────────

  getState(): ConnectionState {
    return this.state;
  }

  subscribeToState(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  private setState(next: ConnectionState): void {
    if (this.state === next) return;
    const previous = this.state;
    this.state = next;
    this.listeners.forEach((l) => l(next));

    // Coming back from a drop, anything could have changed while we were
    // deaf. Invalidate every table we hold a subscription for rather than
    // trusting the cache.
    if (next === "connected" && previous === "disconnected") {
      log.info("Reconnected — refetching all subscribed tables.");
      this.entries.forEach((_, key) => {
        const table = key.split("::")[0];
        this.enqueue(table);
      });
      this.missedWhileOffline.clear();
    }
  }

  // ── Subscriptions ──────────────────────────────────────────────────────────

  /**
   * Subscribe to a table. Returns an unsubscribe function.
   *
   * Repeated calls for the same table+filter share one channel; the channel is
   * torn down when the final subscriber releases it.
   */
  subscribe(table: string, filter?: string): () => void {
    const supabase = getSupabase();
    if (!supabase) {
      this.setState("disabled");
      return () => {};
    }

    const key = `${table}::${filter ?? "all"}`;
    const existing = this.entries.get(key);

    if (existing) {
      existing.refCount += 1;
      return () => this.release(key);
    }

    if (this.entries.size === 0) this.setState("connecting");

    const token = Symbol(key);
    const channel = supabase
      .channel(`bf:${key}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table,
          ...(filter ? { filter } : {}),
        },
        () => {
          // The payload is deliberately ignored — see registry.ts on why we
          // invalidate rather than patch.
          if (this.state !== "connected") this.missedWhileOffline.add(table);
          this.enqueue(table);
        },
      )
      .subscribe((status, err) => {
        // Leaving a page closes its channel, and that "CLOSED" is not a lost connection: ignore anything from a
        // channel that is no longer in use (it used to switch the "disconnected" banner on for every page after).
        const entry = this.entries.get(key);
        if (!entry || entry.token !== token) return;
        if (status === "CHANNEL_ERROR") log.warn(`Channel error on "${key}"`, err);
        if (status === "TIMED_OUT") log.warn(`Channel timed out on "${key}"`);
        entry.ok = status === "SUBSCRIBED";
        this.recompute();
      });

    this.entries.set(key, { channel, refCount: 1, token });
    log.debug(`Subscribed to "${key}" (${this.entries.size} channel(s) open)`);

    return () => this.release(key);
  }

  private release(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;

    entry.refCount -= 1;
    if (entry.refCount > 0) return;

    const supabase = getSupabase();
    this.entries.delete(key); // first, so the channel's own "closed" message is ignored
    void supabase?.removeChannel(entry.channel);
    log.debug(`Released "${key}" (${this.entries.size} channel(s) open)`);

    this.recompute();
  }

  /**
   * The connection is shared: if any channel is receiving, we are live, even when one table's channel failed.
   * "Disconnected" only when channels have answered and none of them is receiving.
   */
  private recompute(): void {
    const all = [...this.entries.values()];
    if (all.length === 0) this.setState("disabled");
    else if (all.some((e) => e.ok === true)) this.setState("connected");
    else if (all.some((e) => e.ok === false)) this.setState("disconnected");
  }

  // ── Coalesced invalidation ─────────────────────────────────────────────────

  private enqueue(table: string): void {
    const keys = queryKeysForTable(table);
    if (keys.length === 0) return;

    keys.forEach((k) => this.pending.add(JSON.stringify(k)));

    if (this.flushHandle !== null) return;

    // rAF rather than a timer: it batches to a paint boundary and is
    // automatically throttled in background tabs, so a burst of events on a
    // hidden tab does not spin the CPU. Falls back to a macrotask where rAF
    // is unavailable (jsdom, SSR).
    const schedule =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame
        : (cb: FrameRequestCallback) => window.setTimeout(() => cb(0), 16);

    this.flushHandle = schedule(() => {
      this.flushHandle = null;
      this.flush();
    }) as unknown as number;
  }

  private flush(): void {
    const client = this.queryClient;
    if (!client || this.pending.size === 0) {
      this.pending.clear();
      return;
    }

    const keys = Array.from(this.pending).map((s) => JSON.parse(s) as unknown[]);
    this.pending.clear();

    keys.forEach((queryKey) => {
      void client.invalidateQueries({ queryKey, refetchType: "active" });
    });

    log.debug(`Invalidated ${keys.length} query key(s)`);
  }

  // ── Teardown ───────────────────────────────────────────────────────────────

  /** Drop every channel. Call on sign-out — channels carry the user's JWT. */
  reset(): void {
    const supabase = getSupabase();
    this.entries.forEach((entry) => void supabase?.removeChannel(entry.channel));
    this.entries.clear();
    this.pending.clear();
    if (this.flushHandle !== null) {
      cancelAnimationFrame(this.flushHandle);
      this.flushHandle = null;
    }
    this.setState("disabled");
    log.info("Realtime reset.");
  }

  /** Open channel count. Exposed for diagnostics. */
  get channelCount(): number {
    return this.entries.size;
  }
}

export const realtime = new RealtimeManager();
