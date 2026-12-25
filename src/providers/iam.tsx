/**
 * IAM provider — loads identity, department, roles and permissions once per
 * session via the `get_my_auth_context()` RPC.
 *
 * Phase 05 Step 11 (login flow):
 *   Login → Session validation → Load user → Load role → Load department
 *         → Load permissions → Generate navigation → Redirect
 *
 * Steps 3–6 are ONE round trip here rather than five queries; the RPC returns
 * the whole context as a single JSON document.
 *
 * STATUS: built, not yet mounted in DefaultProviders — see
 * PHASE_05_COMPLETION_REPORT.md §Cutover.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { IamContext, type IamState } from "./iam-context.ts";
import { useSupabaseAuth } from "@/hooks/use-supabase-auth.ts";
import { getSupabase } from "@/supabase/client.ts";
import { resolveAuthContext } from "@/permissions/engine.ts";
import type { AuthContext, ResolvedAuthContext } from "@/permissions/types.ts";
import { createLogger } from "@/lib/logger.ts";

const log = createLogger("iam");

export function IamProvider({ children }: { children: React.ReactNode }) {
  const { status, session } = useSupabaseAuth();
  const [context, setContext] = useState<ResolvedAuthContext | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Whose permissions have been read. Until it is the signed-in person, they are still loading. */
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const userId = session?.user?.id ?? null;

  const load = useCallback(async () => {
    const supabase = getSupabase();

    // Signed out, or Supabase not configured: no context, and that is not an error.
    if (!supabase || status !== "authenticated") {
      setContext(null);
      setLoadedFor(null);
      setIsLoading(false);
      setError(null);
      return;
    }

    setIsLoading(true);
    try {
      const { data, error: rpcError } = await supabase.rpc("get_my_auth_context");
      if (rpcError) throw rpcError;

      const resolved = resolveAuthContext(data as unknown as AuthContext);
      setContext(resolved);
      setError(null);

      if (!resolved) {
        // Authenticated with Supabase but no active `users` row. Happens when
        // an account is created in Auth without being provisioned, or when it
        // has been deactivated mid-session.
        log.warn("Authenticated session has no active application user record.");
      } else {
        log.info(
          `Context loaded: ${resolved.roles.length} role(s), ` +
            `${resolved.permissions.size} permission(s), scope=${resolved.scopeLevel}`,
        );
      }
    } catch (e) {
      log.error("Failed to load auth context", e);
      setError(e instanceof Error ? e.message : "Failed to load permissions");
      // Fail CLOSED: an unreadable context grants nothing.
      setContext(null);
    } finally {
      setLoadedFor(userId);
      setIsLoading(false);
    }
  }, [status, userId]);

  useEffect(() => {
    void load();
  }, [load, session?.user?.id]);

  const value = useMemo<IamState>(
    () => ({
      context,
      // Signed in but not yet read for this person: still loading. Without this there is one moment with no
      // permissions and "not loading", and a page opened by its address was judged (and refused) in that moment.
      isLoading: isLoading || status === "loading" || (status === "authenticated" && loadedFor !== userId),
      error,
      refresh: load,
    }),
    [context, isLoading, status, error, load, loadedFor, userId],
  );

  return <IamContext.Provider value={value}>{children}</IamContext.Provider>;
}
