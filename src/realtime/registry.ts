/**
 * Table → query-key registry.
 *
 * The mapping problem this solves: almost nothing in Borofirst reads raw
 * tables. Pages call RPCs — `credit_queue()`, `legal_dashboard()`,
 * `verification_queue()`, `report_deficiencies()` — whose results are derived
 * from many tables at once. So when `applications` changes, the affected
 * queries are not "the applications query" but every queue, dashboard and
 * report that aggregates over it.
 *
 * That is also why this layer INVALIDATES rather than patching the cache from
 * the realtime payload. Two reasons patching would be wrong here:
 *
 *   1. You cannot patch an aggregate. A new row in `applications` does not tell
 *      you the new value of `credit_dashboard()`.
 *   2. RLS filters the realtime stream by the subscriber's own policies, so a
 *      payload is not necessarily the whole row, and an UPDATE that moves a row
 *      out of your visibility arrives as an unremarkable UPDATE, not a DELETE.
 *
 * Invalidation re-runs the authoritative query under the caller's own RLS.
 */

/** Query-key roots used across the app. Keep in sync with `queryKeys`. */
export const QK = {
  applications: ["applications"] as const,
  application: (id: string) => ["application", id] as const,
  leads: ["leads"] as const,
  customers: ["customers"] as const,
  partners: ["partners"] as const,
  employees: ["employees"] as const,
  documents: ["documents"] as const,
  properties: ["properties"] as const,
  tasks: ["tasks"] as const,
  notifications: ["notifications"] as const,
  timeline: ["timeline"] as const,
  approvals: ["approvals"] as const,
  comments: ["comments"] as const,
  assignments: ["assignments"] as const,
  queries: ["queries"] as const,
  deficiencies: ["deficiencies"] as const,
  roles: ["roles"] as const,
  creditQueue: ["queue", "credit"] as const,
  bankingQueue: ["queue", "banking"] as const,
  legalQueue: ["queue", "legal"] as const,
  technicalQueue: ["queue", "technical"] as const,
  verificationQueue: ["queue", "verification"] as const,
  deficiencyQueue: ["queue", "deficiency"] as const,
  departmentQueue: ["queue", "department"] as const,
  dashboard: ["dashboard"] as const,
  reports: ["reports"] as const,
  search: ["search"] as const,
  products: ["products"] as const,
  targets: ["targets"] as const,
  revenueShares: ["revenue-shares"] as const,
  onboarding: ["onboarding"] as const,
  hrRecruitment: ["hr-recruitment"] as const,
} as const;

type QueryKey = readonly unknown[];

/**
 * Which query roots a change to each table can affect.
 *
 * Erring toward over-invalidation is deliberate: a needless refetch costs one
 * request, whereas a missed invalidation shows the user stale data and quietly
 * defeats the entire point of the realtime layer. React Query dedupes and only
 * refetches queries with active observers, so unmounted screens cost nothing.
 */
