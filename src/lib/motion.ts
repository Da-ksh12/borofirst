/**
 * Motion preference — one place that decides how much the interface moves.
 *
 * Four levels, chosen by the user and remembered on this device:
 *   calm     slower, shorter travel, no overshoot — for people who find motion tiring
 *   refined  the default
 *   lively   quicker with more stagger and travel — the expressive setting
 *   off      no animation at all
 *
 * If the person has never chosen, the operating system's "reduce motion"
 * setting decides (reduced → off). Choosing explicitly overrides it, except
 * that an explicit "lively/refined/calm" never beats a reduced-motion OS for
 * the global CSS safety net in index.css, which always wins.
 *
 * Components read the numbers with `useMotion()`; pure CSS reads
 * `--motion-scale` and `html[data-motion]`, both kept in sync here.
 */
import { useSyncExternalStore } from "react";

export type MotionLevel = "calm" | "refined" | "lively" | "off";

export type MotionSettings = {
  level: MotionLevel;
  /** Multiplier on every duration. ≈0 when off. */
  scale: number;
  /** Vertical travel in px for entrances. */
  travel: number;
  /** Seconds between staggered siblings. */
  stagger: number;
  /** True when nothing should move. */
  off: boolean;
};

const KEY = "borofirst.motion";

const TABLE: Record<MotionLevel, Omit<MotionSettings, "level" | "off">> = {
  calm: { scale: 1.4, travel: 8, stagger: 0.05 },
  refined: { scale: 1, travel: 14, stagger: 0.07 },
  lively: { scale: 0.85, travel: 22, stagger: 0.09 },
  off: { scale: 0.0001, travel: 0, stagger: 0 },
};

export const MOTION_LABEL: Record<MotionLevel, string> = {
  calm: "Calm",
  refined: "Refined",
  lively: "Lively",
  off: "Off",
};

function readStored(): MotionLevel | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === "calm" || v === "refined" || v === "lively" || v === "off" ? v : null;
  } catch {
    return null;
  }
}

function osReduces(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

function compute(): MotionSettings {
  const level = readStored() ?? (osReduces() ? "off" : "refined");
  return { level, off: level === "off", ...TABLE[level] };
}

let current: MotionSettings = compute();
const listeners = new Set<() => void>();

function apply(s: MotionSettings) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.motion = s.level;
  root.style.setProperty("--motion-scale", String(s.scale));
}
apply(current);

function emit() {
  current = compute();
  apply(current);
  listeners.forEach((l) => l());
}

export function setMotionLevel(level: MotionLevel) {
  try {
    localStorage.setItem(KEY, level);
  } catch {
    /* storage blocked — the choice still applies for this session */
    current = { level, off: level === "off", ...TABLE[level] };
    apply(current);
    listeners.forEach((l) => l());
    return;
  }
  emit();
}

if (typeof window !== "undefined") {
  window.matchMedia?.("(prefers-reduced-motion: reduce)").addEventListener?.("change", emit);
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useMotion(): MotionSettings {
  return useSyncExternalStore(subscribe, () => current, () => current);
}
