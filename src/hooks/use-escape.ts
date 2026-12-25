import { useEffect } from "react";

/**
 * Close a hand-built drawer / panel with the Escape key.
 *
 * The slide-in detail panels are plain fixed-position elements rather than
 * Radix dialogs, so Escape did nothing — keyboard users could not dismiss them.
 * Skipped while another dialog / menu / popover is open on top, so Escape closes
 * only the topmost thing.
 */
export function useEscapeToClose(active: boolean, onClose: () => void) {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector("[role='dialog'][data-state='open'], [role='alertdialog'], [role='listbox'], [role='menu'], [data-radix-popper-content-wrapper]")) return;
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active, onClose]);
}
