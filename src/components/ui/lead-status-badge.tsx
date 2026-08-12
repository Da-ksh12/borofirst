import { cn } from "@/lib/utils.ts";
import { leadStatusConfig } from "@/lib/lead-status.ts";

type Props = {
  /** Loose on purpose: a lead row's `status` is `string | null` off the wire,
   *  and an unmapped value should render an honest "Unknown" chip rather than
   *  vanish — see `leadStatusConfig`. */
  status: string | null | undefined;
  size?: "sm" | "md";
  showDot?: boolean;
};

export default function LeadStatusBadge({ status, size = "md", showDot = true }: Props) {
  const cfg = leadStatusConfig(status);

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full font-medium ring-1",
        cfg.bg,
        cfg.color,
        cfg.ring,
        size === "sm" ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-1 text-xs",
      )}
    >
      {showDot && (
        <span className={cn("rounded-full flex-shrink-0", cfg.dot, size === "sm" ? "w-1.5 h-1.5" : "w-2 h-2")} />
      )}
      {cfg.label}
    </span>
  );
}
