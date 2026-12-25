# Borofirst UI redesign — concept "Leaf & Ink" and delivery plan

Status: **awaiting approval** (gate G1). Nothing in the app has been changed for this.
Scope: every screen **behind the sign-in** (dashboards and all panels). Landing page and its sign-in card are out of scope.
Live concept (interactive, sample data): `docs/ui-redesign/concept.html`

## 1. What I found (measured on the current code)

| Finding | Number | Why it matters |
|---|---|---|
| Logo colours: leaf green `#00B368`, ocean blue `#1F6FA8`, splash ink `#001632` | – | The app's brand tokens (`#1E8A52` green, `#1B4B84` navy) are duller than the logo. |
| Logo green with white text | 2.7 : 1 (needs 4.5) | Solid green buttons need a deeper green (`#007A47`, 5.4 : 1); bright green only for shapes/charts. Current app green is 4.4 : 1 — just under the line. |
| Colour values written by hand inside pages | 937 inline + 604 palette-class uses, in 85 of 105 page files | This is why the UI feels inconsistent and "old". Fixing it is most of the work, and it is the first thing to do. |
| Pages still on the old `OperationalPage` shell | 39 | Migrated in waves. |
| Pages that already animate (inconsistently) | 43 of 105 | Replace with one motion system. |
| Dashboards | 9 shells, all wired to live data hooks, **no hard-coded numbers found** | Numbers are real-sourced; they still need a per-tile correctness test. |
| Roles with no dashboard of their own | HR, NSM/RSM/BSM, verification, login executive, payout manager (they fall into manager/employee/finance) | The PDFs specify role dashboards (Channel Partner, BSM Branch, RSM/NSM, Head Office/Finance). |
| Buttons with no handler | 0 real (1 false positive) | "Useless button" is a *relevance* problem, not a dead-handler problem. |
| Cause of "No partner profile is linked to your account" | 3 menu items open to Super Admin/Admin that belong to other people: customer "New Application", old "Partner Onboarding" (the page that prints that message), and my new "My Application" | A staff user must never see another role's personal portal. |
| Main JS bundle | 1.13 MB | Animation work must not make this worse; charts get split out. |

## 2. Concept — "Leaf & Ink"

1. **Colour from the logo.** Leaf green + ocean blue as the brand pair, ink navy for the sidebar and dark mode, a slightly *warm* paper background (not the usual blue-grey). Light and dark mode both supported.
2. **One signature shape.** The logo's leaf becomes a corner style (two opposite corners rounded hard): cards, buttons, avatars, progress ends, empty-state art. It is what stops the app looking like a generic template.
3. **Numbers are the heroes.** Large tabular figures, count-up on load, drawn sparkline, plain-language change ("▲ 12.4% vs last month"), colour *and* arrow *and* words.
4. **Motion system (not decoration).** Three durations (120 / 220 / 380 ms), two easings (smooth ease-out, springy for toggles and menus), only transform and opacity. Loading = leaf loader → skeleton shimmer → staggered reveal. Page change = slide + fade. Buttons = press, ripple, loading → ✓ morph. Forms = floating labels, green focus glow, gentle error shake, stepper that fills. Sidebar active marker glides between items. Four user levels (Calm / Refined / Lively / Off) plus the OS "reduce motion" setting, saved per user.
5. **Navigation.** Ink sidebar grouped exactly as PDF 8, collapses to an icon rail, pending-work badges, mobile bottom bar, and a Ctrl/⌘K command palette (pages, partners, leads). The search backend already exists (RPCs); only the screen is missing.
6. **Role-aware dashboards.** Every dashboard answers "what needs me now?" first (attention chips), then four KPIs, then the pipeline, then role-specific panels.
7. **Relevance rule.** A menu item or button appears only if the person can use it *and* it belongs to their role. Personal-portal pages (customer, partner applicant) are never shown to staff.

## 3. Phases

| # | Phase | Output | Size |
|---|---|---|---|
| 0 | **Fix first** — menu & button audit | The 3 irrelevant menu items removed; staff opening `/onboarding/partner` are redirected; a click-through audit of every menu item and button per role (Playwright, seeded accounts) → a keep / remove / fix table **you approve before anything is deleted** | S |
| 1 | **Foundation** | Logo-based tokens (light + dark), self-hosted fonts, radius/shadow/motion tokens, motion primitives (Reveal, CountUp, PageTransition, Skeleton, LeafLoader), contrast checks. Then replace the 1,500+ hand-written colours with tokens, in reviewed batches | M |
| 2 | **Shell** | Sidebar, top bar, command palette, mobile nav, page header, notifications drawer, loading screen, page transitions, theme + motion preference | M |
| 3 | **Components** | KPI tile, card, data table (sticky header, density, row hover, empty state), forms (inputs, select, stepper, file drop), dialogs/sheets, chips, toasts, themed charts | M |
| 4 | **Dashboards + numbers audit** | Order: Super Admin → Admin/Head Office → BSM/RSM/NSM → Partner → RM/Employee → Finance/Accounts/Payout → Bank/Login → HR → Customer → Verification. Every tile gets: its data source, a plain-English definition (PDF 1 §6 formulas), a test against seeded data, and distinct *zero* / *empty* / *error* states | L |
| 5 | **Pages in waves** | A: Leads, Applications, Documents, Customers · B: Partners, Onboarding, Recruitment · C: Finance, Commissions, Payouts, Ledger, Reports · D: Users, Roles, Branches, Workflow, Settings · E: Customer and Partner portals | L |
| 6 | **Hardening & release** | Screenshot regression (3 widths × light/dark × each role), keyboard + contrast + reduced-motion checks, performance budget (bundle no larger than today; charts code-split), full role click-through, deploy with the existing backup/rollback procedure | M |

**Release cadence.** Each phase ships on its own, so nothing is all-or-nothing and every step can be rolled back.
Gates: **G1** concept (now) → **G2** after phases 0-2: live shell + Super Admin dashboard → **G3** after each dashboard batch → **G4** after each page wave.
Honest sizing: this is a multi-session programme, not a one-day job. First milestone proposed: phases 0, 1, 2 and the Super Admin dashboard.

## 4. Risks and how they are handled

- **Zeros everywhere.** The live database has little data (products, lenders etc. are empty), so honest dashboards will show zeros. Design includes proper zero states, and testing uses a demo dataset on a *test* database — never production.
- **Wrong-but-pretty numbers.** The numbers audit (phase 4) is the slowest and most valuable part; no dashboard ships without it.
- **Big-bang risk.** Token-first means pages inherit the new look; shipping per phase means no single risky release.
- **Performance.** Budgeted and measured; animation limited to transform/opacity.
- **Logo quality.** Only a PNG icon exists in the project; the sidebar mark is currently a redraw. Need the original vector (SVG/AI) with the wordmark.

## 5. Decisions needed (my recommendation first)

1. Direction **Leaf & Ink**, light-first with dark mode — approve / change?
2. Sidebar **dark ink** on a light page (recommended) or light sidebar?
3. Default motion **Refined** (users can switch to Calm / Lively / Off)?
4. Menu rule: staff never see customer/partner-applicant pages — approve?
5. Send the original logo file (vector with wordmark) if you have it.
6. Confirm scope: landing page and sign-in card excluded; Android app shares the new UI.
