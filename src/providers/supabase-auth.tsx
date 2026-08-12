/**
 * Supabase authentication provider.
 *
 * STATUS: built but NOT wired into `DefaultProviders`. Hercules Auth remains
 * the live provider until the Phase 03b cutover, because swapping it now —
 * with no Supabase project and no credentials — would sign every user out and
 * leave the app unusable.
 *
 * Context and types live in `auth-context.ts`; hooks live in
 * `@/hooks/use-supabase-auth.ts`. This module exports only the component.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import {
  SupabaseAuthContext,
  type AuthStatus,
  type SupabaseAuthValue,
} from "./auth-context.ts";
import { getSupabase } from "@/supabase/client.ts";
import { removeAllChannels } from "@/supabase/realtime.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";
import { createLogger } from "@/lib/logger.ts";

const log = createLogger("auth");

export function SupabaseAuthProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [session, setSession] = useState<Session | null>(null);
  const [status, setStatus] = useState<AuthStatus>(
    isSupabaseConfigured ? "loading" : "unauthenticated",
  );

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) {
      setStatus("unauthenticated");
      return;
    }

    let active = true;

    // Restore any persisted session on mount.
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        setSession(data.session);
        setStatus(data.session ? "authenticated" : "unauthenticated");
      })
      .catch((e) => {
        if (!active) return;
        log.error("Failed to restore session", e);
        setStatus("unauthenticated");
      });

    // Token refresh, sign-in and sign-out all arrive here.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      log.debug(`auth event: ${event}`);
      setSession(nextSession);
      setStatus(nextSession ? "authenticated" : "unauthenticated");
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const signInWithPassword = useCallback(
    async (email: string, password: string) => {
      const supabase = getSupabase();
      if (!supabase) throw new Error("Supabase is not configured.");
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (error) throw error;
    },
    [],
  );

  const signInWithOtp = useCallback(async (email: string) => {
    const supabase = getSupabase();
    if (!supabase) throw new Error("Supabase is not configured.");
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) throw error;
  }, []);

  const signOut = useCallback(async () => {
    const supabase = getSupabase();
    if (!supabase) return;
    // Drop realtime channels first so they cannot resubscribe with a dead JWT.
    removeAllChannels();
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  }, []);

  const refresh = useCallback(async () => {
    const supabase = getSupabase();
    if (!supabase) return;
    const { error } = await supabase.auth.refreshSession();
    if (error) throw error;
  }, []);

  const value = useMemo<SupabaseAuthValue>(
    () => ({
      status,
      session,
      user: session?.user ?? null,
      isAuthenticated: status === "authenticated",
      isLoading: status === "loading",
      signInWithPassword,
      signInWithOtp,
      signOut,
      refresh,
    }),
    [status, session, signInWithPassword, signInWithOtp, signOut, refresh],
  );

  return (
    <SupabaseAuthContext.Provider value={value}>
      {children}
    </SupabaseAuthContext.Provider>
  );
}
