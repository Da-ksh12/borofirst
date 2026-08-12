/**
 * Toast helpers.
 *
 * Thin wrapper over `sonner` (already mounted via `<Toaster />` in
 * DefaultProviders). Exists so call sites never format an error themselves —
 * `notify.error(e)` always renders a safe, consistent message via
 * `userMessage()` rather than leaking a raw Postgres or auth error string.
 */
import { toast } from "sonner";
import { toAppError, userMessage } from "./errors.ts";
import { logger } from "./logger.ts";

export const notify = {
  success(message: string, description?: string) {
    toast.success(message, { description });
  },

  info(message: string, description?: string) {
    toast.info(message, { description });
  },

  warning(message: string, description?: string) {
    toast.warning(message, { description });
  },

  /**
   * Show an error. Accepts a string or any thrown value; unknown values are
   * normalised through `toAppError` and logged with their original cause.
   */
  error(error: unknown, fallback = "Something went wrong") {
    if (typeof error === "string") {
      toast.error(error);
      return;
    }
    const appError = toAppError(error);
    logger.error(appError.code, appError.message, appError.cause);
    toast.error(userMessage(appError) || fallback);
  },

  /** Bind a toast lifecycle to a promise. */
  promise<T>(
    promise: Promise<T>,
    messages: { loading: string; success: string; error?: string },
  ) {
    return toast.promise(promise, {
      loading: messages.loading,
      success: messages.success,
      error: (e: unknown) => messages.error ?? userMessage(e),
    });
  },
};
