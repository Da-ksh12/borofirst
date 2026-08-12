# 74 — UI / UX Audit

**Date:** 2026-08-07
**⚠ Method limit:** no browser automation available. This is **static analysis
of source and design tokens**, not visual inspection. Nothing below is a claim
about how a page actually looks.

---

## 1. Design system — reviewed and sound

`src/index.css` implements a three-layer token architecture (primitive →
semantic → component contract). Components consume the upper two layers only,
which is what makes the theme swappable.

| Element | State |
|---|---|
| Dark mode | ✅ complete — was declared but **missing** before Phase 09.5 |
| Status tones | ✅ 6 semantic tones replacing hardcoded `bg-blue-50` |
| Elevation | ✅ 4-step two-layer shadows |
| Motion | ✅ 80/140/200/320 ms with `prefers-reduced-motion` |
| Focus | ✅ `:focus-visible` with 2 px offset |
| Forced colors | ✅ shadows → borders |
| `prefers-contrast` | ✅ firmer borders, darker muted text |
| Print | ✅ chrome hidden |

Durations are deliberately short — correct for software used all day.

---

## 2. Component library — reviewed

| Component | Assessment |
|---|---|
| `StatusChip` | Maps **every** schema enum value to a tone; pairs colour with a dot so hue is never the only channel |
| `EmptyState` | Four variants (`first-run` / `no-results` / `error` / `all-clear`), 12 presets. `variant` is required — correctly refuses to conflate "nothing yet" with "filter hid it" |
| `Skeleton` | 8 shape-matched composites; travelling shimmer not opacity pulse; 400 ms delay |
| `DataTable` | Sort, filter, paginate, column picker, bulk actions, CSV/Excel, sticky header, card mode below `md` |
| `StatCard` | Delta shows arrow **and** sign — survives greyscale |
| `ScopeTabs` | Real tablist, roving tabindex, arrow keys |

`all-clear` is a genuinely good distinction: an empty deficiency queue is
success, not absence, and gets a tick rather than a "create your first" prompt.

---

## 3. Findings

### 🟠 UX-01 · 21 pages show hardcoded zeros

The most visible UX defect. A user opening Finance Verification, Bank Eligible,
Manager Pipeline or Employee Tasks sees a polished layout reporting **0** for
every metric and an empty table — indistinguishable from "the system is broken".

An empty state saying *"Not yet connected"* would be more honest than a
confident zero.

### 🟠 UX-02 · Two visual languages coexist

| Language | Used by |
|---|---|
| `OperationalPage` — raw `oklch()` strings, `QueueStat`, `InfoCard` | ~21 pages |
| Design system — `StatusChip`, `StatCard`, `DataTable` | ~4 pages |

The `oklch()` literals are **invisible in dark mode** — they were written before
the dark theme existed. Any page still using them is effectively light-only.

### 🟠 UX-03 · No UI for Phase 09 or Phase 10

Legal review, Technical inspection, Deficiency management, Property register,
Commission engine, Payout engine, Ledger, Finance queue, Accounts queue — all
live and returning HTTP 200, **none has a screen**.

This is the largest functional gap in the product.

### 🟡 UX-04 · 42 fixed-width pixel values

`w-[NNNpx]` in pages and components. Each is a potential horizontal overflow
below 375 px. The `DataTable` correctly avoids this by switching to cards below
`md`; the older pages do not.

### 🟡 UX-05 · Onboarding wizard is 1,337 lines

Six steps, uploads, autosave and success screen in one component. Hard to review
and re-renders wholesale on each keystroke.

### 🟢 UX-06 · Three `react-refresh` lint warnings

Files exporting both components and constants — degrades HMR granularity only.

---

## 4. Responsive — static assessment

| Signal | Finding |
|---|---|
| Pages using `sm:`/`md:`/`lg:` | 37 of 38 |
| Pages with no breakpoint at all | 1 |
| Fixed pixel widths | 42 occurrences |
| Mobile nav | `BottomNav` below `lg`, permission-filtered |
| Table strategy | Cards below `md` — no horizontal page scroll |
| Safe-area insets | Handled (`env(safe-area-inset-*)`) |
| Viewport meta | `viewport-fit=cover` present |
| `100dvh` | Used instead of `100vh` — correct for mobile browser chrome |

**Cannot verify** actual rendering at 320/375/390/414/768/1024/1440/1920 px.
The infrastructure is right; whether every page holds up is unproven.

---

## 5. Accessibility — static assessment

**Implemented and verified in source:**

| Feature | Evidence |
|---|---|
| Skip link | `SkipToContent`, first in DOM |
| Route focus reset | `ScrollToTop` moves focus to `<main tabindex="-1">` |
| `:focus-visible` | 2 px outline, 2 px offset |
| `aria-sort` | On sortable table headers |
| Live regions | `role="status"` on loading, pagination, selection |
| Reduced motion | Global override at 0.01 ms |
| Colour never alone | Dots, arrows, underlines, signs |
| Touch targets | `.touch-target` 44 × 44 px |

### 🟢 A11Y-01 · Only 25 `aria-label` occurrences app-wide

Against 37 icon-only buttons detected in `src/pages`. Phase 09.5 labelled new
components; the ~31 pre-existing pages were never revisited.

### 🟢 A11Y-02 · Two `onClick` handlers on `<div>`/`<span>`

Not keyboard reachable, no role, no key handler.

**Not verified:** screen reader behaviour (NVDA/JAWS/VoiceOver), measured
contrast ratios, 200%/400% zoom reflow. `docs/59-accessibility.md` already
states these honestly — that remains accurate.

---

## 6. Branding

Corrected in Phase 09.5: title, author, favicon, manifest, and a font payload
that was downloading **seven families**, none of which was the actual UI font.
Now two families, preconnected. `BorofirstLogo` is inline SVG — no external
request, correct in both themes.

---

## 7. Recommendations, in order

1. **Wire or hide the 21 zero pages.** A confident zero is worse than an honest
   empty state.
2. **Migrate `OperationalPage` to design tokens** — it is the single change that
   makes ~21 pages dark-mode capable.
3. **Build UI for Phase 09/10.** The `bank/approvals` page is the reference
   pattern: `useRealtime` + queue hook + `DataTable` + `PresetEmptyState`.
4. **Split the onboarding wizard** per step.
5. **Sweep icon-only buttons** for `aria-label`.
6. **Replace fixed pixel widths** with `max-w-*` / `min-w-0`.

---

## 8. Score

| Area | Score | Basis |
|---|---|---|
| Design tokens | 95% | complete, both themes, a11y-aware |
| Component library | 90% | genuinely good primitives |
| Consistency | 55% | two visual languages coexist |
| Empty states | 60% | excellent component, 21 pages ignore it |
| Loading states | 90% | shape-matched, delayed |
| Error states | 85% | route + app boundaries, chunk-error handling |
| Responsive infra | 85% | right patterns |
| Responsive verified | — | ⚠ no browser |
| Accessibility infra | 80% | strong foundation |
| Accessibility verified | — | ⚠ no screen reader |
| **UI overall** | **72%** | |
| **UX overall** | **65%** | dominated by the 21 unwired pages |
