/**
 * Authenticated application shell.
 *
 * Phase 09.5 changes:
 *   • Convex auth gates → Supabase (`@/providers/auth-gates.tsx`)
 *   • `useQuery(api.users.getCurrentUser)` → the IAM context, which already
 *     holds identity, roles and permissions from one `get_my_auth_context()`
 *     round trip
 *   • Landmark + `id="main-content"` so the skip link and the route-change
 *     focus reset have somewhere to land
 *   • Mobile bottom navigation below `lg`
 *   • Offline banner driven by real connection state
 */
import { useState, useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import Sidebar from "@/components/Sidebar.tsx";
import TopNav from "@/components/TopNav.tsx";
import { BottomNav } from "@/components/BottomNav.tsx";
import { ConnectionBanner } from "@/components/ConnectionBanner.tsx";
import {
  Authenticated,
  Unauthenticated,
  AuthLoading,
} from "@/providers/auth-gates.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { BorofirstLogo } from "@/components/BorofirstLogo.tsx";
import { useIam } from "@/hooks/use-iam.ts";
import { useExportGuard } from "@/permissions/exports.ts";
import { useRealtime } from "@/realtime/hooks.ts";
import CommandPalette from "@/components/CommandPalette.tsx";
import { LeafLoader, PageTransition } from "@/components/motion/primitives.tsx";

const COLLAPSED_KEY = "bf_sidebar_collapsed";

function AppShellInner() {
  useExportGuard();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COLLAPSED_KEY) === "true";
    } catch {
      return false;
    }
  });

  // One RPC already loaded identity, department, roles and permissions.
  const { context } = useIam();
  const location = useLocation();

  // `useRealtime("global")` (notifications/tasks/assignments) was defined
  // in the realtime registry but never actually mounted anywhere in the
  // app — the bell badge and task counts were never live despite the
  // infrastructure existing. This is the one place guaranteed to stay
  // mounted for the whole authenticated session, matching the registry's
  // own comment ("notifications is global because the bell is always
  // mounted").
  useRealtime("global");

  const handleToggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COLLAPSED_KEY, String(next));
      } catch {
        /* storage blocked — collapse state stays per-session */
      }
      return next;
    });
  };

  // Close the mobile drawer when the viewport reaches desktop, otherwise it
  // stays mounted off-canvas and keeps trapping focus.
  useEffect(() => {
    const handler = () => {
      if (window.innerWidth >= 1024) setSidebarOpen(false);
    };
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }, []);

  // Lock body scroll behind the mobile drawer.
  useEffect(() => {
    if (!sidebarOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [sidebarOpen]);

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-background">
      <Sidebar
        user={context}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        collapsed={collapsed}
        onToggleCollapse={handleToggleCollapse}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopNav user={context} onMenuToggle={() => setSidebarOpen((v) => !v)} />
        <ConnectionBanner />

        <main
          id="main-content"
          data-app-scroll
          tabIndex={-1}
          className={
            "flex-1 overflow-y-auto outline-none " +
            // Clears the fixed bottom nav on mobile, including the iOS home
            // indicator. Zero from `lg` up, where the bottom nav is hidden.
            "pb-[calc(var(--bottom-nav-height)+env(safe-area-inset-bottom))] lg:pb-0"
          }
        >
          <PageTransition routeKey={location.pathname}>
            <Outlet />
          </PageTransition>
        </main>

        <BottomNav />
      </div>
      <CommandPalette />
    </div>
  );
}

function LoadingShell() {
  return (
    <div className="paper-grain flex h-[100dvh] items-center justify-center bg-background" aria-busy="true">
      <LeafLoader size={72} label="Loading Borofirst…" />
    </div>
  );
}

function SignedOut() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background p-6">
      <div className="w-full max-w-sm space-y-5 text-center">
        <BorofirstLogo className="mx-auto h-9" />
        <div className="space-y-1.5">
          <h1 className="text-lg font-semibold">Sign in to continue</h1>
          <p className="text-sm text-muted-foreground">
            You need to be signed in to access this page.
          </p>
        </div>
        <SignInButton />
      </div>
    </div>
  );
}

export default function AppLayout() {
  return (
    <>
      <AuthLoading>
        <LoadingShell />
      </AuthLoading>
      <Unauthenticated>
        <SignedOut />
      </Unauthenticated>
      <Authenticated>
        <AppShellInner />
      </Authenticated>
    </>
  );
}
