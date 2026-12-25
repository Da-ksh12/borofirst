/**
 * Provider composition — the Phase 03b cutover.
 *
 * Convex and Hercules OIDC are gone. What replaced them, and why in this order:
 *
 *   ErrorBoundary          catches anything a provider throws on mount
 *   SupabaseAuthProvider   owns the session; everything below needs it
 *   IamProvider            loads roles/permissions via get_my_auth_context()
 *   QueryClientProvider    server-state cache; realtime invalidates into it
 *   RealtimeProvider       binds the socket to the cache, needs both above
 *   TooltipProvider        Radix singleton
 *   ThemeProvider          light/dark
 *
 * Auth sits OUTSIDE the query client deliberately: signing out has to be able
 * to clear the cache, and a cache that outlived a session would leak the
 * previous user's rows onto the next user's screens.
 */
import { SupabaseAuthProvider } from "@/providers/supabase-auth.tsx";
import { IamProvider } from "@/providers/iam.tsx";
import { QueryClientProvider } from "./query-client.tsx";
import { RealtimeProvider } from "./realtime.tsx";
import { ThemeProvider } from "./theme.tsx";
import { Toaster } from "../ui/sonner.tsx";
import { TooltipProvider } from "../ui/tooltip.tsx";
import { ErrorBoundary } from "../ErrorBoundary.tsx";
import { MotionConfig } from "motion/react";
import { useMotion } from "@/lib/motion.ts";

/** One switch for every animation: the user's "Off" level reaches components that
 *  predate the motion system too (motion skips transform/layout animation). */
function MotionProvider({ children }: { children: React.ReactNode }) {
  const { off } = useMotion();
  return <MotionConfig reducedMotion={off ? "always" : "user"}>{children}</MotionConfig>;
}

export function DefaultProviders({ children }: { children: React.ReactNode }) {
  return (
    <ErrorBoundary>
      <SupabaseAuthProvider>
        <IamProvider>
          <QueryClientProvider>
            <RealtimeProvider>
              <TooltipProvider delayDuration={300}>
                <ThemeProvider>
                  <MotionProvider>
                    <Toaster />
                    {children}
                  </MotionProvider>
                </ThemeProvider>
              </TooltipProvider>
            </RealtimeProvider>
          </QueryClientProvider>
        </IamProvider>
      </SupabaseAuthProvider>
    </ErrorBoundary>
  );
}
