/**
 * Borofirst wordmark.
 *
 * Replaces the hardcoded Hercules CDN image (`hercules-cdn.com/file_4fot…`)
 * that appeared throughout the app. Inline SVG rather than a hosted asset: no
 * network request, no external dependency, correct in both themes, and it
 * scales without a 2x/3x asset set.
 *
 * The mark below is a leaf silhouette split on the diagonal — green above,
 * navy below — following the two-tone brand mark, in place of the earlier
 * "ascending bars" glyph that was built before the real logo had been seen
 * and never resembled it. It is a tasteful redraw, not a traced reproduction:
 * both halves resolve to `--brand-green` / `--brand-navy`, the same
 * primitives every other green/navy surface in the app already draws from.
 */
import { cn } from "@/lib/utils.ts";

export function BorofirstMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      role="img"
      aria-label="Borofirst"
      className={cn("size-8 shrink-0", className)}
    >
      <defs>
        <linearGradient id="bf-leaf-green" x1="4" y1="2" x2="26" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="var(--brand-green)" />
          <stop offset="1" stopColor="oklch(0.46 0.14 165)" />
        </linearGradient>
        <linearGradient id="bf-leaf-navy" x1="8" y1="16" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="oklch(0.46 0.13 235)" />
          <stop offset="1" stopColor="var(--brand-navy)" />
        </linearGradient>
      </defs>
      {/* Upper leaf lobe, curving down from the top-left. */}
      <path
        d="M6 4C6 4 26 2 28 14C29 20 24 22 19 20C12 17 6 12 6 4Z"
        fill="url(#bf-leaf-green)"
      />
      {/* Lower leaf lobe, the mirrored stem continuing to the bottom-right. */}
      <path
        d="M26 28C26 28 6 30 4 18C3 12 8 10 13 12C20 15 26 20 26 28Z"
        fill="url(#bf-leaf-navy)"
      />
    </svg>
  );
}

export function BorofirstLogo({
  className,
  showMark = true,
  /** Light text, for the dark sidebar. */
  inverted = false,
}: {
  className?: string;
  showMark?: boolean;
  inverted?: boolean;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      {showMark && (
        <BorofirstMark className={cn("size-8", inverted ? "text-white" : "text-white")} />
      )}
      <span
        className={cn(
          "text-lg font-extrabold tracking-tight",
          inverted ? "text-white" : "text-foreground",
        )}
      >
        Boro<span className="text-accent">first</span>
      </span>
    </span>
  );
}
