# 59 — Accessibility

**Phase 09.5**

Target: **WCAG 2.2 Level AA**. This documents what was implemented and what
remains unverified — no claim of conformance is made without an audit.

---

## 1. Single-page-app defects (the ones almost everyone misses)

### Focus and announcement on route change

A client-side navigation changes the DOM but **not** the keyboard focus or the
screen reader's virtual cursor. Two consequences: the next Tab continues from
inside the *previous* page's DOM position, and a screen reader announces
nothing at all about having navigated.

`ScrollToTop` resets scroll and moves focus to the `<main>` landmark, which is
`tabIndex={-1}` so it is programmatically focusable without entering the tab
order. Focus goes to the landmark rather than an interactive element, so the
page is announced from its start without stealing a click target.

**WCAG 2.4.3 (Focus Order), 3.2.3 (Consistent Navigation).**

### Skip link

The sidebar carries ~30 links. Without a bypass, a keyboard user tabs all of
them on **every page**. `SkipToContent` is the first element in the DOM,
invisible until focused.

**WCAG 2.4.1 (Bypass Blocks).**

---

## 2. Focus visibility

```css
:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: 2px;
}
```

`:focus-visible`, not `:focus` — a mouse click does not paint a ring, but every
keyboard interaction does. The 2px offset keeps it legible against the
element's own border.

The previous `outline-ring/50` gave a half-transparent ring that failed the
3:1 contrast requirement against several surfaces.

**WCAG 2.4.7 (Focus Visible), 2.4.11 (Focus Not Obscured).**

---

## 3. Colour is never the only channel

| Signal | Colour | Plus |
|---|---|---|
| Status chip | Tone | Dot + text label |
| Stat delta | Red/green | Arrow icon + explicit `+`/`−` sign |
| Active nav | Primary | Underline bar |
| Active tab | Primary | Underline bar |
| Overdue row | Danger | `is_overdue` text, `d` suffix |
| Live indicator | Green/grey | `aria-label` states connected or not |

Red-green is the most common colour-vision deficiency, and every one of these
must survive greyscale.

**WCAG 1.4.1 (Use of Colour).**

---

## 4. Motion

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
```

Every animation in this app is decoration — removable without losing
information — so all of it goes. Durations drop to `0.01ms` rather than `0` so
`animationend`/`transitionend` still fire and any code awaiting them does not
hang.

Skeleton shimmer is `motion-safe:` only, so reduced-motion users get a flat
block instead of a sweep.

**WCAG 2.3.3 (Animation from Interactions).**

---

## 5. High contrast and forced colours

```css
@media (forced-colors: active) { /* shadows → borders */ }
@media (prefers-contrast: more) { /* firmer borders, darker muted text */ }
```

Windows High Contrast strips backgrounds and shadows, so elevation must be
carried by borders instead — otherwise every card becomes an invisible box.

---

## 6. Live regions

| Surface | Role | Rationale |
|---|---|---|
| Loading skeletons | `status` + `aria-busy` | One announcement, not 30 nodes |
| Connection banner | `status` | Important, but must not interrupt a form |
| Error states | `alert` | Interruption is warranted |
| Access denied | `alert` | Same |
| Pagination summary | `status` | Announces "21–40 of 213" on change |
| Selection count | `status` | Announces "3 selected" |

The banner is `status`, not `alert`, deliberately: `alert` interrupts whatever
the user is dictating or reading mid-form, and a connectivity notice does not
justify that.

---

## 7. Tables

- `aria-sort` on every sortable header (`ascending` / `descending` / `none`).
  The arrow icon conveys nothing to a screen reader.
- Sort controls are `<button>` inside `<th scope="col">`, not click handlers on
  the `<th>`.
- `<caption class="sr-only">` names each table.
- Row checkboxes carry `aria-label`; the header checkbox says "Select all rows
  on this page" — because it selects the page, not the whole result set.

---

## 8. Touch targets

`.touch-target` sets a 44 × 44px minimum. Bottom-nav cells fill the full height
so the target is the cell, not the icon.

**WCAG 2.5.8 (Target Size, Minimum)** requires 24px; 44px is the platform
convention and what we hold to.

---

## 9. Keyboard

| Component | Behaviour |
|---|---|
| `ScopeTabs` | Roving tabindex; ←/→/Home/End move, one Tab stop for the group |
| Sidebar drawer | Body scroll locked; closes on resize to desktop so it cannot trap focus off-canvas |
| DataTable | Sort buttons, checkboxes and pagination all reachable |
| Dialogs | Radix — focus trap, restore, and Escape are handled |
| Row actions | `stopPropagation` so activating one does not also fire the row click |

---

## 10. Semantics

- `<main id="main-content">` — one per page, the skip-link target.
- `<nav aria-label="Primary">` on the bottom nav; the sidebar has its own label.
- Decorative SVG is `aria-hidden="true"`; meaningful SVG has `role="img"` and a
  label.
- `<html lang="en">`.
- `text-wrap: balance` on headings, `pretty` on prose.
- Tabular figures wherever numbers are compared vertically, so digits align.

---

## 11. Not yet verified

Honest list — these are **not** claims of conformance:

1. **No automated audit has been run.** axe or Lighthouse on every route is
   still outstanding.
2. **No screen reader testing.** NVDA, JAWS and VoiceOver have not been used.
3. **Contrast is not measured.** The OKLCH tokens were chosen for perceptual
   consistency and are believed to pass 4.5:1 for body text and 3:1 for large
   text and UI, but no automated check has confirmed every pair — particularly
   the status tints in dark mode.
4. **31 pages are still the original markup** and have not been reviewed.
5. **Charts have no text alternative.** Recharts output is not currently
   described for screen readers; a data table alternative is needed.
6. **Forms have not been audited** for error identification (3.3.1) or labels
   and instructions (3.3.2).
7. **Zoom to 200% / 400% reflow** (1.4.10) is untested.

Items 1–3 should be done before any conformance claim is published.
