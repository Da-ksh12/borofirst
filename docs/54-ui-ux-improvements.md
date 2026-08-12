# 54 — UI / UX Improvements

**Phase 09.5** · `src/index.css` · `src/components/ui/*`

---

## 1. Design tokens

`src/index.css` went from 117 lines to a three-layer token system:

```
1. Primitive   raw values — never referenced by components
2. Semantic    what the value MEANS (--surface-raised, --status-success)
3. Component   the shadcn contract (--background, --primary, …)
```

Components consume layers 2 and 3 only. That is what makes the theme
swappable: changing a primitive re-themes the app without touching a component.

### Dark mode was declared but did not exist

`@custom-variant dark (&:is(.dark *))` was present, `index.html` set the class
before first paint — and **there was no `.dark {}` block**. Every `dark:`
utility in the codebase was inert.

The dark theme now lightens surfaces as they rise (`raised > base > sunken`),
which is how depth reads on a dark background. The light-mode instinct of
"add a shadow" does nothing there, so shadows are reduced to edge definition.

### Status colours were hardcoded per page

31 pages hand-picked Tailwind classes:

```tsx
blue:   "bg-blue-50 text-blue-700 border-blue-100",
green:  "bg-emerald-50 text-emerald-700 border-emerald-100",
```

Three problems: invisible in dark mode, the same business state drifted to
different colours on different screens, and colour was the only carrier of
meaning.

Replaced by six semantic tones — `success warning danger info neutral progress`
— each with a solid, a tint and a border, and each paired with a dot so the
chip never relies on hue alone.

### Elevation and motion

Two-layer shadows (tight contact + diffuse ambient); a single blurred shadow
reads as a smudge at these radii.

Motion durations are deliberately short — 80/140/200/320ms. Enterprise software
is used all day; an animation that delights once is an obstruction the four-
hundredth time. Nothing that blocks input exceeds 200ms.

---

## 2. Status vocabulary

`src/components/ui/status-chip.tsx` maps **every status string the schema can
emit** to a tone — the raw enum values from `application_stage`,
`approval_status`, `document_status`, `task_status`, `query_status`, deficiency
status and the review statuses. A value straight from the database can be
handed to `<StatusChip status={row.stage} />` with no translation in the page.

Also: `<PriorityChip>`, `<RiskGradeChip>` (L1–L4 / T1–T4), `<LiveDot>`.

`RiskGradeChip` follows the documented ladder but the engine treats grades as
**advisory** — `legal_grade_guidance()` recommends and the officer decides. The
colour follows the same ladder so the UI does not imply an automatic outcome
the backend deliberately does not enforce.

---

## 3. Loading

Two rules:

1. **A skeleton must have the SHAPE of what it replaces.** A generic grey block
   where a table will appear causes a layout jump on arrival, which is worse
   than a spinner. Each composite mirrors a real component's metrics.
2. **Nothing appears before ~400ms** (`<Delayed>`). Fast responses that flash a
   skeleton read as jank.

Composites: `StatCardSkeleton`, `StatGridSkeleton`, `TableSkeleton`,
`ListSkeleton`, `ChartSkeleton`, `TimelineSkeleton`, `FormSkeleton`,
`PageSkeleton`.

The shimmer is a travelling highlight, not an opacity pulse — a pulse reads as
"disabled", a sweep reads as "working". `motion-safe:` only, so reduced-motion
users get a flat block.

Each is wrapped in `role="status" aria-busy="true"` with one `sr-only` label,
so assistive tech announces "Loading table data" once instead of reading out
dozens of decorative nodes.

---

## 4. Empty states

An empty screen is a fork in the road, and there are three quite different
roads. Conflating them is the most common empty-state mistake:

| Variant | Meaning | Offers |
|---|---|---|
| `first-run` | Nothing exists yet | Explain + primary action |
| `no-results` | Things exist, a filter hid them | Clear the filter |
| `error` | We could not tell | Explain + retry |
| `all-clear` | Empty is the GOOD outcome | Nothing — reassure |

Telling a user "Create your first lead" when they have 4,000 leads and a bad
date filter is actively misleading, so `variant` is **required**, not defaulted.

`all-clear` exists because an empty queue is success, not absence. "No open
deficiencies" gets a tick, not a plus.

Illustrations are inline SVG built from theme tokens — no raster assets, no
external requests, correct in both themes.

Twelve presets centralise the copy (`leads`, `customers`, `partners`,
`applications`, `documents`, `reports`, `notifications`, `tasks`, `queue`,
`deficiencies`, `properties`, `search`), so the same absence reads identically
wherever it surfaces.

