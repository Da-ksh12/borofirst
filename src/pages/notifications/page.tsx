/**
 * Notifications.
 *
 * ── What this page used to be ───────────────────────────────────────────────
 * A hardcoded `<EmptyQueue>`. It never queried anything. However many
 * notifications the database held, the screen said "No notifications", and the
 * "Mark all read" button had no handler at all. The hooks it needed —
 * `useNotifications`, `useMarkNotificationRead`, `useMarkAllNotificationsRead`
 * — already existed and were already used by the bell in TopNav.
 *
 * It now reads the real list. Rows are scoped by RLS, so there is no user
 * filter here: adding one would be a second, weaker place to get it wrong.
 * Freshness comes from the global `notifications` realtime subscription, so
 * nothing polls.
 */
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import { Bell, CheckCheck, AlertTriangle, Info, CircleAlert, Send } from "lucide-react";
import { usePermissions } from "@/hooks/use-iam.ts";
import SendNotificationDialog from "./_components/SendNotificationDialog.tsx";
import { PageHeader, EmptyQueue } from "@/components/OperationalPage.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Button } from "@/components/ui/button.tsx";
import { cn } from "@/lib/utils.ts";
import { notify } from "@/lib/toast.ts";
import {
  useNotifications,
  useMarkNotificationRead,
  useMarkAllNotificationsRead,
  type Notification,
} from "@/data/notifications.ts";

/** Priority drives the accent only — never colour alone; each carries an icon. */
const PRIORITY = {
  urgent: { icon: CircleAlert, tone: "text-danger", bg: "bg-danger-bg", label: "Urgent" },
  high: { icon: AlertTriangle, tone: "text-warning", bg: "bg-warning-bg", label: "High" },
  normal: { icon: Info, tone: "text-info", bg: "bg-info-bg", label: "Normal" },
  low: { icon: Info, tone: "text-muted-foreground", bg: "bg-secondary", label: "Low" },
} as const;

type PriorityKey = keyof typeof PRIORITY;

function priorityOf(n: Notification) {
  const key = (n.priority ?? "normal").toLowerCase() as PriorityKey;
  return PRIORITY[key] ?? PRIORITY.normal;
}

/** Relative time without pulling in a formatting library for one string. */
function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const diff = Date.now() - then;
  const mins = Math.round(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/**
 * Where a notification points. Entity types map to the routes that already
 * exist — an unmapped type simply is not a link, rather than a dead one.
 */
const ENTITY_ROUTES: Record<string, string> = {
  lead: "/leads",
  application: "/leads",
  document: "/documents",
  payout: "/payouts",
  commission: "/commissions",
  user: "/users",
};

function NotificationRow({ item }: { item: Notification }) {
  const navigate = useNavigate();
  const markRead = useMarkNotificationRead();
  const meta = priorityOf(item);
  const Icon = meta.icon;
  const unread = item.read_at === null;

  const target = item.entity_type ? ENTITY_ROUTES[item.entity_type] : undefined;

  const open = () => {
    // Reading it is the side effect of opening it; failing to record that
    // should not block navigation, so the error is surfaced but not fatal.
    if (unread) {
      markRead.mutate(item.id, {
        onError: (e) => notify.error(e, "Could not mark as read"),
      });
    }
    if (target) navigate(target);
  };

  return (
    <div
      className={cn(
        "flex items-start gap-3 border-b px-5 py-4 last:border-b-0",
        "transition-colors duration-[--duration-fast]",
        target && "cursor-pointer hover:bg-secondary/60",
        unread && "bg-info-bg/30",
      )}
      onClick={target ? open : undefined}
      onKeyDown={
        target
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                open();
              }
            }
          : undefined
      }
      role={target ? "link" : undefined}
      tabIndex={target ? 0 : undefined}
    >
      <div
        className={cn(
          "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg",
          meta.bg,
        )}
      >
        <Icon className={cn("size-4", meta.tone)} aria-hidden="true" />
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <p
            className={cn(
              "text-sm leading-snug",
              unread ? "font-semibold text-foreground" : "text-foreground/80",
            )}
          >
            {item.title}
          </p>
          <time
            dateTime={item.created_at}
            className="shrink-0 text-[11px] text-muted-foreground"
          >
            {relativeTime(item.created_at)}
          </time>
        </div>

        {item.body && (
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {item.body}
          </p>
        )}
      </div>

      {unread && (
        <span
          className="mt-2 size-2 shrink-0 rounded-full bg-primary"
          aria-label="Unread"
        />
      )}
    </div>
  );
}

