/**
 * Skip link — WCAG 2.4.1 (Bypass Blocks).
 *
 * The sidebar carries ~30 navigation links. Without this, a keyboard or screen
 * reader user tabs through all of them on every single page before reaching the
 * content. It is the first element in the DOM, invisible until focused.
 */
export function SkipToContent() {
  return (
    <a
      href="#main-content"
      className={
        "sr-only-focusable fixed left-4 top-4 z-[100] rounded-lg bg-primary px-4 py-2 " +
        "text-sm font-medium text-primary-foreground elevation-3 " +
        "focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      }
    >
      Skip to main content
    </a>
  );
}
