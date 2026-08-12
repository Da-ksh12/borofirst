/**
 * The coarse role bucket used by the app chrome.
 *
 * ── This file used to be a second permission engine ──────────────────────────
 * It exported `PERMISSIONS: Record<Role, PermissionMap>` plus `can()` and
 * `canView()` — a role→resource→action matrix maintained by hand, entirely
 * separate from the real one in `permissions/engine.ts`. Two engines that must
 * agree but have no mechanism forcing them to is a defect waiting to happen,
 * and it happened: BUG-05, where the menu and the route guard disagreed.
 *
 * The matrix is gone. Authorisation is `permissions/engine.ts` against the
 * database-backed registry, and behind that, Row Level Security. Nothing here
 * makes an access decision.
 *
 * ── What `Role` still is ─────────────────────────────────────────────────────
 * A nine-way presentation bucket: which label and colour the user's chip gets,
 * and a few legacy prop types. It is NOT the authorisation role. Users hold
 * many of those — 56 are seeded — and they live on `context.roles`.
 *
 * Do not grow this back into a permission map.
 */
export type Role =
  | "super_admin"
  | "admin"
  | "manager"
  | "employee"
  | "finance"
  | "accounts"
  | "bank"
  | "partner"
  | "customer";
