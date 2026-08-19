/**
 * Application router.
 *
 * Every authenticated page is loaded with `React.lazy`, so the initial bundle
 * carries the shell and the landing page only. Before this, all 65 pages were
 * statically imported into one 1.57 MB chunk — a customer opening their own
 * documents page downloaded the entire admin console, the workflow designer and
 * every department queue first.
 *
 * Route element ordering matters: RouteBoundary (error) wraps Suspense
 * (loading) wraps RoleGuard (authorisation). A chunk that fails to load — the
 * common case being a deploy landing mid-session and invalidating the hashed
 * filename — is caught as an error rather than an unhandled rejection.
 */
import { lazy, Suspense, type ReactNode } from "react";
import { BrowserRouter, Route, Routes, Navigate } from "react-router-dom";
import { DefaultProviders } from "./components/providers/default.tsx";
import RoleGuard from "./components/RoleGuard.tsx";
import { RouteBoundary } from "./components/RouteBoundary.tsx";
import { PageSkeleton } from "./components/ui/skeleton.tsx";
import { ScrollToTop } from "./components/ScrollToTop.tsx";
import { SkipToContent } from "./components/SkipToContent.tsx";

// ── Eager: the shell and public entry ────────────────────────────────────────
// On the critical path for every visit; lazying them would only add a round
// trip.
import Index from "./pages/Index.tsx";
import AppLayout from "./pages/AppLayout.tsx";
import AuthCallback from "./pages/auth/Callback.tsx";
import NotFound from "./pages/NotFound.tsx";

// ── Lazy: everything behind auth ─────────────────────────────────────────────
const Dashboard = lazy(() => import("./pages/dashboard/page.tsx"));
const LeadsPage = lazy(() => import("./pages/leads/page.tsx"));
const DocumentsPage = lazy(() => import("./pages/documents/page.tsx"));
const CustomerOnboardingPage = lazy(() => import("./pages/onboarding/customer/page.tsx"));
const PartnerOnboardingPage = lazy(() => import("./pages/onboarding/partner/page.tsx"));

const FinanceVerificationPage = lazy(() => import("./pages/finance/verification/page.tsx"));
const FinanceEligibilityPage = lazy(() => import("./pages/finance/eligibility/page.tsx"));
const FinancePendingPage = lazy(() => import("./pages/finance/pending/page.tsx"));
const BankEligiblePage = lazy(() => import("./pages/bank/eligible/page.tsx"));
const BankApprovalsPage = lazy(() => import("./pages/bank/approvals/page.tsx"));
const BankDisbursementPage = lazy(() => import("./pages/bank/disbursement/page.tsx"));
const PartnerCommissionsPage = lazy(() => import("./pages/partner/commissions/page.tsx"));
const PartnerPayoutsPage = lazy(() => import("./pages/partner/payouts/page.tsx"));
const CustomerApplicationsPage = lazy(() => import("./pages/customer/applications/page.tsx"));
const CustomerDocumentsPage = lazy(() => import("./pages/customer/documents/page.tsx"));
const CustomerKycPage = lazy(() => import("./pages/customer/kyc/page.tsx"));
const CustomerSupportPage = lazy(() => import("./pages/customer/support/page.tsx"));
const EmployeeTasksPage = lazy(() => import("./pages/employee/tasks/page.tsx"));
const EmployeeLeadsPage = lazy(() => import("./pages/employee/leads/page.tsx"));
const EmployeeStatusPage = lazy(() => import("./pages/employee/status/page.tsx"));
const ManagerTeamPage = lazy(() => import("./pages/manager/team/page.tsx"));
const ManagerPipelinePage = lazy(() => import("./pages/manager/pipeline/page.tsx"));
const ManagerPerformancePage = lazy(() => import("./pages/manager/performance/page.tsx"));
const AdminWorkflowPage = lazy(() => import("./pages/admin/workflow/page.tsx"));
const AdminAssignmentsPage = lazy(() => import("./pages/admin/assignments/page.tsx"));

const UsersPage = lazy(() => import("./pages/users/page.tsx"));
const AnalyticsPage = lazy(() => import("./pages/analytics/page.tsx"));
const PartnersPage = lazy(() => import("./pages/partners/page.tsx"));
const ProductsPage = lazy(() => import("./pages/products/page.tsx"));
const RolesPage = lazy(() => import("./pages/roles/page.tsx"));
const ActivityLogPage = lazy(() => import("./pages/activity/page.tsx"));
const KycPage = lazy(() => import("./pages/kyc/page.tsx"));
const BankProcessPage = lazy(() => import("./pages/bank-process/page.tsx"));
const FinancialsPage = lazy(() => import("./pages/financials/page.tsx"));
const CommissionsPage = lazy(() => import("./pages/commissions/page.tsx"));
const PayoutsPage = lazy(() => import("./pages/payouts/page.tsx"));
const TransactionsPage = lazy(() => import("./pages/transactions/page.tsx"));
const LedgerPage = lazy(() => import("./pages/ledger/page.tsx"));
const ReportsPage = lazy(() => import("./pages/reports/page.tsx"));
const NotificationsPage = lazy(() => import("./pages/notifications/page.tsx"));
const SettingsPage = lazy(() => import("./pages/settings/page.tsx"));
const PartnerHubPage = lazy(() => import("./pages/partner-hub/page.tsx"));