function ListSkeleton() {
  return (
    <div role="status" aria-busy="true" className="divide-y">
      <span className="sr-only">Loading notifications</span>
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="flex items-start gap-3 px-5 py-4">
          <Skeleton className="size-8 shrink-0 rounded-lg" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-2/3 rounded" />
            <Skeleton className="h-3 w-full rounded" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function NotificationsPage() {
  const [showUnreadOnly, setShowUnreadOnly] = useState(false);
  const [sending, setSending] = useState(false);
  const perms = usePermissions();
  const canSee = perms.allow("notifications.view", true);
  const canSend = perms.wired && perms.allow("notifications.create", false);
  const { data, isLoading, error, refetch } = useNotifications(50);
  const markAll = useMarkAllNotificationsRead();

  const items = useMemo(() => data ?? [], [data]);
  const unreadCount = useMemo(
    () => items.filter((n) => n.read_at === null).length,
    [items],
  );
  const visible = showUnreadOnly
    ? items.filter((n) => n.read_at === null)
    : items;

  const handleMarkAll = () => {
    markAll.mutate(undefined, {
      onSuccess: () => notify.success("All notifications marked as read"),
      onError: (e) => notify.error(e, "Could not mark notifications as read"),
    });
  };

  if (!canSee) {
    return (
      <div className="mx-auto max-w-[800px] space-y-6 p-4 sm:p-6 lg:p-8">
        <PageHeader title="Notifications" subtitle="All system notifications, alerts, and updates." icon={Bell} iconColor="oklch(0.38 0.12 245)" />
        <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">Your role does not include the “See own alerts” tick, so alerts are switched off for you. Ask your administrator if you need them.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[800px] space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Notifications"
        subtitle="All system notifications, alerts, and updates."
        icon={Bell}
        iconColor="oklch(0.38 0.12 245)"
        actions={canSend ? (
          <Button size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => setSending(true)}><Send className="size-3.5" aria-hidden="true" /> Send a message</Button>
        ) : undefined}
      />
      <SendNotificationDialog open={sending} onClose={() => setSending(false)} />

      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, delay: 0.1 }}
        className="overflow-hidden rounded-2xl border bg-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold text-foreground">
              {showUnreadOnly ? "Unread" : "All notifications"}
            </p>
            {unreadCount > 0 && (
              <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground">
                {unreadCount}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowUnreadOnly((v) => !v)}
              aria-pressed={showUnreadOnly}
            >
              {showUnreadOnly ? "Show all" : "Unread only"}
            </Button>

            {/* Disabled rather than hidden when there is nothing to mark: a
                control that vanishes is harder to understand than one that
                is visibly unavailable. */}
            <Button
              variant="ghost"
              size="sm"
              onClick={handleMarkAll}
              disabled={unreadCount === 0 || markAll.isPending}
            >
              <CheckCheck className="size-4" aria-hidden="true" />
              {markAll.isPending ? "Marking…" : "Mark all read"}
            </Button>
          </div>
        </div>

        {isLoading ? (
          <ListSkeleton />
        ) : error ? (
          <div role="alert" className="px-5 py-12 text-center">
            <p className="text-sm font-semibold text-danger">
              Could not load notifications
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {(error as Error).message}
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-4"
              onClick={() => void refetch()}
            >
              Try again
            </Button>
          </div>
        ) : visible.length === 0 ? (
          <EmptyQueue
            title={showUnreadOnly ? "Nothing unread" : "No notifications"}
            description={
              showUnreadOnly
                ? "You are all caught up."
                : "System alerts, status updates, and messages will appear here."
            }
            icon={Bell}
            delay={0.15}
          />
        ) : (
          <div>
            {visible.map((item) => (
              <NotificationRow key={item.id} item={item} />
            ))}
          </div>
        )}
      </motion.div>
    </div>
  );
}
