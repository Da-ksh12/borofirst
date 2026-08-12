/**
 * Resets scroll position and moves focus on navigation.
 *
 * Two separate bugs that a single-page app introduces and that this fixes:
 *
 *  1. VISUAL — the browser preserves scroll offset across a client-side route
 *     change, so navigating from row 200 of a table to a new page lands you
 *     partway down it.
 *
 *  2. ACCESSIBILITY — a screen reader's virtual cursor and the keyboard focus
 *     both stay where they were. Without moving focus, a keyboard user's next
 *     Tab continues from inside the PREVIOUS page's DOM position, and a screen
 *     reader announces nothing at all about having navigated. This is the most
 *     commonly missed accessibility defect in SPAs.
 *
 * Focus goes to the main landmark rather than an interactive element, so the
 * new page is announced from its start without stealing a click target.
 */
import { useEffect } from "react";
import { useLocation } from "react-router-dom";

export function ScrollToTop() {
  const { pathname } = useLocation();

  useEffect(() => {
    // `instant` — a smooth scroll during a route change reads as lag, and
    // `html { scroll-behavior: smooth }` is set globally for in-page anchors.
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });

    // The app shell scrolls its <main>, not the window, so reset that too.
    document
      .querySelector<HTMLElement>("[data-app-scroll]")
      ?.scrollTo({ top: 0, behavior: "instant" });

    const main = document.getElementById("main-content");
    if (main) {
      // tabIndex -1 makes it programmatically focusable without adding it to
      // the tab order. preventScroll avoids fighting the reset above.
      main.focus({ preventScroll: true });
    }
  }, [pathname]);

  return null;
}