---

## 5. Data table

`src/components/ui/data-table.tsx` — sorting, filtering, pagination, column
visibility, sticky header, row/bulk actions, CSV + Excel export, search, and a
responsive card mode.

**Client-side by default.** Every queue RPC already caps its result
(`least(p_limit, 200)`), so the common case is a page already in memory —
sorting it on the server would be a round trip to reorder 50 rows. `serverSide`
opts out.

**No horizontal page scroll, ever.** Below `md` the table becomes a card list.
A 9-column loan queue on a 375px phone is unusable as a table however it
scrolls, and a horizontally scrolling *page* is the most common mobile defect.

Details worth noting:
- `aria-sort` on headers — the icon alone conveys nothing to a screen reader.
- Nulls sort last in both directions; an empty cell is never the "most" of
  anything.
- Sorting copies before `.sort()`, which mutates — the input can be the query
  cache's own array.
- Third click on a sorted header clears sorting, restoring the server's order.
- **CSV injection is neutralised**: a cell beginning `=`, `+`, `-` or `@` is
  prefixed with a tab, so exported customer data cannot execute when opened in
  Excel.
- A UTF-8 BOM is written so Excel renders ₹ and non-Latin names correctly.
- The `.xls` export is a UTF-8 CSV with an `.xls` extension, deliberately not a
  real XLSX — that needs a ~200 kB zip writer shipped to every user to serve a
  button most never press. True XLSX belongs in an Edge Function.

---

## 6. Navigation and chrome

**`RoleGuard`** read a single `user.role` and **defaulted to `"customer"`** when
the record was missing. Combined with the single-role read, a Head of Credit
with an unresolved context silently became a customer. It now checks every held
role and fails closed.

**`ScopeTabs`** — queue scopes map to the RPC's `p_scope` argument, not to a
client filter. The server decides what "mine", "overdue" or "returned" mean.
Implemented as a real tablist with roving tabindex and arrow-key navigation.

**`StatCard`** replaces per-page `QueueStat`, which took a raw `oklch(…)`
string. Deltas render an arrow **and** a sign, not colour alone — red-green is
the most common colour-vision deficiency, and "down 4%" must survive greyscale.
`invertDelta` handles metrics where a fall is good (overdue counts, ageing).

**`ConnectionBanner`** distinguishes *offline* (no network) from *disconnected*
(network up, socket down), because the remedies differ. 4-second grace period:
a banner that flickers trains people to ignore it.

---

## 7. Branding

`index.html` was still the template's:

| Was | Now |
|---|---|
| `<title>Hercules App</title>` | Borofirst — Loan Origination System |
| `author: Hercules`, `og: Aflix Infotech` | Borofirst Services Private Limited |
| Favicon on `hercules-cdn.com` | Inline SVG, ascending-bars mark |
| Logo `<img>` on `hercules-cdn.com` | `<BorofirstLogo>` — inline SVG |
| No manifest | `manifest.webmanifest`, standalone display |

**Seven font families were being downloaded** — Fira Code, Geist Mono, Geist,
Inter, JetBrains Mono, Montserrat, Noto Serif — and **not one was Plus Jakarta
Sans**, the app's actual `--font-sans`, which arrived separately via a
render-blocking `@import` inside `index.css`. Now two families, preconnected.

---

## 8. Files

| Added | Purpose |
|---|---|
| `ui/status-chip.tsx` | Status, priority, risk-grade, live indicator |
| `ui/empty-state.tsx` | 4 variants, 4 illustrations, 12 presets |
| `ui/data-table.tsx` | Enterprise table |
| `StatCard.tsx` | Dashboard tile |
| `ScopeTabs.tsx` | Accessible queue scope selector |
| `BorofirstLogo.tsx` | Inline wordmark and mark |
| `ConnectionBanner.tsx` | Offline / disconnected |
| `BottomNav.tsx` | Mobile navigation |
| `RouteBoundary.tsx` | Per-route error boundary |
| `SkipToContent.tsx` | WCAG 2.4.1 |
| `ScrollToTop.tsx` | Scroll + focus reset |

| Rewritten | Change |
|---|---|
| `index.css` | 117 → full token system + dark mode |
| `index.html` | Branding, fonts, manifest, viewport-fit |
| `ui/skeleton.tsx` | 1 primitive → 8 shape-matched composites |
| `ui/signin.tsx` | OIDC redirect → password + magic link |
| `RoleGuard.tsx` | Convex, single role → IAM, all roles, fails closed |
| `AppLayout.tsx` | Convex gates → Supabase, landmarks, bottom nav |