// ── Route wrapper ────────────────────────────────────────────────────────────

/**
 * One place that composes error boundary → suspense → authorisation, so no
 * route can accidentally omit one of the three.
 */
function Page({ children, roles }: { children: ReactNode; roles?: string[] }) {
  const guarded = roles ? <RoleGuard allowedRoles={roles}>{children}</RoleGuard> : children;
  return (
    <RouteBoundary>
      <Suspense fallback={<PageSkeleton />}>{guarded}</Suspense>
    </RouteBoundary>
  );
}

// ── Role sets ────────────────────────────────────────────────────────────────
// Named rather than repeated inline: several of these sets were previously
// written out verbatim eight times, which is eight places to forget to update.

const ADMIN = ["super_admin", "admin"];
const ADMIN_MGR = ["super_admin", "admin", "manager"];
const INTERNAL = ["super_admin", "admin", "manager", "employee", "finance", "accounts", "bank"];
const FINANCE = ["super_admin", "admin", "manager", "finance", "accounts"];
const BANKING = ["super_admin", "admin", "manager", "bank"];
const PARTNER = ["partner", "super_admin", "admin"];
const CUSTOMER = ["customer", "super_admin", "admin"];
const EMPLOYEE = ["employee", "super_admin", "admin", "manager"];
const MANAGER = ["manager", "super_admin", "admin"];

