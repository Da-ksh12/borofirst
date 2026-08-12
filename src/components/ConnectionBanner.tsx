/**
 * Connection banner.
 *
 * The realtime layer means screens stop refetching on focus, so a dropped
 * socket is INVISIBLE: the page looks fine and quietly goes stale. In a loan
 * system that is genuinely dangerous — two officers could act on a file whose
 * status changed twenty minutes ago.
 *
 * So the failure is surfaced. Two distinct conditions, because the remedies
 * differ:
 *
 *   offline        the browser has no network at all
 *   disconnected   network is up, the realtime socket is not
 *
 * Neither is shown for the first few seconds of a drop — transient blips are
 * common on mobile and a banner that flickers trains people to ignore it.
 */
import { useEffect, useState } from "react";
import { WifiOff, RefreshCw, CloudOff } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useRealtimeStatus } from "@/realtime/hooks.ts";
import { cn } from "@/lib/utils.ts";

/** Ignore drops shorter than this. */
const GRACE_MS = 4000;

export function ConnectionBanner() {
  const { state } = useRealtimeStatus();
  const queryClient = useQueryClient();

  const [offline, setOffline] = useState(() => !navigator.onLine);
  const [showDropped, setShowDropped] = useState(false);

  // Browser-level connectivity.
  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  // Socket-level connectivity, debounced.
  useEffect(() => {
    if (state !== "disconnected") {
      setShowDropped(false);
      return;
    }
    const t = window.setTimeout(() => setShowDropped(true), GRACE_MS);
    return () => window.clearTimeout(t);
  }, [state]);

  const retry = () => {
    void queryClient.refetchQueries({ type: "active" });
  };

  if (offline) {
    return (
      <Banner
        tone="danger"
        icon={<WifiOff className="size-4 shrink-0" aria-hidden="true" />}
        message="You are offline. Changes made by others will not appear until the connection returns."
      />
    );
  }

  if (showDropped) {
    return (
      <Banner
        tone="warning"
        icon={<CloudOff className="size-4 shrink-0" aria-hidden="true" />}
        message="Live updates are disconnected. This page may be out of date."
        action={
          <button
            type="button"
            onClick={retry}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-medium underline underline-offset-2 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Refresh now
          </button>
        }
      />
    );
  }

  return null;
}

function Banner({
  tone,
  icon,
  message,
  action,
}: {
  tone: "danger" | "warning";
  icon: React.ReactNode;
  message: string;
  action?: React.ReactNode;
}) {
  return (
    <div
      // `status` not `alert`: important, but it must not interrupt whatever
      // the user is dictating or reading mid-form.
      role="status"
      aria-live="polite"
      className={cn(
        "flex items-center gap-2 border-b px-4 py-2 text-xs sm:text-sm",
        tone === "danger"
          ? "border-danger-border bg-danger-bg text-danger-fg"
          : "border-warning-border bg-warning-bg text-warning-fg",
      )}
    >
      {icon}
      <span className="min-w-0 flex-1">{message}</span>
      {action}
    </div>
  );
}
