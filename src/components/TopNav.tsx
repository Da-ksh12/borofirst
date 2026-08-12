import { useState, useRef, useEffect } from "react";
import { useLocation, Link } from "react-router-dom";
import { motion, AnimatePresence } from "motion/react";
import { Bell, Search, ChevronDown, LogOut, Settings, User, HelpCircle, Menu, X, CheckCheck, ChevronRight } from "lucide-react";
import { useSupabaseAuth } from "@/hooks/use-supabase-auth.ts";
import { useUnreadCount, useMarkAllNotificationsRead } from "@/data/notifications.ts";
import { ROLE_LABELS, ROLE_COLORS, PAGE_TITLES, type Role } from "@/lib/nav.ts";
import { titleForPath } from "@/permissions/navigation.ts";
import { cn } from "@/lib/utils.ts";
import { toChromeUser } from "@/lib/current-user.ts";
import { LiveDot } from "@/components/ui/status-chip.tsx";
import { useRealtimeStatus } from "@/realtime/hooks.ts";
import type { ResolvedAuthContext } from "@/permissions/types.ts";

type Props = {
  /** IAM context; adapted to the chrome shape below. */
  user: ResolvedAuthContext | null;
  onMenuToggle: () => void;
};

function useBreadcrumbs(pathname: string) {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length === 0) return [];
  return segments.map((seg, i) => {
    const href = "/" + segments.slice(0, i + 1).join("/");
    // BUG-05: the registry names a route as well as guarding it, so renaming a
    // label there renames the heading and the breadcrumb with it. PAGE_TITLES
    // remains only for the routes not yet in the registry.
    const label =
      titleForPath(href) ??
      PAGE_TITLES[href] ??
      seg.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    return { label, href, isLast: i === segments.length - 1 };
  });
}

function useOnClickOutside(ref: React.RefObject<HTMLElement | null>, handler: () => void) {
  useEffect(() => {
    const listener = (e: MouseEvent) => {
      if (!ref.current || ref.current.contains(e.target as Node)) return;
      handler();
    };
    document.addEventListener("mousedown", listener);
    return () => document.removeEventListener("mousedown", listener);
  }, [ref, handler]);
}

