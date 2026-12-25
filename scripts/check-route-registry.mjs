/**
 * Route ↔ permission-registry invariant check.
 *
 * `permissions/navigation.ts` claims to be "the SINGLE source of both the menu
 * and the route guard… what makes 'no hidden-but-accessible routes' true by
 * construction". That claim was false for two phases: the desktop sidebar built
 * its menu from a hardcoded Record<Role, …> map, and 23 of 52 routes had no
 * registry entry at all (BUG-05).
 *
 * A comment cannot enforce an invariant. This script can. It fails the build if
 * any of the following drift apart:
 *
 *   1. A guarded route with no registry entry — reachable by URL, invisible in
 *      the menu, and authorised by a role list nobody maintains.
 *   2. A registry entry with no route — a menu item leading to a 404.
 *   3. A registry icon absent from the icon map — renders as a blank circle.
 *   4. A BottomNav priority id absent from the registry — silently dropped.
 *
 * Run: node scripts/check-route-registry.mjs
 */
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const registry = read("src/permissions/navigation.ts");
const app = read("src/App.tsx");
const icons = read("src/lib/nav-icons.ts");
const bottomNav = read("src/components/BottomNav.tsx");

const registryPaths = new Set(
  [...registry.matchAll(/path:\s*"([^"]+)"/g)].map((m) => m[1]),
);
const registryIds = new Set(
  [...registry.matchAll(/id:\s*"([^"]+)"/g)].map((m) => m[1]),
);
const registryIcons = new Set(
  [...registry.matchAll(/icon:\s*"([^"]+)"/g)].map((m) => m[1]),
);

// Routes wrapped in <Page> are the guarded ones. <Navigate> aliases and the
// public shell routes are deliberately outside the registry.
const guarded = new Set(
  [...app.matchAll(/path="(\/[^"]*)"\s*\n?\s*element=\{<Page/g)].map((m) => m[1]),
);
const allRoutePaths = new Set(
  [...app.matchAll(/path="(\/[^"]*)"/g)].map((m) => m[1]),
);

const mappedIcons = new Set(
  [...icons.matchAll(/\b([A-Z][A-Za-z0-9]+)\b/g)].map((m) => m[1]),
);

const priorityBlock = bottomNav.match(/const PRIORITY = \[([\s\S]*?)\]/);
const priorityIds = priorityBlock
  ? [...priorityBlock[1].matchAll(/"([^"]+)"/g)].map((m) => m[1])
  : [];

const failures = [];
const check = (label, offenders, hint) => {
  if (offenders.length > 0) {
    failures.push(`${label} (${offenders.length}):\n    ${offenders.join("\n    ")}\n  → ${hint}`);
  }
};

// A detail route such as `/lenders/:id` has no menu entry of its own: the guard
// resolves it by longest-prefix match to its static parent (`/lenders`), which IS
// in the registry. Treat it as covered when that parent is registered.
const staticParent = (p) => p.replace(/\/:[^/]+.*$/, "");
// `/products/new` is the same: a form reached from its list, guarded by it.
const covered = (p) =>
  registryPaths.has(p) ||
  (p.includes("/:") && registryPaths.has(staticParent(p))) ||
  (p.endsWith("/new") && registryPaths.has(p.slice(0, -"/new".length)));

check(
  "Guarded routes with no registry entry",
  [...guarded].filter((p) => !covered(p)).sort(),
  "Add an entry to NAV_REGISTRY, or the route is reachable but unlisted.",
);
check(
  "Registry entries with no route",
  [...registryPaths].filter((p) => !allRoutePaths.has(p)).sort(),
  "Remove the entry or add the route; it currently leads to a 404.",
);
check(
  "Registry icons missing from nav-icons.ts",
  [...registryIcons].filter((i) => !mappedIcons.has(i)).sort(),
  "Add the icon to ICONS, or it renders as a blank Circle.",
);
check(
  "BottomNav PRIORITY ids missing from the registry",
  priorityIds.filter((id) => !registryIds.has(id)),
  "The bar drops unknown ids silently; correct the id or add the entry.",
);

if (failures.length > 0) {
  console.error("\n✖ Route/registry invariant violated\n");
  for (const f of failures) console.error(`  ${f}\n`);
  process.exit(1);
}

console.log(
  `✓ Route/registry invariant holds — ${guarded.size} guarded routes, ` +
    `${registryPaths.size} registry entries, ${registryIcons.size} icons, ` +
    `${priorityIds.length} bottom-nav ids.`,
);
