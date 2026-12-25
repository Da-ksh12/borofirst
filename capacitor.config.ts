import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Capacitor wraps the SAME production web build used by the browser portal —
 * `webDir: "dist"` is the output of `npm run build`, which reads `.env` and
 * bakes in the production Supabase URL/anon key exactly like the website
 * does. There is no `server.url` pointing at a dev server or localhost: a
 * release build must never depend on a machine on the same network.
 *
 * No separate backend, no separate auth, no separate RBAC — this config
 * exists only to describe how the existing bundle is packaged, not to add
 * app behaviour of its own.
 */
const config: CapacitorConfig = {
  appId: "com.borofirst.app",
  appName: "Borofirst",
  webDir: "dist",
  android: {
    // Supabase Storage and the REST/RPC surface are HTTPS-only in
    // production; mixed content has no legitimate use here.
    allowMixedContent: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 800,
      backgroundColor: "#001733",
      androidSplashResourceName: "splash",
      androidScaleType: "CENTER_CROP",
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: true,
    },
    // `overlaysWebView: false` — the status bar reserves its own space and
    // every screen starts below it automatically. True edge-to-edge (the
    // WebView drawing UNDER the status bar) would need every one of the
    // app's ~20 full-height detail drawers individually padded for
    // `env(safe-area-inset-top)`, not just the two persistent chrome
    // elements (TopNav, the mobile sidebar) already handled — safer to
    // reserve the space than risk clipped content under the status bar.
    StatusBar: {
      style: "DARK",
      backgroundColor: "#001733",
      overlaysWebView: false,
    },
    Keyboard: {
      resize: "body",
      resizeOnFullScreen: true,
    },
  },
};

export default config;
