/**
 * Application logger.
 *
 * A thin, dependency-free wrapper over `console` that adds level filtering and
 * a consistent prefix. Structured enough to be swapped for a real sink
 * (Sentry, Logflare, Axiom) later without touching call sites.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

/** In production only warnings and errors are emitted. */
const MIN_LEVEL: LogLevel = import.meta.env.PROD ? "warn" : "debug";

function enabled(level: LogLevel): boolean {
  return LEVEL_ORDER[level] >= LEVEL_ORDER[MIN_LEVEL];
}

function emit(level: LogLevel, scope: string, args: unknown[]): void {
  if (!enabled(level)) return;
  const prefix = `[${scope}]`;
  switch (level) {
    case "debug":
      console.debug(prefix, ...args);
      break;
    case "info":
      console.info(prefix, ...args);
      break;
    case "warn":
      console.warn(prefix, ...args);
      break;
    case "error":
      console.error(prefix, ...args);
      break;
  }
}

export type Logger = {
  debug: (...args: unknown[]) => void;
  info: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
  child: (childScope: string) => Logger;
};

/** Create a scoped logger, e.g. `createLogger("supabase")`. */
export function createLogger(scope: string): Logger {
  return {
    debug: (...args) => emit("debug", scope, args),
    info: (...args) => emit("info", scope, args),
    warn: (...args) => emit("warn", scope, args),
    error: (...args) => emit("error", scope, args),
    child: (childScope) => createLogger(`${scope}:${childScope}`),
  };
}

export const logger = createLogger("app");
