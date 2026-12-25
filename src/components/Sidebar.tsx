/**
 * Sidebar — light surface, dark hover.
 *
 * One dark "pill" glides between rows: it rests on the current page and
 * follows the pointer (or keyboard focus) while you move through the menu, then
 * glides back. The current page keeps a green marker and a green icon even
 * while the pill is elsewhere, so you never lose where you are.
 *
 * The menu itself still comes from the permission registry
 * (permissions/navigation.ts) — this file decides how it looks, not what
 * anyone may see.
 */
import { useMemo, useState } from "react";
import { useWiringReady } from "@/permissions/wiring.ts";
import { NavLink, useLocation } from "react-router-dom";
import { motion, AnimatePresence, LayoutGroup } from "motion/react";
import { cn } from "@/lib/utils.ts";
import { ROLE_LABELS, type Role } from "@/lib/nav.ts";
import { buildNavigation } from "@/permissions/navigation.ts";
import { navIcon } from "@/lib/nav-icons.ts";
import { BorofirstLogo, BorofirstMark } from "@/components/BorofirstLogo.tsx";
import { X, ChevronLeft, ChevronRight, ChevronDown, type LucideIcon } from "lucide-react";
import { toChromeUser } from "@/lib/current-user.ts";
import type { ResolvedAuthContext } from "@/permissions/types.ts";
import { useAvatarUrl } from "@/data/users.ts";
import { useNavBadges } from "@/data/nav-badges.ts";
import { useMotion } from "@/lib/motion.ts";

const OPEN_SECTIONS_KEY = "borofirst.sidebar.openSections";

