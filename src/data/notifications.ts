/**
 * Notifications.
 *
 * Replaces `api.notifications.*` from Convex. The unread count is deliberately
 * a `head: true, count: "exact"` request rather than fetching rows and taking
 * `.length` — the bell needs a number, not a payload, and the badge is mounted
 * on every screen.
 *
 * Freshness comes from the `notifications` realtime subscription mounted
 * globally in `RealtimeProvider`, so nothing here polls.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";
import { QK } from "@/realtime/registry.ts";

export type Notification = {
  id: string;
  title: string;
  body: string | null;
  event_key: string | null;
  entity_type: string | null;
  entity_id: string | null;
  priority: string | null;
  read_at: string | null;
  created_at: string;
};

// ── Queries ──────────────────────────────────────────────────────────────────

export function useUnreadCount() {
  return useQuery({
    queryKey: [...QK.notifications, "unread-count"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<number> => {
      const supabase = requireSupabase();
      const { count, error } = await supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .is("read_at", null);
      if (error) throw toAppError(error);
      return count ?? 0;
    },
  });
}

export function useNotifications(limit = 20) {
  return useQuery({
    queryKey: [...QK.notifications, "list", limit],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<Notification[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("notifications")
        .select("id,title,body,event_key,entity_type,entity_id,priority,read_at,created_at")
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) throw toAppError(error);
      return (data ?? []) as unknown as Notification[];
    },
  });
}

// ── Mutations ────────────────────────────────────────────────────────────────

export function useMarkNotificationRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const supabase = requireSupabase();
      const { error } = await supabase
        .from("notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw toAppError(error);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QK.notifications });
    },
  });
}

export function useMarkAllNotificationsRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const supabase = requireSupabase();
      // RLS scopes this to the caller's own rows, so no user filter is needed
      // here — and adding one would be a second, weaker place to get it wrong.
      const { error } = await supabase
        .from("notifications")
        .update({ read_at: new Date().toISOString() })
        .is("read_at", null);
      if (error) throw toAppError(error);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QK.notifications });
    },
  });
}
