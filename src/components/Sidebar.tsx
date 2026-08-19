import { useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { motion, AnimatePresence } from "motion/react";
import { cn } from "@/lib/utils.ts";
import { ROLE_LABELS, ROLE_COLORS, type Role } from "@/lib/nav.ts";
import { buildNavigation } from "@/permissions/navigation.ts";
import { navIcon } from "@/lib/nav-icons.ts";
import { BorofirstLogo } from "@/components/BorofirstLogo.tsx";
import { X, ChevronLeft, ChevronRight, ChevronDown, type LucideIcon } from "lucide-react";
import { toChromeUser } from "@/lib/current-user.ts";
import type { ResolvedAuthContext } from "@/permissions/types.ts";

const OPEN_SECTIONS_KEY = "borofirst.sidebar.openSections";

/** Every section starts expanded until the user collapses one — nothing is
 * hidden by default; the dropdown is purely an opt-in decluttering tool. */
function loadOpenSections(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(OPEN_SECTIONS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

type AnyNavItem = { label: string; href: string; icon: LucideIcon; badge?: string; resource?: string };

type Props = {
  /** IAM context; adapted to the chrome shape below. */
  user: ResolvedAuthContext | null;
  isOpen: boolean;
  onClose: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
};

export default function Sidebar({ user: context, isOpen, onClose, collapsed, onToggleCollapse }: Props) {
  const user = toChromeUser(context);
  const role = (user?.role ?? "customer") as Role;

  // BUG-05: the menu is built from the PERMISSION registry, not from a
  // hardcoded Record<Role, …> map. `role` survives only for the label and
  // colour chip below — it no longer decides what the user can see.
  //
  // This is what makes "no hidden-but-accessible routes" true by
  // construction: `buildNavigation()` and `requirementForPath()` read the same
  // NAV_REGISTRY, so the menu and the route guard cannot disagree.
  const groups = buildNavigation(context).map((section) => ({
    title: section.title,
    items: section.items.map((e) => ({
      label: e.label,
      href: e.path,
      icon: navIcon(e.icon),
    })),
  }));
  const location = useLocation();
  const roleStyle = ROLE_COLORS[role];
  const [hoveredItem, setHoveredItem] = useState<string | null>(null);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(loadOpenSections);

  // Whichever section holds the current route is always forced open, so a
  // direct link or a page refresh never strands the active item behind a
  // collapsed dropdown.
  const activeSectionTitle = groups.find((g) =>
    g.items.some((item) => (item as AnyNavItem).href === location.pathname),
  )?.title;

  const isSectionOpen = (title: string) =>
    title === activeSectionTitle || openSections[title] !== false;

  const toggleSection = (title: string) => {
    setOpenSections((prev) => {
      const next = { ...prev, [title]: !isSectionOpen(title) };
      try {
        localStorage.setItem(OPEN_SECTIONS_KEY, JSON.stringify(next));
      } catch {
        /* localStorage unavailable (private mode, quota) — state still works in-memory */
      }
      return next;
    });
  };

  const sidebarContent = (isMobile: boolean) => (
    <div className="flex flex-col h-full select-none">
      {/* ── Logo + collapse toggle ────────────────────────────────────── */}
      <div className="flex items-center justify-between px-4 h-16 border-b border-sidebar-border flex-shrink-0">
        <AnimatePresence mode="wait">
          {(!collapsed || isMobile) ? (
            <motion.div
              key="full"
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -8 }}
              transition={{ duration: 0.18 }}
            >
              <BorofirstLogo inverted />
            </motion.div>
          ) : (
            <motion.div
              key="icon"
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              transition={{ duration: 0.15 }}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-xs font-black text-white"
              style={{ background: "linear-gradient(135deg, var(--sidebar-primary), oklch(0.40 0.14 175))" }}
            >
              B
            </motion.div>
          )}
        </AnimatePresence>

        <div className="flex items-center gap-1.5">
          {!isMobile && (
            <button
              onClick={onToggleCollapse}
              className="w-6 h-6 flex items-center justify-center rounded-md transition-colors hover:bg-sidebar-foreground/10 cursor-pointer"
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {collapsed
                ? <ChevronRight className="w-3.5 h-3.5 text-sidebar-foreground/50" />
                : <ChevronLeft className="w-3.5 h-3.5 text-sidebar-foreground/50" />}
            </button>
          )}
          {isMobile && (
            <button onClick={onClose} className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-sidebar-foreground/10 cursor-pointer">
              <X className="w-4 h-4 text-sidebar-foreground/70" />
            </button>
          )}
        </div>
      </div>

      {/* ── User badge ────────────────────────────────────────────────── */}
      <div className={cn("px-3 py-3 flex-shrink-0", collapsed && !isMobile ? "px-2" : "")}>
        <div
          className={cn(
            "flex items-center gap-2.5 rounded-xl transition-all bg-sidebar-foreground/[0.07]",
            collapsed && !isMobile ? "justify-center p-2" : "px-3 py-2.5",
          )}
        >
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold text-white flex-shrink-0"
            style={{ background: "linear-gradient(135deg, var(--sidebar-primary), oklch(0.45 0.14 175))" }}
          >
            {(user?.name ?? "U").charAt(0).toUpperCase()}
          </div>
          {(!collapsed || isMobile) && (
            <motion.div
              initial={{ opacity: 0, width: 0 }}
              animate={{ opacity: 1, width: "auto" }}
              className="min-w-0 overflow-hidden"
            >
              <p className="text-white text-xs font-semibold truncate">{user?.name ?? "User"}</p>
              <span className={cn("text-[10px] font-medium px-1.5 py-0.5 rounded-full", roleStyle.bg, roleStyle.text)}>
                {ROLE_LABELS[role]}
              </span>
            </motion.div>
          )}
        </div>
      </div>

      {/* ── Nav ───────────────────────────────────────────────────────── */}
      <nav className={cn("flex-1 overflow-y-auto pb-4 space-y-1", collapsed && !isMobile ? "px-2" : "px-3")}>
        {groups.map((group) => {
          const sectionOpen = !group.title || isSectionOpen(group.title);
          return (
          <div key={group.title ?? "main"} className="pt-3 first:pt-0">
            {group.title && (!collapsed || isMobile) && (
              <button
                type="button"
                onClick={() => toggleSection(group.title!)}
                aria-expanded={sectionOpen}
                className="w-full flex items-center justify-between gap-1 px-3 mb-1 py-0.5 rounded-md cursor-pointer group/section hover:bg-sidebar-foreground/[0.06]"
              >
                <span className="text-[9px] font-bold uppercase tracking-widest text-sidebar-foreground/30 group-hover/section:text-sidebar-foreground/50">
                  {group.title}
                </span>
                <ChevronDown
                  className={cn(
                    "w-3 h-3 text-sidebar-foreground/25 transition-transform duration-150 group-hover/section:text-sidebar-foreground/50",
                    sectionOpen ? "" : "-rotate-90",
                  )}
                />
              </button>
            )}
            {group.title && collapsed && !isMobile && (
              <div className="w-full h-px my-2 bg-sidebar-foreground/10" />
            )}
            <AnimatePresence initial={false}>
              {(sectionOpen || collapsed) && (
                <motion.div
                  key="content"
                  initial={(!collapsed || isMobile) ? { height: 0, opacity: 0 } : false}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] as const }}
                  className="overflow-hidden"
                >
            <div className="space-y-0.5">
              {group.items.map((rawItem) => {
                const item = rawItem as AnyNavItem;
                const isActive = location.pathname === item.href;
                return (
                  <div key={item.href} className="relative">
                    <NavLink
                      to={item.href}
                      onClick={onClose}
                      onMouseEnter={() => setHoveredItem(item.href)}
                      onMouseLeave={() => setHoveredItem(null)}
                      title={collapsed && !isMobile ? item.label : undefined}
                      className={cn(
                        "flex items-center gap-3 rounded-xl text-sm font-medium transition-all duration-150 group cursor-pointer relative overflow-hidden",
                        collapsed && !isMobile ? "justify-center p-2.5" : "px-3 py-2.5",
                        isActive ? "text-white" : "text-white/55 hover:text-white/90",
                      )}
                      style={
                        isActive
                          ? {
                              background:
                                "linear-gradient(90deg, color-mix(in oklch, var(--sidebar-primary) 28%, transparent), color-mix(in oklch, var(--sidebar-primary) 10%, transparent))",
                              borderLeft: collapsed && !isMobile ? "none" : "2px solid var(--sidebar-primary)",
                            }
                          : {}
                      }
                    >
                      {/* Active left glow */}
                      {isActive && (
                        <div className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-5 rounded-r-full bg-sidebar-primary" />
                      )}
                      <item.icon
                        className={cn(
                          "flex-shrink-0 transition-colors",
                          collapsed && !isMobile ? "w-5 h-5" : "w-4 h-4",
                          isActive ? "text-sidebar-primary" : "text-white/45 group-hover:text-white/75",
                        )}
                      />
                      {(!collapsed || isMobile) && (
                        <span className="flex-1 truncate">{item.label}</span>
                      )}
                      {item.badge && (!collapsed || isMobile) && (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full text-white flex-shrink-0 bg-sidebar-primary">
                          {item.badge}
                        </span>
                      )}
                    </NavLink>

                    {/* Tooltip for collapsed mode */}
                    {collapsed && !isMobile && hoveredItem === item.href && (
                      <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2 z-50 pointer-events-none">
                        <div className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-white whitespace-nowrap shadow-xl bg-sidebar-accent border border-sidebar-foreground/10">
                          {item.label}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          );
        })}
      </nav>

      {/* ── Footer ────────────────────────────────────────────────────── */}
      {(!collapsed || isMobile) && (
        <div className="px-5 py-4 flex-shrink-0 border-t border-sidebar-border">
          <p className="text-[10px] text-sidebar-foreground/20">
            © {new Date().getFullYear()} Borofirst
          </p>
          <p className="text-[9px] mt-0.5 text-sidebar-foreground/15">
            Financial Freedom Starts Here
          </p>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* ── Desktop sidebar ────────────────────────────────────────────── */}
      <motion.aside
        animate={{ width: collapsed ? 68 : 256 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] as const }}
        className="hidden lg:flex flex-col flex-shrink-0 h-screen sticky top-0 overflow-hidden sidebar-gradient"
      >
        {sidebarContent(false)}
      </motion.aside>

      {/* ── Mobile overlay ─────────────────────────────────────────────── */}
      <AnimatePresence>
        {isOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm lg:hidden"
              onClick={onClose}
            />
            <motion.aside
              initial={{ x: -288 }}
              animate={{ x: 0 }}
              exit={{ x: -288 }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] as const }}
              className="fixed left-0 top-0 bottom-0 z-50 w-72 lg:hidden flex flex-col sidebar-gradient"
            >
              {sidebarContent(true)}
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