export const TABLE_QUERY_MAP: Record<string, QueryKey[]> = {
  // ── Core LOS ──────────────────────────────────────────────────────────────
  applications: [
    QK.applications, QK.dashboard, QK.reports, QK.search,
    QK.creditQueue, QK.bankingQueue, QK.legalQueue,
    QK.technicalQueue, QK.verificationQueue, QK.departmentQueue,
  ],
  application_stage_history: [QK.applications, QK.timeline, QK.dashboard],
  application_properties: [QK.applications, QK.properties],
  application_document_checklist: [QK.applications, QK.documents, QK.deficiencies],
  application_queries: [QK.queries, QK.applications, QK.dashboard, QK.departmentQueue],

  leads: [QK.leads, QK.dashboard, QK.reports, QK.search],
  customers: [QK.customers, QK.search, QK.dashboard],
  partners: [QK.partners, QK.search, QK.dashboard],
  employees: [QK.employees, QK.search],

  // ── Users & RBAC — added 0059 (the tables themselves were only added to
  // the realtime publication then; the app never subscribed to them before) ──
  users: [QK.employees, QK.dashboard],
  roles: [QK.roles],
  permissions: [QK.roles],
  role_permissions: [QK.roles],
  user_roles: [QK.employees, QK.roles],

  // ── Departments ───────────────────────────────────────────────────────────
  credit_assessments: [QK.creditQueue, QK.applications, QK.dashboard, QK.reports],
  sanctions: [QK.bankingQueue, QK.applications, QK.dashboard, QK.reports],
  disbursements: [QK.bankingQueue, QK.applications, QK.dashboard, QK.reports],
  legal_reviews: [
    QK.legalQueue, QK.verificationQueue, QK.applications,
    QK.properties, QK.dashboard, QK.reports,
  ],
  technical_reviews: [
    QK.technicalQueue, QK.verificationQueue, QK.applications,
    QK.properties, QK.dashboard, QK.reports,
  ],
  technical_review_photos: [QK.technicalQueue, QK.verificationQueue],
  properties: [QK.properties, QK.search, QK.applications],

  // ── Documents & deficiencies ──────────────────────────────────────────────
  documents: [QK.documents, QK.applications, QK.search, QK.dashboard],
  document_links: [QK.documents, QK.applications],
  deficiencies: [
    QK.deficiencies, QK.deficiencyQueue, QK.applications,
    QK.dashboard, QK.reports, QK.verificationQueue,
  ],

  // ── Engine ────────────────────────────────────────────────────────────────
  tasks: [QK.tasks, QK.dashboard, QK.departmentQueue],
  assignments: [
    QK.assignments, QK.applications, QK.dashboard,
    QK.departmentQueue, QK.creditQueue, QK.bankingQueue,
    QK.legalQueue, QK.technicalQueue, QK.verificationQueue,
  ],
  notifications: [QK.notifications],
  timeline_entries: [QK.timeline],
  approval_requests: [QK.approvals, QK.applications, QK.dashboard],
  approval_steps: [QK.approvals],
  comments: [QK.comments],
  workflow_instances: [QK.applications, QK.dashboard],
  workflow_history: [QK.applications, QK.timeline],

  // ── Product catalogue — added for the real /products page (RC-2) ─────────
  product_categories: [QK.products],
  products: [QK.products],

  // ── Target Management & Hierarchy Revenue-Sharing (0074/0075) ────────────
  performance_targets: [QK.targets, QK.dashboard],
  revenue_share_distributions: [QK.revenueShares, QK.applications],
  revenue_share_matrix_versions: [QK.revenueShares],
  revenue_share_matrix_lines: [QK.revenueShares],
  commission_earnings: [QK.revenueShares],

  // ── Partner onboarding (0078) ────────────────────────────────────────────
  onboarding_applications: [QK.onboarding, QK.partners, QK.dashboard],

  // ── HR recruitment (0079) ────────────────────────────────────────────────
  hr_manpower_requests: [QK.hrRecruitment, QK.dashboard],
  hr_candidates: [QK.hrRecruitment, QK.employees, QK.dashboard],
};

/** Every table this app subscribes to. */
export const REALTIME_TABLES = Object.keys(TABLE_QUERY_MAP);

/** Query keys to invalidate for a change on `table`. */
export function queryKeysForTable(table: string): QueryKey[] {
  return TABLE_QUERY_MAP[table] ?? [];
}

/**
 * Tables a given app area cares about.
 *
 * Subscribing to all 26 tables from every screen would be wasteful and would
 * cause invalidation storms during bulk operations. Screens subscribe to their
 * own slice; `notifications` is global because the bell is always mounted.
 */
export const AREA_TABLES = {
  global: ["notifications", "assignments", "tasks"],
  dashboard: [
    "applications", "leads", "tasks", "assignments",
    "credit_assessments", "sanctions", "disbursements",
    "users", "partners",
  ],
  users: ["users", "employees", "roles", "user_roles"],
  roles: ["roles", "role_permissions", "user_roles"],
  leads: ["leads", "customers"],
  applications: [
    "applications", "application_stage_history", "workflow_instances",
    "assignments", "application_queries",
  ],
  credit: ["applications", "credit_assessments", "assignments", "approval_requests"],
  banking: ["applications", "sanctions", "disbursements", "application_queries"],
  legal: ["legal_reviews", "applications", "deficiencies", "assignments"],
  technical: [
    "technical_reviews", "technical_review_photos",
    "applications", "deficiencies", "assignments",
  ],
  verification: [
    "legal_reviews", "technical_reviews", "deficiencies",
    "applications", "assignments",
  ],
  documents: [
    "documents", "document_links", "deficiencies",
    "application_document_checklist",
  ],
  properties: ["properties", "application_properties", "legal_reviews", "technical_reviews"],
  tasks: ["tasks", "assignments"],
  approvals: ["approval_requests", "approval_steps"],
  timeline: ["timeline_entries", "workflow_history", "comments"],
  partners: ["partners"],
  customers: ["customers", "applications"],
  products: ["product_categories", "products"],
  targets: ["performance_targets"],
  onboarding: ["onboarding_applications"],
  hrRecruitment: ["hr_manpower_requests", "hr_candidates"],
  revenueShares: [
    "revenue_share_distributions", "revenue_share_matrix_versions",
    "revenue_share_matrix_lines", "commission_earnings",
  ],
} as const satisfies Record<string, readonly string[]>;

export type RealtimeArea = keyof typeof AREA_TABLES;