function loadOpenSections(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(OPEN_SECTIONS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

type Item = { label: string; href: string; icon: LucideIcon };

type Props = {
  user: ResolvedAuthContext | null;
  isOpen: boolean;
  onClose: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
};

export default function Sidebar({ user: context, isOpen, onClose, collapsed, onToggleCollapse }: Props) {
  const user = toChromeUser(context);
  const wired = useWiringReady(!!context);
  const role = (user?.role ?? "customer") as Role;
  const { data: avatarUrl } = useAvatarUrl(user?.avatarPath);
  const location = useLocation();
  const m = useMotion();

  const groups = useMemo(
    () =>
      buildNavigation(context, wired).map((section) => ({
        title: section.title,
        items: section.items.map((e): Item => ({ label: e.label, href: e.path, icon: navIcon(e.icon) })),
      })),
    [context, wired],
  );

  const allHrefs = useMemo(() => new Set(groups.flatMap((g) => g.items.map((i) => i.href))), [groups]);
  const badges = useNavBadges(allHrefs);

  // The longest matching prefix wins, so /manager/team/123 lights /manager/team.
  const activeHref = useMemo(() => {
    let best = "";
    for (const h of allHrefs) {
      if ((location.pathname === h || location.pathname.startsWith(h + "/")) && h.length > best.length) best = h;
    }
    return best || null;
  }, [allHrefs, location.pathname]);

  const [hoverHref, setHoverHref] = useState<string | null>(null);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(loadOpenSections);

  const activeSection = groups.find((g) => g.items.some((i) => i.href === activeHref))?.title;
  const isSectionOpen = (title: string) => title === activeSection || openSections[title] !== false;
  const toggleSection = (title: string) =>
    setOpenSections((prev) => {
      const next = { ...prev, [title]: !isSectionOpen(title) };
      try {
        localStorage.setItem(OPEN_SECTIONS_KEY, JSON.stringify(next));
      } catch {
        /* storage blocked — still works in memory */
      }
      return next;
    });

  const pillTarget = hoverHref ?? activeHref;
  const spring = m.off
    ? { duration: 0 }
    : { type: "spring" as const, stiffness: 520 / m.scale, damping: 38, mass: 0.7 };

  const sidebarContent = (isMobile: boolean) => {
    const compact = collapsed && !isMobile;
    return (
      <div className="flex h-full select-none flex-col">
        {/* Brand */}
        <div className="relative flex h-16 flex-shrink-0 items-center justify-between border-b border-sidebar-border px-4">
          <AnimatePresence mode="wait" initial={false}>
            {compact ? (
              <motion.div key="mark" initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.85 }} transition={{ duration: 0.16 }} className="mx-auto">
                <BorofirstMark />
              </motion.div>
            ) : (
              <motion.div key="logo" initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }} transition={{ duration: 0.18 }}>
                <BorofirstLogo showTagline />
              </motion.div>
            )}
          </AnimatePresence>

          {!isMobile && !compact && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="flex size-7 items-center justify-center rounded-lg text-sidebar-foreground/60 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            >
              <ChevronLeft className="size-4" />
            </button>
          )}
          {isMobile && (
            <button type="button" onClick={onClose} aria-label="Close menu" className="flex size-8 items-center justify-center rounded-lg text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
              <X className="size-4" />
            </button>
          )}
        </div>

        {compact && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="mx-auto mt-2 flex size-8 items-center justify-center rounded-lg text-sidebar-foreground/60 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          >
            <ChevronRight className="size-4" />
          </button>
        )}

        {/* Who is signed in */}
        <div className={cn("flex-shrink-0", compact ? "px-2 py-2" : "px-3 py-3")}>
          <div className={cn("flex items-center gap-2.5 rounded-leaf-sm border border-sidebar-border bg-card/70", compact ? "justify-center p-2" : "px-3 py-2.5")}>
            {avatarUrl ? (
              <img src={avatarUrl} alt="" className="size-9 flex-shrink-0 rounded-leaf-sm object-cover" />
            ) : (
              <div
                aria-hidden="true"
                className="flex size-9 flex-shrink-0 items-center justify-center rounded-leaf-sm text-sm font-bold text-white"
                style={{ background: "linear-gradient(135deg, var(--brand-green), var(--brand-blue))" }}
              >
                {(user?.name ?? "U").charAt(0).toUpperCase()}
              </div>
            )}
            {!compact && (
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">{user?.name ?? "User"}</p>
                <p className="truncate text-[11px] font-medium text-muted-foreground" title={user?.roleName || ROLE_LABELS[role]}>{user?.roleName || ROLE_LABELS[role]}</p>
              </div>
            )}
          </div>
        </div>

        {/* Menu */}
        <nav
          aria-label="Main"
          className={cn("flex-1 overflow-y-auto pb-4", compact ? "px-2" : "px-3")}
          onMouseLeave={() => setHoverHref(null)}
        >
          <LayoutGroup id={isMobile ? "nav-mobile" : "nav-desktop"}>
            {groups.map((group) => {
              const open = isSectionOpen(group.title);
              return (
                <div key={group.title} className="pt-3 first:pt-1">
                  {!compact ? (
                    <button
                      type="button"
                      onClick={() => toggleSection(group.title)}
                      aria-expanded={open}
                      className="group/section mb-1 flex w-full items-center justify-between rounded-md px-3 py-1"
                    >
                      <span className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-sidebar-foreground/55 transition-colors group-hover/section:text-sidebar-foreground">
                        {group.title}
                      </span>
                      <ChevronDown
                        className={cn("size-3 text-sidebar-foreground/40 transition-transform duration-200", open ? "" : "-rotate-90")}
                        aria-hidden="true"
                      />
                    </button>
                  ) : (
                    <div className="my-2 h-px bg-sidebar-border" />
                  )}

                  <AnimatePresence initial={false}>
                    {(open || compact) && (
                      <motion.ul
                        key="items"
                        initial={compact ? false : { height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 * m.scale, ease: [0.16, 1, 0.3, 1] as const }}
                        className="space-y-0.5 overflow-hidden"
                      >
                        {group.items.map((item) => {
                          const isActive = item.href === activeHref;
                          const dark = pillTarget === item.href;
                          const badge = badges[item.href];
                          return (
                            <li key={item.href} className="relative" onMouseEnter={() => setHoverHref(item.href)}>
                              <NavLink
                                to={item.href}
                                onClick={onClose}
                                onFocus={() => setHoverHref(item.href)}
                                onBlur={() => setHoverHref(null)}
                                title={compact ? item.label : undefined}
                                aria-current={isActive ? "page" : undefined}
                                className={cn(
                                  "group relative flex items-center gap-3 rounded-xl text-[14px] font-medium outline-none transition-colors duration-200",
                                  compact ? "justify-center p-2.5" : "px-3 py-2.5",
                                  dark ? "text-sidebar-accent-foreground" : "text-sidebar-foreground",
                                  "focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                                )}
                              >
                                {dark && (
                                  <motion.span
                                    layoutId="nav-pill"
                                    transition={spring}
                                    aria-hidden="true"
                                    className="absolute inset-0 rounded-xl bg-sidebar-accent shadow-[0_6px_16px_-8px_var(--sidebar-accent)]"
                                  />
                                )}
                                {isActive && (
                                  <span
                                    aria-hidden="true"
                                    className="absolute left-0 top-1/2 z-10 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-sidebar-primary shadow-[0_0_10px_var(--sidebar-primary)]"
                                  />
                                )}
                                <item.icon
                                  className={cn(
                                    "relative z-10 flex-shrink-0 transition-[color,transform] duration-200 group-hover:scale-110",
                                    compact ? "size-5" : "size-[18px]",
                                    isActive ? "text-sidebar-primary" : dark ? "text-sidebar-accent-foreground" : "text-sidebar-foreground/65",
                                  )}
                                />
                                {!compact && <span className="relative z-10 flex-1 truncate">{item.label}</span>}
                                {!compact && badge > 0 && (
                                  <span className="num relative z-10 flex-shrink-0 rounded-full bg-sidebar-primary px-1.5 py-px text-[10.5px] font-bold text-sidebar-primary-foreground">
                                    {badge > 99 ? "99+" : badge}
                                  </span>
                                )}
                                {compact && badge > 0 && (
                                  <span aria-hidden="true" className="absolute right-1.5 top-1.5 z-10 size-2 rounded-full bg-sidebar-primary ring-2 ring-sidebar" />
                                )}
                              </NavLink>

                              {compact && hoverHref === item.href && (
                                <div className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 -translate-y-1/2">
                                  <div className="whitespace-nowrap rounded-lg bg-sidebar-accent px-2.5 py-1.5 text-xs font-medium text-sidebar-accent-foreground shadow-xl">
                                    {item.label}
                                    {badge > 0 ? ` · ${badge}` : ""}
                                  </div>
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </motion.ul>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </LayoutGroup>
        </nav>

        {!compact && (
          <div className="flex-shrink-0 border-t border-sidebar-border px-5 py-3">
            <p className="text-[10.5px] text-sidebar-foreground/50">© {new Date().getFullYear()} Borofirst Services Pvt. Ltd.</p>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <motion.aside
        initial={false}
        animate={{ width: collapsed ? 72 : 264 }}
        transition={{ duration: 0.28 * m.scale, ease: [0.16, 1, 0.3, 1] as const }}
        className="sidebar-gradient sticky top-0 hidden h-screen flex-shrink-0 flex-col overflow-hidden border-r border-sidebar-border lg:flex"
      >
        {sidebarContent(false)}
      </motion.aside>

      <AnimatePresence>
        {isOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 z-40 bg-black/45 backdrop-blur-sm lg:hidden"
              onClick={onClose}
            />
            <motion.aside
              initial={{ x: -300 }}
              animate={{ x: 0 }}
              exit={{ x: -300 }}
              transition={{ duration: 0.3 * m.scale, ease: [0.16, 1, 0.3, 1] as const }}
              className="sidebar-gradient safe-top safe-bottom fixed bottom-0 left-0 top-0 z-50 flex w-72 flex-col border-r border-sidebar-border lg:hidden"
            >
              {sidebarContent(true)}
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
