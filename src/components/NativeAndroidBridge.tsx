/**
 * Native Android integration — everything that only exists because this
 * build also runs inside Capacitor's WebView, not just a browser tab.
 *
 * `Capacitor.isNativePlatform()` gates all of it, so this is a complete
 * no-op on the web — the website keeps working exactly as it did.
 *
 * ── BACK BUTTON ──────────────────────────────────────────────────────────────
 * Android's hardware/gesture back button fires `backButton`, a DIFFERENT
 * event from anything React Router or the browser's own back button
 * produces. The app has two dialog-authoring patterns in active use:
 *
 *   1. Shared Radix primitives (dialog.tsx/sheet.tsx/drawer.tsx/
 *      alert-dialog.tsx) — Content renders `role="dialog"` (or
 *      "alertdialog") with `data-state="open"`, and Radix's own
 *      DismissableLayer already closes on Escape.
 *   2. Hand-rolled overlays (CreateBranchDialog, CreateTargetDialog,
 *      TargetDetailDrawer, CreateLeadModal, and others) — a backdrop
 *      `<div className="fixed inset-0 z-50 ...">` with `onClick={onClose}`,
 *      no Radix underneath.
 *
 * Rather than retrofitting a shared "close" registry onto every one of
 * those (a much larger change than this pass), the handler detects each
 * pattern by its existing, already-consistent DOM shape and triggers the
 * SAME dismissal each already responds to — a synthetic Escape keydown for
 * Radix, a synthetic click on the backdrop for the hand-rolled ones. Only
 * when nothing is open does the press fall through to real navigation, and
 * only when there is nowhere left to go back to does it exit the app.
 *
 * ── DEEP LINKS ───────────────────────────────────────────────────────────────
 * A password-reset or magic-link email opens `appUrlOpen` instead of a real
 * page load. It is forwarded into the SAME `/auth/callback` route the web
 * portal already uses (see `pages/auth/Callback.tsx`) — no parallel auth
 * path, no duplicated token handling.
 *
 * ── EXTERNAL LINKS ───────────────────────────────────────────────────────────
 * An `<a href="https://…">` to a lender's portal, a maps link, etc. would
 * otherwise navigate the app's own WebView away from itself with no way
 * back in. `mailto:`/`tel:` are left alone — Android already resolves those
 * to the mail/dialer app without any interception.
 */
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Capacitor } from "@capacitor/core";
import { App as CapacitorApp } from "@capacitor/app";
import { StatusBar, Style } from "@capacitor/status-bar";
import { SplashScreen } from "@capacitor/splash-screen";
import { Keyboard, KeyboardResize } from "@capacitor/keyboard";
import { Browser } from "@capacitor/browser";

function dismissTopOverlay(): boolean {
  const openRadix = document.querySelector(
    '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
  );
  if (openRadix) {
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }),
    );
    return true;
  }

  const backdrops = document.querySelectorAll<HTMLElement>(".fixed.inset-0.z-50");
  const backdrop = backdrops[backdrops.length - 1];
  if (backdrop) {
    backdrop.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    return true;
  }

  return false;
}

export function NativeAndroidBridge() {
  const navigate = useNavigate();

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    // Reserves the status bar's own space rather than drawing under it —
    // see the comment on `StatusBar` in capacitor.config.ts for why.
    void StatusBar.setOverlaysWebView({ overlay: false });
    void StatusBar.setBackgroundColor({ color: "#001733" }).catch(() => {});
    void StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
    void SplashScreen.hide();
    void Keyboard.setResizeMode({ mode: KeyboardResize.Body }).catch(() => {});

    const backButtonSub = CapacitorApp.addListener("backButton", () => {
      if (dismissTopOverlay()) return;

      // React Router (BrowserRouter) stores its own position in
      // `history.state.idx`; 0 means this is the first entry this app
      // session ever pushed — there is genuinely nowhere to go back to.
      const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
      if (idx > 0) {
        navigate(-1);
      } else {
        void CapacitorApp.exitApp();
      }
    });

    const urlOpenSub = CapacitorApp.addListener("appUrlOpen", ({ url }) => {
      try {
        const parsed = new URL(url);
        navigate("/auth/callback" + parsed.search + parsed.hash, { replace: true });
      } catch {
        // Malformed deep link — nothing safe to do with it.
      }
    });

    const onClick = (e: MouseEvent) => {
      const anchor = (e.target as HTMLElement | null)?.closest("a");
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (!href || !/^https?:\/\//i.test(href)) return;
      if (new URL(href, window.location.href).origin === window.location.origin) return;

      e.preventDefault();
      void Browser.open({ url: href });
    };
    document.addEventListener("click", onClick, true);

    return () => {
      void backButtonSub.then((h) => h.remove());
      void urlOpenSub.then((h) => h.remove());
      document.removeEventListener("click", onClick, true);
    };
  }, [navigate]);

  return null;
}
