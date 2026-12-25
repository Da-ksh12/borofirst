import { Capacitor } from "@capacitor/core";

/**
 * Where a Supabase auth email (magic link, password recovery) should send
 * the user back to.
 *
 * On the web this is `window.location.origin` — correct, and always was.
 * Inside the Capacitor WebView, `window.location.origin` resolves to the
 * app's internal serving origin (`https://localhost` on Android), which is
 * meaningless outside the device and not on Supabase's redirect allow-list —
 * a magic-link/recovery request built from it would either fail validation
 * or produce a link nothing can open. The custom scheme
 * `borofirst://auth-callback` is what `AndroidManifest.xml`'s intent-filter
 * and `NativeAndroidBridge.tsx`'s `appUrlOpen` handler are wired to instead;
 * it must also be present in Supabase Auth's "Redirect URLs" allow-list.
 */
export function authCallbackUrl(): string {
  if (Capacitor.isNativePlatform()) {
    return "borofirst://auth-callback";
  }
  return `${window.location.origin}/auth/callback`;
}
