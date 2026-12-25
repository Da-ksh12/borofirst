/**
 * Theme toggle and animation-level picker for the top bar.
 *
 * Both are one-tap, remembered on this device, and keyboard reachable.
 */
import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { AnimatePresence, motion } from "motion/react";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils.ts";
import { MOTION_LABEL, setMotionLevel, useMotion, type MotionLevel } from "@/lib/motion.ts";

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const m = useMotion();
  // next-themes resolves the theme after mount; render a neutral icon until then
  // so the server/first paint and the client agree.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const dark = mounted && resolvedTheme === "dark";

  return (
    <button
      type="button"
      onClick={() => setTheme(dark ? "light" : "dark")}
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
      title={dark ? "Light theme" : "Dark theme"}
      className="relative flex size-8 items-center justify-center overflow-hidden rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={dark ? "moon" : "sun"}
          initial={m.off ? false : { rotate: -90, scale: 0.4, opacity: 0 }}
          animate={{ rotate: 0, scale: 1, opacity: 1 }}
          exit={m.off ? undefined : { rotate: 90, scale: 0.4, opacity: 0 }}
          transition={{ duration: 0.22 * m.scale, ease: [0.16, 1, 0.3, 1] as const }}
          className="flex"
        >
          {dark ? <Moon className="size-[18px]" /> : <Sun className="size-[18px]" />}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}

const LEVELS: MotionLevel[] = ["calm", "refined", "lively", "off"];

export function MotionPicker() {
  const { level } = useMotion();
  return (
    <div className="px-3 py-2">
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Animations</p>
      <div role="radiogroup" aria-label="Animation level" className="grid grid-cols-4 gap-1 rounded-xl bg-muted p-1">
        {LEVELS.map((l) => (
          <button
            key={l}
            type="button"
            role="radio"
            aria-checked={level === l}
            onClick={() => setMotionLevel(l)}
            className={cn(
              "rounded-lg px-1 py-1.5 text-[11.5px] font-medium transition-colors",
              level === l ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {MOTION_LABEL[l]}
          </button>
        ))}
      </div>
    </div>
  );
}