export default function App() {
  return (
    <DefaultProviders>
      <BrowserRouter>
        <SkipToContent />
        <ScrollToTop />
        <Routes>
          {/* Auth — outside the layout */}
          <Route path="/auth/callback" element={<AuthCallback />} />

          {/* Login / Landing */}
          <Route path="/" element={<Index />} />
          <Route
            path="/onboarding"
            element={<Navigate to="/onboarding/customer" replace />}
          />

          {/* Authenticated app shell */}
          <Route element={<AppLayout />}>
            <Route path="/dashboard" element={<Page><Dashboard /></Page>} />

            {/* Onboarding — customers and partners only */}
            <Route
              path="/onboarding/customer"
              element={<Page roles={CUSTOMER}><CustomerOnboardingPage /></Page>}
            />
            <Route
              path="/onboarding/partner"
              element={<Page roles={PARTNER}><PartnerOnboardingPage /></Page>}
            />

            {/* Core LOS */}
            <Route
              path="/leads"
              element={<Page roles={[...INTERNAL, "partner"]}><LeadsPage /></Page>}
            />
            <Route
              path="/documents"
              element={<Page roles={INTERNAL}><DocumentsPage /></Page>}
            />
            <Route path="/users" element={<Page roles={ADMIN}><UsersPage /></Page>} />
            <Route
              path="/analytics"
              element={<Page roles={[...ADMIN_MGR, "finance", "accounts", "bank"]}><AnalyticsPage /></Page>}
            />
            <Route
              path="/kyc"
              element={<Page roles={[...ADMIN_MGR, "finance", "bank"]}><KycPage /></Page>}
            />
            <Route
              path="/bank-process"
              element={<Page roles={INTERNAL}><BankProcessPage /></Page>}
            />
            <Route
              path="/financials"
              element={<Page roles={FINANCE}><FinancialsPage /></Page>}
            />
            <Route
              path="/commissions"
              element={<Page roles={[...FINANCE, "partner", "employee"]}><CommissionsPage /></Page>}
            />
            <Route
              path="/payouts"
              element={<Page roles={[...FINANCE, "bank"]}><PayoutsPage /></Page>}
            />
            <Route
              path="/transactions"
              element={<Page roles={[...FINANCE, "bank", "customer"]}><TransactionsPage /></Page>}
            />
            <Route
              path="/ledger"
              element={<Page roles={["super_admin", "admin", "finance", "accounts"]}><LedgerPage /></Page>}
            />
            <Route
              path="/reports"
              element={<Page roles={[...FINANCE, "bank", "partner"]}><ReportsPage /></Page>}
            />

            {/* All roles */}
            <Route path="/notifications" element={<Page><NotificationsPage /></Page>} />
            <Route path="/settings" element={<Page><SettingsPage /></Page>} />

            <Route
              path="/partner-hub"
              element={<Page roles={PARTNER}><PartnerHubPage /></Page>}
            />
            <Route
              path="/my-applications"
              element={<Page roles={["customer"]}><CustomerApplicationsPage /></Page>}
            />

            {/* Finance department */}
            <Route
              path="/finance/verification"
              element={<Page roles={FINANCE}><FinanceVerificationPage /></Page>}
            />
            <Route
              path="/finance/eligibility"
              element={<Page roles={FINANCE}><FinanceEligibilityPage /></Page>}
            />
            <Route
              path="/finance/pending"
              element={<Page roles={FINANCE}><FinancePendingPage /></Page>}
            />

            {/* Banking department */}
            <Route
              path="/bank/eligible"
              element={<Page roles={BANKING}><BankEligiblePage /></Page>}
            />
            <Route
              path="/bank/approvals"
              element={<Page roles={BANKING}><BankApprovalsPage /></Page>}
            />
            <Route
              path="/bank/disbursement"
              element={<Page roles={BANKING}><BankDisbursementPage /></Page>}
            />

            {/* Partner panel */}
            <Route
              path="/partner/commissions"
              element={<Page roles={PARTNER}><PartnerCommissionsPage /></Page>}
            />
            <Route
              path="/partner/payouts"
              element={<Page roles={PARTNER}><PartnerPayoutsPage /></Page>}
            />

            {/* Customer portal */}
            <Route
              path="/customer/documents"
              element={<Page roles={CUSTOMER}><CustomerDocumentsPage /></Page>}
            />
            <Route
              path="/customer/kyc"
              element={<Page roles={CUSTOMER}><CustomerKycPage /></Page>}
            />
            <Route
              path="/customer/support"
              element={<Page roles={CUSTOMER}><CustomerSupportPage /></Page>}
            />

            {/* Employee */}
            <Route
              path="/employee/tasks"
              element={<Page roles={EMPLOYEE}><EmployeeTasksPage /></Page>}
            />
            <Route
              path="/employee/leads"
              element={<Page roles={EMPLOYEE}><EmployeeLeadsPage /></Page>}
            />
            <Route
              path="/employee/status"
              element={<Page roles={EMPLOYEE}><EmployeeStatusPage /></Page>}
            />

            {/* Manager */}
            <Route
              path="/manager/team"
              element={<Page roles={MANAGER}><ManagerTeamPage /></Page>}
            />
            <Route
              path="/manager/pipeline"
              element={<Page roles={MANAGER}><ManagerPipelinePage /></Page>}
            />
            <Route
              path="/manager/performance"
              element={<Page roles={MANAGER}><ManagerPerformancePage /></Page>}
            />

            {/* Admin */}
            <Route
              path="/admin/workflow"
              element={<Page roles={ADMIN}><AdminWorkflowPage /></Page>}
            />
            <Route
              path="/admin/assignments"
              element={<Page roles={ADMIN}><AdminAssignmentsPage /></Page>}
            />

            {/* ── Legacy aliases ────────────────────────────────────────────
                These are alternate URLs for pages that already have a
                canonical route. They were declared with their own role lists,
                and those lists had DRIFTED from the canonical ones — /insurance
                admitted `manager` but not `accounts` while /financials admitted
                both, so the same component was reachable under two different
                authorisation rules. That is the hidden-but-accessible route
                BUG-05 is about, in its most literal form.

                They are redirects now. Existing links keep resolving — which
                was the whole point of keeping them — but each page has exactly
                one guarded URL, and that guard reads the registry. */}
            <Route path="/insurance" element={<Navigate to="/financials" replace />} />
            <Route path="/banking" element={<Navigate to="/bank-process" replace />} />
            <Route path="/performance" element={<Navigate to="/manager/performance" replace />} />

            <Route path="/roles" element={<Page roles={ADMIN}><RolesPage /></Page>} />
            <Route path="/activity" element={<Page roles={ADMIN_MGR}><ActivityLogPage /></Page>} />
            <Route path="/partners" element={<Page roles={ADMIN}><PartnersPage /></Page>} />
            {/* Was a `/products` → `/financials` redirect — RC-2 in its most
                literal form (docs/RUNTIME_APPLICATION_AUDIT.md): "Products"
                has its own nav entry, icon and permission gate
                (`masters.view`), and was never the same feature as
                Financials. Built for real against `data/products.ts`. */}
            <Route path="/products" element={<Page roles={ADMIN}><ProductsPage /></Page>} />
            {/* /tasks is a genuine alias: My Tasks appears under both
                "Overview" and "Account" in the sidebar, and both should be
                the same page, not two. */}
            <Route path="/tasks" element={<Page roles={EMPLOYEE}><EmployeeTasksPage /></Page>} />
            <Route path="/profile" element={<Page><SettingsPage /></Page>} />
            <Route path="/help" element={<Page><CustomerSupportPage /></Page>} />
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </DefaultProviders>
  );
}
