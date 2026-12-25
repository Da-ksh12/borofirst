/**
 * Mobile bottom navigation.
 *
 * Below `lg`, the sidebar is an off-canvas drawer — every navigation needs two
 * taps and a full-screen overlay. On a phone that is the wrong pattern for the
 * handful of destinations a user actually visits all day, so those get a
 * persistent bar within thumb reach.
 *
 * The entries are DERIVED from the same `NAV_REGISTRY` the sidebar uses, and
 * filtered by the same `checkAccess()`. A hardcoded list here would be exactly
 * the "hidden-but-accessible route" drift the Phase 05 registry exists to
 * prevent — a link could survive here after being revoked in the registry.
 */
import { NavLink } from "react-router-dom";
import { MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils.ts";
import { useIam } from "@/hooks/use-iam.ts";
import { NAV_REGISTRY, isOutsider, outsiderMayOpen } from "@/permissions/navigation.ts";
import { checkAccess } from "@/permissions/engine.ts";
import { navIcon } from "@/lib/nav-icons.ts";

/**
 * Preferred order for the bar. Only the first four the user can actually reach
 * are shown; "More" always occupies the fifth slot.
 */
const PRIORITY = [
  "dashboard",
  "leads",
  "documents",
  "tasks",
  "my-applications",
  "notifications",
  "analytics",
];

// Every id above must exist in NAV_REGISTRY. `.find()` returns undefined for a
// name that does not, and the entry is then silently dropped from the bar —
// which is how "tasks" and "applications" went missing until the Stabilization
// Sprint. This assertion turns that silence into a dev-time error.
if (import.meta.env.DEV) {
  const unknown = PRIORITY.filter((id) => !NAV_REGISTRY.some((e) => e.id === id));
  if (unknown.length > 0) {
    throw new Error(
      `BottomNav PRIORITY names ids absent from NAV_REGISTRY: ${unknown.join(", ")}`,
    );
  }
}

// Icon resolution is shared with the Sidebar — one explicit map, one place to
// add a new icon. See lib/nav-icons.ts on why this is not a namespace import.

export function BottomNav() {
  const { context } = useIam();

  const entries = PRIORITY.map((id) => NAV_REGISTRY.find((e) => e.id === id))
    .filter((e): e is NonNullable<typeof e> => Boolean(e))
    .filter((e) => checkAccess(context, e.requirement).allowed)
    .filter((e) => !(context && isOutsider(context) && !outsiderMayOpen(e.path)))
    .slice(0, 4);

  // A single-item bar is chrome without benefit; the drawer covers it.
  if (entries.length < 2) return null;

  return (
    <nav
      data-bottom-nav
      aria-label="Primary"
      className={
        "safe-bottom glass fixed inset-x-0 bottom-0 z-40 border-t lg:hidden " +
        "flex items-stretch justify-around"
      }
      style={{ height: "calc(var(--bottom-nav-height) + env(safe-area-inset-bottom))" }}
    >
      {entries.map((entry) => {
        const Icon = navIcon(entry.icon);
        return (
          <NavLink
            key={entry.id}
            to={entry.path}
            className={({ isActive }) =>
              cn(
                "relative flex flex-1 flex-col items-center justify-center gap-1 px-1",
                "text-[11px] font-medium transition-colors duration-[--duration-fast]",
                // The whole cell is the target, comfortably past the 44px
                // minimum, so no thin icon-sized hit areas.
                "touch-target",
                isActive
                  ? "text-primary"
                  : "text-muted-foreground active:text-foreground",
              )
            }
          >
            {({ isActive }) => (
              <>
                {/* Active state carries a bar as well as colour, so it does
                    not depend on hue alone. */}
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute inset-x-4 top-0 h-0.5 rounded-full transition-opacity",
                    isActive ? "bg-primary opacity-100" : "opacity-0",
                  )}
                />
                <Icon className="size-5" aria-hidden="true" />
                <span className="max-w-full truncate">{entry.label}</span>
              </>
            )}
          </NavLink>
        );
      })}

      <button
        type="button"
        aria-label="Open navigation menu"
        onClick={() =>
          document
            .querySelector<HTMLButtonElement>("[data-menu-toggle]")
            ?.click()
        }
        className={
          "touch-target flex flex-1 flex-col items-center justify-center gap-1 px-1 " +
          "text-[11px] font-medium text-muted-foreground active:text-foreground"
        }
      >
        <MoreHorizontal className="size-5" aria-hidden="true" />
        <span>More</span>
      </button>
    </nav>
  );
}
