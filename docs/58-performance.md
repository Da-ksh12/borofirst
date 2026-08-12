# 58 — Performance

**Phase 09.5**

---

## 1. Code splitting

**Before:** all 65 pages statically imported into `App.tsx` — one 1.57 MB
chunk. A customer opening their own documents page downloaded the entire admin
console, the workflow designer and every department queue first.

**After:** every authenticated page is `React.lazy`. Only the shell, the
landing page and the auth callback are eager, because they are on the critical
path for every visit.

```
dist/assets/page-*.js    0.9 – 12 kB each   (per-route)
dist/assets/index-*.js   1.62 MB            (shared)
```

The shared chunk has **not** shrunk yet, and the reason is specific: **19 pages
still import `convex/react`**, so Convex remains in the graph. Removing those
imports and uninstalling `convex` is what collapses it — see §6.

---

## 2. Request volume

The realtime layer changes what "keeping data fresh" costs.

| Option | Before | After | Effect |
|---|---|---|---|
| `refetchOnWindowFocus` | true (default) | **false** | Every tab focus refetched every visible query |
| `refetchOnMount` | true (default) | **false** | Re-navigating refetched data already cached |
| `staleTime` | 0 (default) | **60s** | Every mount was a network request |
| `refetchOnReconnect` | true | **true** | Kept — a reconnecting browser genuinely missed events |

With `staleTime: 0` and focus refetching, a user alt-tabbing between the app
and a lender portal — which is the actual workflow — refetched the whole
dashboard every switch.

### Invalidation coalescing

Bulk-approving 50 documents fires 50 realtime events. Without coalescing that
is 50 refetches of the same queue. Invalidations accumulate in a `Set` and
flush once per animation frame: **one refetch**.

`requestAnimationFrame` rather than `setTimeout` because browsers throttle it
in background tabs, so a burst on a hidden tab does not spin the CPU.

### Channel reference counting

A dashboard with 8 widgets reading `applications` opened 8 WebSocket channels
for identical data. Now 1. Supabase caps concurrent channels per client, so
this is a correctness limit as much as a performance one.

---

## 3. Retry policy

```ts
retry: (count, error) => count < 2 && !isTerminal(error)
```

A 403, 404, validation failure or RLS denial does not become a success on the
third attempt. Retrying only delays the error the user needs to see, and on an
auth failure it hammers an endpoint that will keep refusing.

Mutations never retry: retrying a failed "approve" risks approving twice.

---

## 4. Network payload

**Fonts.** `index.html` requested **seven families** — Fira Code, Geist Mono,
Geist, Inter, JetBrains Mono, Montserrat, Noto Serif — with the full
`100..900` variable range on most. None was Plus Jakarta Sans, the actual
`--font-sans`, which arrived via a **render-blocking `@import`** inside
`index.css`.

Now: Plus Jakarta Sans (5 weights) + Geist Mono (2), preconnected, `display=swap`.
Six families and one render-blocking stylesheet request removed.

**Unread count.** `head: true, count: "exact"` — the bell needs a number, not a
payload, and it is mounted on every screen.

**Embedded resources.** `useUsers()` resolves roles and department through
PostgREST embedding in one request rather than N+1 lookups.

---

## 5. Rendering

- Skeletons are **shape-matched**, so the real content drops in without a
  layout shift (CLS).
- Skeletons are **delayed ~400ms**, so a fast response never flashes one.
- `scrollbar-gutter: stable` on `html` stops the page shifting sideways when a
  dialog locks the scrollbar.
- `.glass` is used only for overlay chrome. Heavy `backdrop-filter` on a
  data-dense table costs real frames and hurts text contrast.
- Below `md`, tables render as cards — fewer DOM nodes than a wide table the
  user cannot read anyway.

---

## 6. Outstanding

Ordered by impact:

1. **Remove Convex from the 19 remaining pages, then `pnpm remove convex
   @usehercules/auth @convex-dev/eslint-plugin`.** This is the single largest
   win available — both backends are currently in the bundle.
2. **`manualChunks`** to split `recharts`, `motion` and Radix into a vendor
   chunk that changes rarely and caches across deploys.
3. **Route prefetch on nav hover** — `link.onMouseEnter → import()`. Cheap, and
   removes the perceived chunk-load delay entirely.
4. **Virtualise long tables.** The 200-row cap makes this unnecessary today; it
   becomes necessary if server-side pagination raises the ceiling.
5. **Lazy-load `recharts`.** It is large and only three routes use it.
6. **Bundle analysis.** `rollup-plugin-visualizer` to confirm rather than
   assume what dominates the shared chunk.

---

## 7. Measurements

| Metric | Before | Now |
|---|---|---|
| Chunks | 1 | 60+ |
| Largest chunk | 1,569 kB | 1,622 kB (Convex still in) |
| CSS | 152 kB / 23.4 kB gz | 169 kB / 26.5 kB gz |
| Font families | 7 | 2 |
| Render-blocking `@import` | 1 | 0 |
| Build | ~25 s | ~20 s |

CSS grew because the token system, dark theme and accessibility media queries
are new. It is ~3 kB gzipped for a complete second theme.

**No runtime performance measurements have been taken.** No Lighthouse run, no
Web Vitals, no profiling. The claims above are structural — fewer bytes on the
critical path, fewer requests, fewer refetches — not measured outcomes.
