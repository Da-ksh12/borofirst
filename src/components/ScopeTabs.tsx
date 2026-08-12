/**
 * Queue scope selector.
 *
 * Each option maps to the `p_scope` argument of a queue RPC, not to a
 * client-side filter. The server decides what "mine", "overdue" or "returned"
 * mean for the calling user — re-deriving that here would be a second, weaker
 * copy of a rule the database already owns, and it would silently disagree the
 * first time either side changed.
 *
 * Implemented as a real tablist so arrow keys move between options, which is
 * what a keyboard user expects from something that looks like tabs.
 */
import { useRef } from "react";
import { cn } from "@/lib/utils.ts";

export type Scope = { id: string; label: string; count?: number };

export function ScopeTabs({
  scopes,
  value,
  onChange,
  className,
}: {
  scopes: Scope[];
  value: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (e: React.KeyboardEvent, index: number) => {
    const last = scopes.length - 1;
    let next: number | null = null;

    if (e.key === "ArrowRight") next = index === last ? 0 : index + 1;
    else if (e.key === "ArrowLeft") next = index === 0 ? last : index - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = last;
    if (next === null) return;

    e.preventDefault();
    onChange(scopes[next].id);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label="Filter queue"
      className={cn("scroll-x flex gap-1 border-b pb-px", className)}
    >
      {scopes.map((scope, i) => {
        const active = scope.id === value;
        return (
          <button
            key={scope.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            role="tab"
            aria-selected={active}
            // Roving tabindex: one Tab stop for the whole group, then arrows.
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(scope.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              "relative whitespace-nowrap rounded-t-lg px-3 py-2 text-sm font-medium",
              "transition-colors duration-[--duration-fast]",
              active
                ? "text-primary"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {scope.label}
            {scope.count !== undefined && (
              <span
                className={cn(
                  "ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] tabular",
                  active ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
                )}
              >
                {scope.count}
              </span>
            )}
            {/* Underline, so the selected tab is not signalled by colour alone. */}
            <span
              aria-hidden="true"
              className={cn(
                "absolute inset-x-0 -bottom-px h-0.5 rounded-full transition-opacity",
                active ? "bg-primary opacity-100" : "opacity-0",
              )}
            />
          </button>
        );
      })}
    </div>
  );
}
