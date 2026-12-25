/**
 * Smooth filter tabs — used by the department tabs on Designations.
 *
 * A segmented strip with a thumb that glides to the chosen tab. When there are
 * more tabs than fit, the strip scrolls sideways: the edge that still hides
 * tabs fades out, small arrow buttons appear, and choosing a tab slides it to
 * the middle. Keyboard use is the same as any tab list (arrows, Home, End).
 *
 * It takes the same `{ id, label, count }` list as ScopeTabs, which stays
 * untouched for the screens that already use it.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils.ts";

export type SmoothTab = { id: string; label: string; count?: number };

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export function SmoothTabs({
  scopes, value, onChange, label = "Filter", className,
}: {
  scopes: SmoothTab[];
  value: string;
  onChange: (id: string) => void;
  /** Spoken name of the tab list. */
  label?: string;
  className?: string;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null);
  const [edge, setEdge] = useState({ left: false, right: false });
  const [animate, setAnimate] = useState(false);

  const activeIndex = scopes.findIndex((s) => s.id === value);
  // Re-measure when a tab's text or count changes (its width changes), not on every render.
  const signature = scopes.map((s) => `${s.id}:${s.label}:${s.count ?? ""}`).join("|");

  const measure = useCallback(() => {
    const el = buttons.current[activeIndex];
    setThumb((prev) => {
      if (!el) return prev === null ? prev : null;
      const next = { x: el.offsetLeft, w: el.offsetWidth };
      return prev && prev.x === next.x && prev.w === next.w ? prev : next;
    });
    const sc = scroller.current;
    if (sc) {
      const left = sc.scrollLeft > 2;
      const right = sc.scrollLeft + sc.clientWidth < sc.scrollWidth - 2;
      setEdge((p) => (p.left === left && p.right === right ? p : { left, right }));
    }
  }, [activeIndex]);

  useLayoutEffect(() => { measure(); }, [measure, signature]);

  // The thumb must not slide in from nowhere on first paint: switch transitions on one frame later.
  useEffect(() => {
    const id = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    const sc = scroller.current;
    if (!sc || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(sc);
    return () => ro.disconnect();
  }, [measure]);

  // Slide the chosen tab to the middle of the strip (scrolling the strip only — never the page).
  useEffect(() => {
    const sc = scroller.current;
    const el = buttons.current[activeIndex];
    if (!sc || !el) return;
    const target = el.offsetLeft - (sc.clientWidth - el.offsetWidth) / 2;
    sc.scrollTo({ left: Math.max(0, target), behavior: animate && !reducedMotion() ? "smooth" : "auto" });
  }, [activeIndex]); // eslint-disable-line react-hooks/exhaustive-deps

  const nudge = (dir: 1 | -1) => {
    const sc = scroller.current;
    if (sc) sc.scrollBy({ left: dir * sc.clientWidth * 0.6, behavior: reducedMotion() ? "auto" : "smooth" });
  };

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
    buttons.current[next]?.focus();
  };

  // Fade only the side that still hides tabs.
  const fade = 28;
  const mask = `linear-gradient(to right, transparent 0, #000 ${edge.left ? fade : 0}px, #000 calc(100% - ${edge.right ? fade : 0}px), transparent 100%)`;

  const arrow = (dir: 1 | -1, shown: boolean) => (
    <button
      type="button" tabIndex={-1} aria-hidden="true" onClick={() => nudge(dir)}
      className={cn(
        "absolute top-1/2 z-20 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-card text-muted-foreground shadow-sm ring-1 ring-border/70",
        "transition-[opacity,transform,color] duration-200 hover:text-foreground active:scale-90 motion-reduce:transition-none",
        dir === -1 ? "left-1" : "right-1",
        shown ? "opacity-100" : "pointer-events-none opacity-0",
      )}
    >
      {dir === -1 ? <ChevronLeft className="size-3.5" /> : <ChevronRight className="size-3.5" />}
    </button>
  );

  return (
    <div className={cn("relative min-w-0 max-w-full", className)}>
      <div
        ref={scroller} role="tablist" aria-label={label} onScroll={measure}
        className="no-scrollbar relative flex gap-1 overflow-x-auto overscroll-x-contain rounded-xl bg-muted/60 p-1"
        style={{ maskImage: mask, WebkitMaskImage: mask }}
      >
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute bottom-1 left-0 top-1 rounded-lg bg-card shadow-sm ring-1 ring-border/60",
            animate && "transition-[transform,width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
          )}
          style={thumb ? { width: thumb.w, transform: `translateX(${thumb.x}px)`, opacity: 1 } : { opacity: 0 }}
        />
        {scopes.map((scope, i) => {
          const active = scope.id === value;
          return (
            <button
              key={scope.id}
              ref={(el) => { buttons.current[i] = el; }}
              type="button" role="tab" aria-selected={active}
              // Roving tabindex: one Tab stop for the whole strip, then arrows.
              tabIndex={active ? 0 : -1}
              onClick={() => onChange(scope.id)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={cn(
                "relative z-10 inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium outline-none",
                "transition-[color,background-color,transform,opacity] duration-200 active:scale-[0.97] motion-reduce:transition-none",
                "focus-visible:ring-2 focus-visible:ring-primary/40",
                active ? "text-foreground" : "text-muted-foreground hover:bg-card/50 hover:text-foreground",
                !active && scope.count === 0 && "opacity-60 hover:opacity-100",
              )}
            >
              {scope.label}
              {scope.count !== undefined && (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums transition-colors duration-200",
                    active ? "bg-primary/10 text-primary" : "bg-background/70 text-muted-foreground",
                  )}
                >
                  {scope.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {arrow(-1, edge.left)}
      {arrow(1, edge.right)}
    </div>
  );
}
