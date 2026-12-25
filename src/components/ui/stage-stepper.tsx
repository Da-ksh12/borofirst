/**
 * The step bar across the top of a full-page form: every stage is named, finished stages are ticked,
 * the current one is lifted, and the line between stages fills as you move forward. Reached stages can be clicked.
 */
import { Check } from "lucide-react";
import { cn } from "@/lib/utils.ts";

export type Stage = { id: string; label: string };

export function StageStepper({
  steps, index, reached, onGo, label = "Stages",
}: { steps: Stage[]; index: number; reached: number; onGo: (i: number) => void; label?: string }) {
  return (
    <nav aria-label={label} className="overflow-x-auto border-b border-border bg-gradient-to-b from-muted/40 to-transparent">
      <ol className="mx-auto flex min-w-[56rem] items-start px-4 py-4 lg:min-w-0">
        {steps.map((s, i) => {
          const done = i < index;
          const current = i === index;
          const canGo = i <= reached && i !== index;
          return (
            <li key={s.id} className="relative flex min-w-0 flex-1 flex-col items-center">
              {i > 0 && (
                <span aria-hidden="true" className="absolute left-0 right-1/2 top-[15px] h-0.5 bg-border">
                  <span className="block h-full origin-left bg-primary transition-transform duration-500 ease-out motion-reduce:transition-none" style={{ transform: `scaleX(${i <= index ? 1 : 0})` }} />
                </span>
              )}
              {i < steps.length - 1 && (
                <span aria-hidden="true" className="absolute left-1/2 right-0 top-[15px] h-0.5 bg-border">
                  <span className="block h-full origin-left bg-primary transition-transform duration-500 ease-out motion-reduce:transition-none" style={{ transform: `scaleX(${i < index ? 1 : 0})` }} />
                </span>
              )}
              <button
                type="button" disabled={!canGo} onClick={() => onGo(i)} aria-current={current ? "step" : undefined} aria-label={`Step ${i + 1}: ${s.label}`}
                className={cn("group relative z-10 flex w-full flex-col items-center gap-1.5 rounded-lg px-1 outline-none focus-visible:ring-2 focus-visible:ring-primary/40", canGo ? "cursor-pointer" : "cursor-default")}
              >
                <span className={cn(
                  "flex size-8 items-center justify-center rounded-full border-2 text-xs font-bold transition-all duration-300 motion-reduce:transition-none",
                  current && "scale-110 border-primary bg-primary text-primary-foreground shadow-md shadow-primary/30 ring-4 ring-primary/15",
                  done && "border-primary bg-primary/10 text-primary group-hover:bg-primary/20",
                  !current && !done && (canGo ? "border-primary/40 bg-card text-primary/70" : "border-border bg-card text-muted-foreground"),
                )}>{done ? <Check className="size-4" /> : i + 1}</span>
                <span className={cn(
                  "text-center text-[11px] font-medium leading-tight transition-colors",
                  current ? "font-semibold text-foreground" : done ? "text-foreground/80" : "text-muted-foreground",
                )}>{s.label}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
