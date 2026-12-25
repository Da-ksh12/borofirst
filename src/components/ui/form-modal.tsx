/**
 * FormModal — the one pop-up every create/edit form in the app uses.
 *
 * Why it exists: eight forms (lead, product, branch, role, target, task, assign,
 * edit-lead) each hand-rolled their own overlay with a hard-coded white card.
 * That caused real, user-visible bugs:
 *   - dark mode: white labels on a white card, unreadable inputs and buttons;
 *   - short screens (a 1366x768 laptop): the card was taller than the window
 *     and could not scroll, so the Create button was off-screen and unreachable;
 *   - Escape did nothing, focus was not kept inside the form, screen readers
 *     were not told a dialog had opened.
 *
 * It is built on the Radix dialog (focus trap, Escape, aria) and the theme
 * tokens, so it follows light/dark automatically. The body scrolls; the action
 * row (`FormFooter`) stays pinned to the bottom so the primary button is always
 * on screen.
 *
 * Usage:
 *   <FormModal open={open} onClose={handleClose} title="New Branch" icon={Building2}>
 *     <form className="space-y-4 px-6 py-5"> ... <FormFooter> buttons </FormFooter> </form>
 *   </FormModal>
 */
import type { ComponentType, ReactNode } from "react";
import { XIcon } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogTitle,
} from "@/components/ui/dialog.tsx";
import { cn } from "@/lib/utils.ts";

type Size = "sm" | "md" | "lg" | "xl";
const WIDTH: Record<Size, string> = { sm: "sm:max-w-md", md: "sm:max-w-lg", lg: "sm:max-w-2xl", xl: "sm:max-w-3xl" };

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: ComponentType<{ className?: string }>;
  size?: Size;
  /** Stops the dialog closing (Escape / outside click / X) while a save is running. */
  busy?: boolean;
  children: ReactNode;
};

export function FormModal({ open, onClose, title, subtitle, icon: Icon, size = "md", busy, children }: Props) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
      <DialogContent
        showCloseButton={false}
        // Clicking inside a Select / Combobox list is "outside" the dialog for Radix; the
        // pickers handle their own dismissal, so only a real backdrop click closes this.
        onInteractOutside={(e) => {
          const t = e.target as HTMLElement | null;
          if (t?.closest("[data-radix-popper-content-wrapper], [role='listbox'], [cmdk-root]")) e.preventDefault();
        }}
        className={cn(
          "flex max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] flex-col gap-0 overflow-hidden rounded-2xl border-border bg-card p-0 text-card-foreground shadow-2xl",
          WIDTH[size],
        )}
      >
        <header
          className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-5 py-3.5"
          style={{ background: "linear-gradient(135deg, color-mix(in oklch, var(--brand-green) 10%, var(--card)), color-mix(in oklch, var(--brand-blue) 8%, var(--card)))" }}
        >
          <div className="flex min-w-0 items-center gap-3">
            {Icon && (
              <span
                className="flex size-9 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
                style={{ background: "linear-gradient(135deg, var(--brand-green-deep), var(--brand-blue))" }}
                aria-hidden="true"
              >
                <Icon className="size-4.5" />
              </span>
            )}
            <div className="min-w-0">
              <DialogTitle className="truncate text-sm font-bold leading-tight">{title}</DialogTitle>
              {subtitle ? (
                <DialogDescription className="truncate text-xs text-muted-foreground">{subtitle}</DialogDescription>
              ) : (
                <DialogDescription className="sr-only">{title}</DialogDescription>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => { if (!busy) onClose(); }}
            className="shrink-0 cursor-pointer rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            aria-label="Close"
          >
            <XIcon className="size-4" />
          </button>
        </header>
        {children}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Pinned action row — always visible, even when the form above it scrolls.
 * It sits in the form's bottom padding (`-bottom-5` matches the forms' `py-5`); with `bottom-0`
 * it was pushed 20px up over the last field, which cut off boxes such as Description.
 */
export function FormFooter({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "sticky -bottom-5 z-10 -mx-6 -mb-5 mt-2 flex gap-3 border-t border-border bg-card/95 px-6 py-3.5 shadow-[0_-10px_14px_-10px_rgb(0_0_0/0.22)] backdrop-blur supports-[backdrop-filter]:bg-card/90",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Inline error banner used at the top of a form. */
export function FormError({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-lg border border-danger-border bg-danger-bg px-3 py-2.5 text-xs text-danger">
      <span className="mt-0.5 inline-block size-1.5 shrink-0 rounded-full bg-danger" aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

/** Field wrapper: label + control + message, so every form lays out the same way. */
export function Field({
  label, required, hint, error, children, className,
}: { label: string; required?: boolean; hint?: string; error?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label className="text-xs font-medium text-foreground">
        {label}{required && <span className="text-danger"> *</span>}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-xs text-danger">{error}</p>
      ) : hint ? (
        <p className="text-[11px] text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}
