/**
 * Motion primitives — the only animation building blocks pages should use.
 *
 *   Reveal          staggered entrance (fade + rise)
 *   CountUp         number that counts up to its value, then tracks changes
 *   LeafLoader      the logo's two leaves, breathing — the loading signature
 *   PageTransition  fade/rise when the route changes
 *   Lift            hover/press feedback for clickable cards
 *
 * All of them read `useMotion()` (src/lib/motion.ts), so one setting scales or
 * silences everything, and all of them animate only transform and opacity —
 * the two properties browsers can animate without re-laying-out the page.
 */
import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { cn } from "@/lib/utils.ts";
import { useMotion } from "@/lib/motion.ts";

const EASE = [0.16, 1, 0.3, 1] as const;

// ── Reveal ───────────────────────────────────────────────────────────────────

export function Reveal({
  children,
  index = 0,
  className,
}: {
  children: React.ReactNode;
  /** Position in a stagger sequence. */
  index?: number;
  className?: string;
}) {
  const m = useMotion();
  if (m.off) return <div className={className}>{children}</div>;
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: m.travel, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.5 * m.scale, delay: index * m.stagger, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

// ── Lift ─────────────────────────────────────────────────────────────────────

/** Wraps a card so it rises on hover and presses on tap. */
export function Lift({ children, className }: { children: React.ReactNode; className?: string }) {
  const m = useMotion();
  if (m.off) return <div className={className}>{children}</div>;
  return (
    <motion.div
      className={className}
      whileHover={{ y: -3 }}
      whileTap={{ scale: 0.985 }}
      transition={{ type: "spring", stiffness: 420, damping: 30 }}
    >
      {children}
    </motion.div>
  );
}

// ── CountUp ──────────────────────────────────────────────────────────────────

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * `value`:
 *   undefined  still loading   → a shimmering placeholder (never a fake 0)
 *   null       not measurable  → an em dash
 *   number                     → counts up, then re-counts from the old value on change
 */
export function CountUp({
  value,
  format = (n: number) => n.toLocaleString("en-IN"),
  className,
  duration = 1.1,
}: {
  value: number | null | undefined;
  format?: (n: number) => string;
  className?: string;
  duration?: number;
}) {
  const m = useMotion();
  const [shown, setShown] = useState<number>(() => (typeof value === "number" && m.off ? value : 0));
  const from = useRef(0);

  useEffect(() => {
    if (typeof value !== "number") return;
    if (m.off) {
      from.current = value;
      setShown(value);
      return;
    }
    const start = from.current;
    const total = duration * m.scale * 1000;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / total);
      setShown(start + (value - start) * easeOutCubic(k));
      if (k < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, m.off, m.scale, duration]);

  if (value === undefined) {
    return <span aria-hidden="true" className={cn("bf-skeleton-inline inline-block h-[1em] w-[3ch] rounded-md align-middle", className)} />;
  }
  if (value === null) {
    return <span className={cn("num text-muted-foreground", className)} title="Not available yet">—</span>;
  }
  return (
    <span className={cn("num", className)}>
      {/* Screen readers get the final value once, not 40 intermediate ones. */}
      <span className="sr-only">{format(value)}</span>
      <span aria-hidden="true">{format(shown)}</span>
    </span>
  );
}

// ── LeafLoader ───────────────────────────────────────────────────────────────

export function LeafLoader({ size = 56, label, className }: { size?: number; label?: string; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={cn("flex flex-col items-center gap-3 text-muted-foreground", className)}>
      <div className="relative" style={{ width: size, height: size }} aria-hidden="true">
        <img src="/logo-leaf-green.png" alt="" draggable={false} className="bf-leaf bf-leaf-a absolute inset-0 size-full select-none" />
        <img src="/logo-leaf-blue.png" alt="" draggable={false} className="bf-leaf bf-leaf-b absolute inset-0 size-full select-none" />
      </div>
      <span className={label ? "text-sm" : "sr-only"}>{label ?? "Loading"}</span>
    </div>
  );
}

// ── PageTransition ───────────────────────────────────────────────────────────

/** Keyed on the route so every navigation replays the entrance. */
export function PageTransition({ routeKey, children }: { routeKey: string; children: React.ReactNode }) {
  const m = useMotion();
  if (m.off) return <>{children}</>;
  return (
    <motion.div
      key={routeKey}
      initial={{ opacity: 0, y: m.travel * 0.6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.36 * m.scale, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}
