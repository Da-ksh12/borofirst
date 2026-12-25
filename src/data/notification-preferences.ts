/**
 * Per-user notification channel preferences (`notification_preferences`,
 * 0016_notifications_support.sql).
 *
 * Only three real toggles are exposed — Email, SMS, WhatsApp — because those
 * are the only channels `dispatch_notification()` (0030) actually consults
 * this table for. `in_app` is delivered unconditionally regardless of any row
 * here, so a toggle for it would be inert; offering one would just be a
 * differently-shaped version of the fake toggle this replaces. No row for a
 * channel means "enabled" (the table is opt-out, not opt-in) — see the
 * `not np.is_enabled` check in dispatch_notification().
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";

export const NOTIFICATION_CHANNELS = ["email", "sms", "whatsapp"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

const QUERY_KEY = ["notification-preferences"] as const;

export function useNotificationPreferences() {
  return useQuery({
    queryKey: QUERY_KEY,
    queryFn: async (): Promise<Record<NotificationChannel, boolean>> => {
      const supabase = requireSupabase();
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw toAppError(new Error("Not signed in"));

      const { data, error } = await supabase
        .from("users")
        .select("id")
        .eq("auth_user_id", auth.user.id)
        .single();
      if (error) throw toAppError(error);
      const userId = (data as { id: string }).id;

      const { data: rows, error: prefError } = await supabase
        .from("notification_preferences")
        .select("channel, is_enabled")
        .eq("user_id", userId)
        .is("event_key", null);
      if (prefError) throw toAppError(prefError);

      // No row for a channel = enabled (opt-out default).
      const result = { email: true, sms: true, whatsapp: true } as Record<NotificationChannel, boolean>;
      for (const row of (rows ?? []) as { channel: NotificationChannel; is_enabled: boolean }[]) {
        result[row.channel] = row.is_enabled;
      }
      return result;
    },
  });
}

export function useSetNotificationPreference() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ channel, enabled }: { channel: NotificationChannel; enabled: boolean }) => {
      const supabase = requireSupabase();
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw toAppError(new Error("Not signed in"));

      const { data, error } = await supabase
        .from("users")
        .select("id")
        .eq("auth_user_id", auth.user.id)
        .single();
      if (error) throw toAppError(error);
      const userId = (data as { id: string }).id;

      // The table's uniqueness is an expression index — coalesce(event_key,'*')
      // — which PostgREST's upsert on_conflict can't target (it only accepts a
      // plain column list). Select-then-write instead; a settings toggle from
      // one client is not contended enough to need a single atomic statement.
      const { data: existing, error: selectError } = await supabase
        .from("notification_preferences")
        .select("id")
        .eq("user_id", userId)
        .eq("channel", channel)
        .is("event_key", null)
        .maybeSingle();
      if (selectError) throw toAppError(selectError);

      if (existing) {
        const { error: updateError } = await supabase
          .from("notification_preferences")
          .update({ is_enabled: enabled })
          .eq("id", (existing as { id: string }).id);
        if (updateError) throw toAppError(updateError);
      } else {
        const { error: insertError } = await supabase
          .from("notification_preferences")
          .insert({ user_id: userId, event_key: null, channel, is_enabled: enabled });
        if (insertError) throw toAppError(insertError);
      }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEY });
    },
  });
}