export default function TopNav({ user: context, onMenuToggle }: Props) {
  const location = useLocation();
  const { signOut } = useSupabaseAuth();
  const [profileOpen, setProfileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  const user = toChromeUser(context);
  const { data: unreadCount } = useUnreadCount();
  const markAllRead = useMarkAllNotificationsRead();
  const { connected } = useRealtimeStatus();

  const profileRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  useOnClickOutside(profileRef, () => setProfileOpen(false));
  useOnClickOutside(notifRef, () => setNotifOpen(false));

  const role = (user?.role ?? "customer") as Role;
  const roleStyle = ROLE_COLORS[role];
  const breadcrumbs = useBreadcrumbs(location.pathname);
  const pageTitle =
    titleForPath(location.pathname) ?? PAGE_TITLES[location.pathname] ?? "Dashboard";

  return (
    <header
      className="sticky top-0 z-30 border-b"
      style={{
        background: "color-mix(in oklch, var(--card) 92%, transparent)",
        backdropFilter: "blur(20px)",
        borderColor: "var(--border)",
        boxShadow: "0 1px 0 color-mix(in oklch, var(--primary) 4%, transparent)",
      }}
    >
      {/* ── Main row ───────────────────────────────────────────────────── */}
      <div className="flex items-center gap-3 px-4 sm:px-5 h-14">
        {/* Hamburger */}
        <button
          onClick={onMenuToggle}
          className="lg:hidden w-8 h-8 flex items-center justify-center rounded-lg hover:bg-secondary transition-colors cursor-pointer flex-shrink-0"
        >
          <Menu className="w-4.5 h-4.5 text-foreground" />
        </button>

        {/* Page title (mobile) */}
        <div className="flex-1 min-w-0 lg:hidden">
          <h1 className="text-sm font-semibold text-foreground truncate">{pageTitle}</h1>
        </div>

        {/* Breadcrumbs (desktop) */}
        <nav className="hidden lg:flex items-center gap-1 text-sm flex-1 min-w-0">
          <Link
            to="/dashboard"
            className="text-muted-foreground hover:text-foreground transition-colors text-xs font-medium"
          >
            Home
          </Link>
          {breadcrumbs.map((crumb) => (
            <span key={crumb.href} className="flex items-center gap-1">
              <ChevronRight className="w-3 h-3 text-muted-foreground/50 flex-shrink-0" />
              {crumb.isLast ? (
                <span className="text-foreground font-semibold text-xs truncate">{crumb.label}</span>
              ) : (
                <Link
                  to={crumb.href}
                  className="text-muted-foreground hover:text-foreground transition-colors text-xs"
                >
                  {crumb.label}
                </Link>
              )}
            </span>
          ))}
        </nav>

        {/* Right controls */}
        <div className="flex items-center gap-1 flex-shrink-0">
          {/* Search */}
          <div className="relative">
            <button
              onClick={() => setSearchOpen((v) => !v)}
              className="hidden md:flex items-center gap-2 px-3 h-8 rounded-lg bg-secondary text-muted-foreground text-xs w-44 hover:bg-secondary/80 transition-colors cursor-pointer"
            >
              <Search className="w-3 h-3 flex-shrink-0" />
              <span className="flex-1 text-left">Search…</span>
              <kbd className="text-[10px] bg-border px-1 rounded hidden sm:block">⌘K</kbd>
            </button>
            <button
              onClick={() => setSearchOpen((v) => !v)}
              className="md:hidden w-8 h-8 flex items-center justify-center rounded-lg hover:bg-secondary transition-colors cursor-pointer"
            >
              <Search className="w-4 h-4 text-muted-foreground" />
            </button>
          </div>

          {/* Notifications */}
          <div ref={notifRef} className="relative">
            <button
              onClick={() => { setNotifOpen((v) => !v); setProfileOpen(false); }}
              className="relative w-8 h-8 flex items-center justify-center rounded-lg hover:bg-secondary transition-colors cursor-pointer"
            >
              <Bell className="w-4 h-4 text-muted-foreground" />
              {(unreadCount ?? 0) > 0 && (
                <motion.span
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 flex items-center justify-center rounded-full text-[9px] font-bold text-white px-1"
                  style={{ background: "var(--accent)" }}
                >
                  {(unreadCount ?? 0) > 99 ? "99+" : unreadCount}
                </motion.span>
              )}
            </button>

            <AnimatePresence>
              {notifOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.96 }}
                  transition={{ duration: 0.14 }}
                  className="absolute right-0 top-11 w-80 rounded-2xl shadow-2xl border overflow-hidden z-50"
                  style={{
                    background: "color-mix(in oklch, var(--card) 96%, transparent)",
                    backdropFilter: "blur(20px)",
                    borderColor: "var(--border)",
                  }}
                >
                  <div className="flex items-center justify-between px-4 py-3 border-b border-border">
                    <div>
                      <p className="text-sm font-semibold text-foreground">Notifications</p>
                      {(unreadCount ?? 0) > 0 && (
                        <p className="text-xs text-muted-foreground">{unreadCount} unread</p>
                      )}
                    </div>
                    {(unreadCount ?? 0) > 0 && (
                      <button
                        onClick={() => markAllRead.mutate()}
                        className="flex items-center gap-1 text-xs font-medium cursor-pointer hover:opacity-80 transition-opacity"
                        style={{ color: "var(--accent)" }}
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="p-4 text-center py-8">
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center mx-auto mb-2"
                      style={{ background: "color-mix(in oklch, var(--primary) 8%, transparent)" }}
                    >
                      <Bell className="w-5 h-5" style={{ color: "color-mix(in oklch, var(--primary) 50%, transparent)" }} />
                    </div>
                    <p className="text-sm font-medium text-foreground">All caught up!</p>
                    <p className="text-xs text-muted-foreground mt-0.5">No new notifications</p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Profile */}
          <div ref={profileRef} className="relative">
            <button
              onClick={() => { setProfileOpen((v) => !v); setNotifOpen(false); }}
              className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-xl hover:bg-secondary transition-colors cursor-pointer ml-1"
            >
              <div
                className="w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-bold text-white flex-shrink-0"
                style={{ background: "linear-gradient(135deg, var(--primary), oklch(0.30 0.12 255))" }}
              >
                {(user?.name ?? "U").charAt(0).toUpperCase()}
              </div>
              <div className="hidden sm:block text-left">
                <p className="text-xs font-semibold text-foreground leading-tight truncate max-w-[90px]">
                  {user?.name ?? "User"}
                </p>
                <span className={cn("text-[9px] font-semibold px-1.5 py-0.5 rounded-full", roleStyle.bg, roleStyle.text)}>
                  {ROLE_LABELS[role]}
                </span>
              </div>
              <ChevronDown className="w-3 h-3 text-muted-foreground hidden sm:block" />
            </button>

            <AnimatePresence>
              {profileOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.96 }}
                  transition={{ duration: 0.14 }}
                  className="absolute right-0 top-11 w-60 rounded-2xl shadow-2xl border overflow-hidden z-50"
                  style={{
                    background: "color-mix(in oklch, var(--card) 96%, transparent)",
                    backdropFilter: "blur(20px)",
                    borderColor: "var(--border)",
                  }}
                >
                  {/* User hero */}
                  <div
                    className="px-4 py-3 border-b border-border"
                    style={{ background: "var(--background)" }}
                  >
                    <div className="flex items-center gap-2.5">
                      <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center text-sm font-bold text-white flex-shrink-0"
                        style={{ background: "linear-gradient(135deg, var(--primary), oklch(0.30 0.12 255))" }}
                      >
                        {(user?.name ?? "U").charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate">{user?.name ?? "User"}</p>
                        <p className="text-xs text-muted-foreground truncate">{user?.email ?? ""}</p>
                      </div>
                    </div>
                    <span className={cn("inline-flex mt-2 text-[10px] font-semibold px-2 py-0.5 rounded-full", roleStyle.bg, roleStyle.text)}>
                      {ROLE_LABELS[role]}
                    </span>
                  </div>

                  <div className="p-1.5">
                    {[
                      { icon: User, label: "My Profile", href: "/profile" },
                      { icon: Settings, label: "Settings", href: "/settings" },
                      { icon: HelpCircle, label: "Help & Support", href: "/help" },
                    ].map(({ icon: Icon, label, href }) => (
                      <Link
                        key={label}
                        to={href}
                        onClick={() => setProfileOpen(false)}
                        className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm text-foreground hover:bg-secondary transition-colors cursor-pointer"
                      >
                        <Icon className="w-3.5 h-3.5 text-muted-foreground" />
                        {label}
                      </Link>
                    ))}
                    <div className="border-t border-border mt-1 pt-1">
                      <button
                        onClick={() => void signOut()}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm text-destructive hover:bg-destructive/8 transition-colors cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        Sign Out
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* ── Search overlay ─────────────────────────────────────────────── */}
      <AnimatePresence>
        {searchOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4"
            style={{ background: "color-mix(in oklch, var(--sidebar) 60%, transparent)", backdropFilter: "blur(6px)" }}
            onClick={() => setSearchOpen(false)}
          >
            <motion.div
              initial={{ y: -20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -20, opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="w-full max-w-xl rounded-2xl shadow-2xl overflow-hidden"
              style={{ background: "var(--card)", border: "1px solid var(--border)" }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3 px-4 py-3.5 border-b border-border">
                <Search className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                <input
                  autoFocus
                  placeholder="Search pages, features, users…"
                  className="flex-1 text-sm bg-transparent outline-none text-foreground placeholder:text-muted-foreground"
                />
                <button
                  onClick={() => setSearchOpen(false)}
                  className="w-6 h-6 flex items-center justify-center rounded-md hover:bg-secondary cursor-pointer"
                >
                  <X className="w-3.5 h-3.5 text-muted-foreground" />
                </button>
              </div>
              <div className="p-4 text-center py-8">
                <p className="text-sm text-muted-foreground">Start typing to search…</p>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
