/**
 * Binds the realtime manager to the query cache and the session.
 *
 * Two jobs, both of which are easy to forget and expensive to get wrong:
 *
 *  1. Hand the QueryClient to the manager so realtime events can invalidate.
 *  2. Tear every channel down on sign-out. Channels authenticate with the
 *     user's JWT at subscribe time; leaving them open across a user switch
 *     means the next user's tab holds subscriptions opened under the previous
 *     user's identity.
 *
 * Also mounts the always-on `global` subscriptions (notifications, tasks,
 * assignments) so the notification bell is live on every screen without each
 * page having to ask.
 */
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { realtime } from "@/realtime/manager.ts";
import { AREA_TABLES } from "@/realtime/registry.ts";
import { useSupabaseAuth } from "@/hooks/use-supabase-auth.ts";

export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const { status, user } = useSupabaseAuth();

  useEffect(() => {
    realtime.attach(queryClient);
  }, [queryClient]);

  useEffect(() => {
    if (status !== "authenticated") {
      // Covers sign-out and session expiry alike.
      realtime.reset();
      return;
    }

    const unsubs = AREA_TABLES.global.map((t) => realtime.subscribe(t));
    return () => unsubs.forEach((u) => u());
    // Keyed on user id, not just status: a user switch inside one tab must
    // rebuild the channels under the new JWT.
  }, [status, user?.id]);

  // Drop the previous user's server state so it cannot flash on the next
  // user's screens before their own queries resolve.
  useEffect(() => {
    if (status === "unauthenticated") {
      queryClient.clear();
    }
  }, [status, queryClient]);

  return <>{children}</>;
}
