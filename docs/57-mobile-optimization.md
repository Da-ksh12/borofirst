# 57 — Mobile Optimisation

**Phase 09.5**

---

## 1. Breakpoints

Tailwind defaults, used consistently:

| Token | Width | Layout |
|---|---|---|
| — | < 640 | Single column, bottom nav, cards |
| `sm` | ≥ 640 | Two-column stats, larger phones |
| `md` | ≥ 768 | Tables become tables; cards retire |
| `lg` | ≥ 1024 | Sidebar appears; bottom nav retires |
| `xl` | ≥ 1280 | Multi-column dashboards |

`md` is the table/card boundary and `lg` is the navigation boundary — they are
deliberately different. Tablets in portrait get real tables but keep the bottom
nav, because reach matters more than screen width for navigation.

---

## 2. Navigation

Below `lg`, the sidebar is an off-canvas drawer: every navigation is two taps
plus a full-screen overlay. On a phone that is the wrong pattern for the handful
of destinations a user visits all day.

`BottomNav` gives the four most-used destinations a persistent bar within thumb
reach, plus a "More" entry that opens the drawer.

**The entries are derived from `NAV_REGISTRY` and filtered by `checkAccess()`**
— the same registry and the same check the sidebar uses. A hardcoded list here
would be exactly the "hidden-but-accessible route" drift the Phase 05 registry
exists to prevent: a link could survive here after being revoked in the
registry.

Drawer handling:
- Body scroll locked while open.
- Closes on resize to desktop — otherwise it stays mounted off-canvas and keeps
  trapping focus.

---

## 3. Tables → cards

The most common mobile defect is a horizontally scrolling **page**. A 9-column
loan queue on a 375px phone is unusable as a table however it scrolls.

Below `md`, `DataTable` renders a card list: first visible column as the title,
the rest as a two-column `<dl>`. Columns marked `hideOnMobile` are dropped
entirely rather than shrunk.

Above `md`, the table lives in `.scroll-x` — `overflow-x: auto` with
`overscroll-behavior-x: contain`, so wide content scrolls **inside its own
container** and never moves the page.

---

## 4. Viewport and safe areas

```html
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
```

`viewport-fit=cover` is what makes `env(safe-area-inset-*)` non-zero on
notched devices. Without it the insets are always 0 and the padding below is
inert.

```css
.safe-top    { padding-top: env(safe-area-inset-top); }
.safe-bottom { padding-bottom: env(safe-area-inset-bottom); }
```

The bottom nav is `safe-bottom` and sized
`calc(var(--bottom-nav-height) + env(safe-area-inset-bottom))`, so it clears the
iOS home indicator. `<main>` carries matching bottom padding below `lg` so the
last row of a queue is not hidden behind the bar.

### `100dvh`, not `100vh`

The shell uses `h-[100dvh]`. On mobile Safari, `100vh` is the viewport **with
the URL bar hidden** — so a `100vh` layout is taller than the visible area on
load, and the bottom of the app sits under the browser chrome. `dvh` tracks the
dynamic viewport.

---

## 5. Touch

- `.touch-target` — 44 × 44px minimum.
- Bottom-nav cells fill the full bar height; the target is the cell, not the
  icon.
- `-webkit-tap-highlight-color: transparent` on `html`, with real `:active`
  states instead of the default blue flash.
- `-webkit-text-size-adjust: 100%` stops iOS Safari inflating text in
  landscape.
- Row actions call `stopPropagation` so tapping one does not also fire the row
  click — much easier to hit by accident with a thumb than a mouse.

---

## 6. Forms

- `type="email"` and `autoComplete="username"` / `"current-password"` bring up
  the right keyboard and let password managers work.
- Inputs are ≥ 16px, below which iOS zooms the whole page on focus.
- Dialogs are `sm:max-w-sm` — full-width on phones, constrained above.

---

## 7. PWA

`manifest.webmanifest`: standalone display, `/dashboard` start URL, theme
colour matching the sidebar navy. Installable to the home screen.

**No service worker.** Offline support for a loan system needs a considered
answer to "what happens to a sanction recorded offline?", and a naïve cache-
first worker would serve stale application statuses — precisely the failure the
connection banner exists to prevent.

---

## 8. Not yet done

1. **31 pages still carry the original responsive markup** and have not been
   reviewed on a phone.
2. **Charts are not responsive.** Recharts needs explicit container handling
   below `sm`.
3. **No device testing.** Nothing has been opened on a real iOS or Android
   device; the work above is structural and follows from the CSS, but the small
   phone (320–360px) case in particular is unverified.
4. **Dialogs on small screens** may want `vaul` drawers instead of centred
   modals — the dependency is already installed.
