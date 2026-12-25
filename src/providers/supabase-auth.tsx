/**
 * Supabase authentication provider — the live provider (Hercules/Convex are
 * fully gone as of Phase 03b; nothing in this codebase still depends on
 * them).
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
import { authCallbackUrl } from "@/lib/platform.ts";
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
      const normalised = email.trim().toLowerCase();

      // Rate limit BEFORE touching credentials — checking the password first
      // and rate-limiting after still lets an attacker test passwords at full
      // speed, since the limiter would never gate the expensive call.
      // check_rate_limit/log_login_attempt (0023_auth_security_and_audit.sql)
      // are real, callable by anon, and were sitting unused — this is the
      // only caller of either, previously exercised by nothing.
      const { data: limitRows, error: limitError } = await supabase.rpc(
        "check_rate_limit",
        { p_bucket: "login_email", p_subject: normalised, p_max_attempts: 5, p_window_minutes: 15, p_block_minutes: 30 },
      );
      // Fail OPEN on a limiter outage — refusing every login because the
      // limiter itself is unavailable would be a self-inflicted outage.
      const limit = limitError ? { allowed: true } : (Array.isArray(limitRows) ? limitRows[0] : limitRows);
      if (limit && limit.allowed === false) {
        // Supabase's query builder is a lazy thenable — a bare `void call(...)`
        // never actually issues the request. Must be awaited (or `.then()`ed)
        // to fire at all.
        await supabase.rpc("log_login_attempt", {
          p_user_id: null, p_email: normalised, p_succeeded: false, p_auth_method: "password", p_failure_reason: "rate_limited",
        });
        throw new Error("Too many attempts. Please try again later.");
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email: normalised,
        password,
      });

      // log_login_attempt's p_user_id is public.users.id, not the auth uid
      // signInWithPassword returns — they are different UUIDs (users.id is
      // the app's own key; auth_user_id is the column that maps to auth.uid()).
      let appUserId: string | null = null;
      if (data.user) {
        const { data: row } = await supabase
          .from("users")
          .select("id")
          .eq("auth_user_id", data.user.id)
          .maybeSingle();
        appUserId = (row as { id: string } | null)?.id ?? null;
      }

      // Same lazy-thenable caveat as above — this must be awaited to fire.
      await supabase.rpc("log_login_attempt", {
        p_user_id: appUserId,
        p_email: normalised,
        p_succeeded: !error,
        p_auth_method: "password",
        p_failure_reason: error?.message ?? null,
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
      options: { emailRedirectTo: authCallbackUrl() },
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
