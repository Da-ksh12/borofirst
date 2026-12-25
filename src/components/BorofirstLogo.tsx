/**
 * Borofirst logo.
 *
 * The mark is the real brand artwork (public/logo-mark.png — the two leaves,
 * on a transparent background so it sits correctly on light, dark and
 * coloured surfaces). The wordmark is live text, so it follows the theme and
 * stays crisp at any size. When the original vector (SVG) with the wordmark is
 * supplied, replace the <img> below — nothing else needs to change.
 */
import { cn } from "@/lib/utils.ts";

export function BorofirstMark({ className }: { className?: string }) {
  return (
    <img
      src="/logo-mark.png"
      alt="Borofirst"
      width={32}
      height={32}
      draggable={false}
      className={cn("size-8 shrink-0 select-none object-contain", className)}
    />
  );
}

export function BorofirstLogo({
  className,
  showMark = true,
  showTagline = false,
  /** Kept for existing callers; the wordmark now follows the theme. */
  inverted = false,
}: {
  className?: string;
  showMark?: boolean;
  showTagline?: boolean;
  inverted?: boolean;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      {showMark && <BorofirstMark />}
      <span className="flex flex-col leading-none">
        <span className={cn("text-[1.15rem] font-extrabold tracking-tight", inverted ? "text-white" : "text-foreground")}>
          Boro<span className="text-primary">first</span>
        </span>
        {showTagline && (
          <span className={cn("mt-1 text-[10px] font-medium tracking-wide", inverted ? "text-white/60" : "text-muted-foreground")}>
            Financial Freedom Starts Here
          </span>
        )}
      </span>
    </span>
  );
}
