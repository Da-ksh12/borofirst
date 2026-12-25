/**
 * Auth callback.
 *
 * Landing point for Supabase's magic-link, OAuth and recovery redirects.
 * Replaces the Hercules OIDC callback, which also had to sync the identity into
 * Convex via `updateCurrentUser`. That sync is gone: Supabase Auth and the
 * `users` table live in the same database, so `get_my_auth_context()` resolves
 * the application user directly from `auth.uid()`.
 *
 * The client is created with `detectSessionInUrl: true`, so the SDK consumes
 * the token fragment itself. This page's only job is to wait for the resulting
 * auth state change and then get out of the way.
 */
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useSupabaseAuth } from "@/hooks/use-supabase-auth.ts";

/** Supabase reports failures as query params or hash params, never as a body. */
function readAuthError(): string | null {
  const fromQuery = new URLSearchParams(window.location.search);
  const fromHash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const description =
    fromQuery.get("error_description") ?? fromHash.get("error_description");
  const code = fromQuery.get("error") ?? fromHash.get("error");
  if (!description && !code) return null;
  return description ?? code;
}

/**
 * `type=recovery` marks a password-reset link. Landing a recovered session on
 * the dashboard would let the flow quietly finish without the one thing it
 * exists for — the user setting a new password — so this sends it to Settings
 * instead, where "Change Password" is real (src/pages/settings/page.tsx).
 */
function isRecoveryLink(): boolean {
  const fromQuery = new URLSearchParams(window.location.search);
  const fromHash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  return (fromQuery.get("type") ?? fromHash.get("type")) === "recovery";
}

export default function AuthCallback() {
  const navigate = useNavigate();
  const { status } = useSupabaseAuth();
  const [error] = useState<string | null>(() => readAuthError());
  const [recovery] = useState<boolean>(() => isRecoveryLink());
  const [timedOut, setTimedOut] = useState(false);

  const goHome = useCallback(() => navigate("/", { replace: true }), [navigate]);

  useEffect(() => {
    if (error) return;
    if (status === "authenticated") {
      if (recovery) {
        toast.info("Set a new password to finish resetting your account.");
        navigate("/settings", { replace: true });
      } else {
        navigate("/dashboard", { replace: true });
      }
    }
  }, [status, error, recovery, navigate]);

  // A callback that never resolves would otherwise spin forever. Most often
  // this means the link was already used, or has expired.
  useEffect(() => {
    if (error || status === "authenticated") return;
    const t = window.setTimeout(() => setTimedOut(true), 12_000);
    return () => window.clearTimeout(t);
  }, [error, status]);

  if (error || timedOut) {
    return (
      <div
        role="alert"
        className="flex h-[100dvh] flex-col items-center justify-center gap-6 px-4"
      >
        <div className="flex flex-col items-center gap-2 text-center">
          <p className="font-medium text-destructive">
            Sign-in could not be completed
          </p>
          <p className="max-w-md text-sm text-muted-foreground">
            {error ??
              "This sign-in link may have expired or already been used. Request a new one to continue."}
          </p>
        </div>
        <div className="flex gap-3">
          <Button variant="secondary" onClick={goHome}>
            Return home
          </Button>
          <Button onClick={() => window.location.reload()}>Try again</Button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="flex h-[100dvh] flex-col items-center justify-center gap-4"
      role="status"
      aria-live="polite"
    >
      <Spinner className="size-8" />
      <p className="text-sm text-muted-foreground">Completing sign-in…</p>
    </div>
  );
}
