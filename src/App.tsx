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
import { NativeAndroidBridge } from "./components/NativeAndroidBridge.tsx";
import { PersonalPortal } from "./components/PersonalPortal.tsx";

// ── Eager: the shell and public entry ────────────────────────────────────────
// On the critical path for every visit; lazying them would only add a round
// trip.
import Index from "./pages/Index.tsx";
import ApplyPage from "./pages/apply/page.tsx";
import PartnerRegisterPage from "./pages/partner/register/page.tsx";
import LegalPage from "./pages/legal/page.tsx";
import GrievanceRedressalPage from "./pages/legal/grievance/page.tsx";
import AppLayout from "./pages/AppLayout.tsx";
import AuthCallback from "./pages/auth/Callback.tsx";
import NotFound from "./pages/NotFound.tsx";

// ── Lazy: everything behind auth ─────────────────────────────────────────────
import { SCREENS } from "@/screens/index.ts";
const Dashboard = lazy(() => import("./pages/dashboard/page.tsx"));
const LeadsPage = lazy(() => import("./pages/leads/page.tsx"));
const ApplicationsPage = lazy(() => import("./pages/applications/page.tsx"));
const DocumentsPage = lazy(() => import("./pages/documents/page.tsx"));
const CustomerOnboardingPage = lazy(() => import("./pages/onboarding/customer/page.tsx"));
const PartnerOnboardingPage = lazy(() => import("./pages/onboarding/partner/page.tsx"));

const CreditPage = lazy(() => import("./pages/credit/page.tsx"));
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
const NewApplicationPage = lazy(() => import("./pages/applications/new/page.tsx"));
const EmployeeStatusPage = lazy(() => import("./pages/employee/status/page.tsx"));
const ManagerTeamPage = lazy(() => import("./pages/manager/team/page.tsx"));
const ManagerPipelinePage = lazy(() => import("./pages/manager/pipeline/page.tsx"));
const ManagerPerformancePage = lazy(() => import("./pages/manager/performance/page.tsx"));
const AdminWorkflowPage = lazy(() => import("./pages/admin/workflow/page.tsx"));
const AdminAssignmentsPage = lazy(() => import("./pages/admin/assignments/page.tsx"));

const UsersPage = lazy(() => import("./pages/users/page.tsx"));
const AnalyticsPage = lazy(() => import("./pages/analytics/page.tsx"));
const PartnersPage = lazy(() => import("./pages/partners/page.tsx"));
const NewPartnerPage = lazy(() => import("./pages/partners/new/page.tsx"));
const ProductsPage = lazy(() => import("./pages/products/page.tsx"));
const NewProductPage = lazy(() => import("./pages/products/new/page.tsx"));
const ProductPage = lazy(() => import("./pages/products/detail/page.tsx"));
const InvoicesPage = lazy(() => import("./pages/invoices/page.tsx"));
const NewInvoicePage = lazy(() => import("./pages/invoices/new/page.tsx"));
const InvoicePage = lazy(() => import("./pages/invoices/detail/page.tsx"));
const ScreenHost = lazy(() => import("./screens/ScreenHost.tsx"));
const SetupReadinessPage = lazy(() => import("./pages/setup/page.tsx"));
const EmployeeMasterPage = lazy(() => import("./pages/employees/page.tsx"));
const EmployeeProfilePage = lazy(() => import("./pages/employees/detail/page.tsx"));
const LendersPage = lazy(() => import("./pages/lenders/page.tsx"));
const LenderProfilePage = lazy(() => import("./pages/lenders/detail/page.tsx"));
const BankContactsPage = lazy(() => import("./pages/lenders/contacts/page.tsx"));
const PolicyMatrixPage = lazy(() => import("./pages/lenders/policies/page.tsx"));
const RolesPage = lazy(() => import("./pages/roles/page.tsx"));
const BranchesPage = lazy(() => import("./pages/branches/page.tsx"));
const TargetsPage = lazy(() => import("./pages/targets/page.tsx"));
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
const ProfilePage = lazy(() => import("./pages/profile/page.tsx"));
const PartnerHubPage = lazy(() => import("./pages/partner-hub/page.tsx"));
const MyApplicationPage = lazy(() => import("./pages/onboarding/application/page.tsx"));
const RecruitmentPage = lazy(() => import("./pages/hr/recruitment/page.tsx"));
const PartnerOnboardingQueuePage = lazy(() => import("./pages/team/partner-onboarding/page.tsx"));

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
        <NativeAndroidBridge />
        <Routes>
          {/* Auth — outside the layout */}
          <Route path="/auth/callback" element={<AuthCallback />} />

          {/* Login / Landing */}
          <Route path="/" element={<Index />} />
          {/* Every "Apply Now" CTA across the landing page still points at
              /onboarding — redirecting it to /apply (rather than editing
              every call site) fixes all of them at once: an anonymous
              visitor gets the signup step /onboarding/customer itself
              requires but never offered. */}
          <Route
            path="/onboarding"
            element={<Navigate to="/apply" replace />}
          />
          <Route path="/apply" element={<ApplyPage />} />
          <Route path="/partner/register" element={<PartnerRegisterPage />} />
          <Route path="/legal/grievance" element={<GrievanceRedressalPage />} />
          <Route path="/legal/:slug" element={<LegalPage />} />

          {/* Authenticated app shell */}
          <Route element={<AppLayout />}>
            <Route path="/dashboard" element={<Page><Dashboard /></Page>} />

            {/* Onboarding — customers and partners only */}
            <Route
              path="/onboarding/customer"
              element={<Page roles={CUSTOMER}><PersonalPortal roles={["customer"]} fallback="/dashboard"><CustomerOnboardingPage /></PersonalPortal></Page>}
            />
            <Route
              path="/onboarding/application"
              element={<Page roles={["partner_applicant", "admin", "super_admin"]}><PersonalPortal roles={["partner_applicant"]} fallback="/team/partner-onboarding"><MyApplicationPage /></PersonalPortal></Page>}
            />
            <Route
              path="/team/partner-onboarding"
              element={<Page roles={[...ADMIN, "md", "ceo", "nsm", "zsm", "rsm", "bsm", "branch_manager", "verification_executive", "head_sales"]}><PartnerOnboardingQueuePage /></Page>}
            />
            <Route
              path="/hr/recruitment"
              element={<Page roles={[...ADMIN, "md", "ceo", "nsm", "zsm", "rsm", "bsm", "branch_manager", "hr_manager", "hr_executive", "head_hr"]}><RecruitmentPage /></Page>}
            />
            <Route
              path="/onboarding/partner"
              element={<Page roles={PARTNER}><PersonalPortal roles={["partner"]} fallback="/team/partner-onboarding"><PartnerOnboardingPage /></PersonalPortal></Page>}
            />

            {/* Core LOS */}
            <Route
              path="/leads"
              element={<Page roles={[...INTERNAL, "partner"]}><LeadsPage /></Page>}
            />
            <Route
              path="/applications"
              element={<Page roles={INTERNAL}><ApplicationsPage /></Page>}
            />
            <Route path="/applications/new" element={<Page roles={INTERNAL}><NewApplicationPage /></Page>} />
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
              path="/credit"
              element={<Page roles={INTERNAL}><CreditPage /></Page>}
            />
            <Route
              path="/bank-process"
              element={<Page roles={INTERNAL}><BankProcessPage /></Page>}
            />
            <Route
              path="/targets"
              element={<Page roles={INTERNAL}><TargetsPage /></Page>}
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
              element={<Page roles={PARTNER}><PersonalPortal roles={["partner"]} fallback="/dashboard"><PartnerHubPage /></PersonalPortal></Page>}
            />
            <Route
              path="/my-applications"
              element={<Page roles={["customer"]}><PersonalPortal roles={["customer"]} fallback="/dashboard"><CustomerApplicationsPage /></PersonalPortal></Page>}
            />

            {/* These three were filed under "Finance department" during the
                Stabilization Sprint's route-registry pass, but all three
                render nothing but `credit_queue()`/`credit_dashboard()` —
                two of the three literally titled themselves "Credit
                department" in their own subtitle. That was a placeholder
                categorization for orphan routes that predated a real Credit
                workbench, not a deliberate second feature. Now that /credit
                exists as the canonical page, these become aliases into it —
                same pattern as the "Legacy aliases" below. */}
            <Route path="/finance/verification" element={<Navigate to="/credit" replace />} />
            <Route path="/finance/eligibility" element={<Navigate to="/credit" replace />} />
            <Route path="/finance/pending" element={<Navigate to="/credit" replace />} />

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
              element={<Page roles={PARTNER}><PersonalPortal roles={["partner"]} fallback="/dashboard"><PartnerCommissionsPage /></PersonalPortal></Page>}
            />
            <Route
              path="/partner/payouts"
              element={<Page roles={PARTNER}><PersonalPortal roles={["partner"]} fallback="/dashboard"><PartnerPayoutsPage /></PersonalPortal></Page>}
            />

            {/* Customer portal */}
            <Route
              path="/customer/documents"
              element={<Page roles={CUSTOMER}><PersonalPortal roles={["customer"]} fallback="/dashboard"><CustomerDocumentsPage /></PersonalPortal></Page>}
            />
            <Route
              path="/customer/kyc"
              element={<Page roles={CUSTOMER}><PersonalPortal roles={["customer"]} fallback="/dashboard"><CustomerKycPage /></PersonalPortal></Page>}
            />
            <Route
              path="/customer/support"
              element={<Page roles={CUSTOMER}><PersonalPortal roles={["customer"]} fallback="/dashboard"><CustomerSupportPage /></PersonalPortal></Page>}
            />

            {/* Employee */}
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
            <Route path="/branches" element={<Page roles={ADMIN}><BranchesPage /></Page>} />
            <Route path="/activity" element={<Page roles={ADMIN_MGR}><ActivityLogPage /></Page>} />
            <Route path="/partners" element={<Page roles={ADMIN}><PartnersPage /></Page>} />
            <Route path="/partners/new" element={<Page roles={ADMIN}><NewPartnerPage /></Page>} />
            {/* Was a `/products` → `/financials` redirect — RC-2 in its most
                literal form (docs/RUNTIME_APPLICATION_AUDIT.md): "Products"
                has its own nav entry, icon and permission gate
                (`masters.view`), and was never the same feature as
                Financials. Built for real against `data/products.ts`. */}
            <Route path="/products" element={<Page roles={INTERNAL}><ProductsPage /></Page>} />
            <Route path="/products/new" element={<Page roles={INTERNAL}><NewProductPage /></Page>} />
            <Route path="/products/:id" element={<Page roles={INTERNAL}><ProductPage /></Page>} />
            {/* Invoices Borofirst raises on banks for commission. */}
            <Route path="/invoices" element={<Page roles={FINANCE}><InvoicesPage /></Page>} />
            <Route path="/invoices/new" element={<Page roles={FINANCE}><NewInvoicePage /></Page>} />
            <Route path="/invoices/:id" element={<Page roles={FINANCE}><InvoicePage /></Page>} />
            {/* Screens declared in src/screens — one list drives their routes, menu entries and guard. */}
            {SCREENS.map((s) => (
              <Route key={s.id} path={s.path} element={<Page roles={INTERNAL}><ScreenHost id={s.id} /></Page>} />
            ))}
            <Route path="/setup" element={<Page roles={ADMIN}><SetupReadinessPage /></Page>} />
            {/* Employee Master — the people record HR owns; /users stays the account screen. */}
            <Route path="/employees" element={<Page roles={ADMIN_MGR}><EmployeeMasterPage /></Page>} />
            <Route path="/employees/:id" element={<Page roles={ADMIN_MGR}><EmployeeProfilePage /></Page>} />
            {/* Banks & Lenders — Bank Master, Bank Employee Master, Policy Matrix, and a lender's own profile page. */}
            <Route path="/lenders" element={<Page roles={BANKING}><LendersPage /></Page>} />
            <Route path="/lenders/contacts" element={<Page roles={BANKING}><BankContactsPage /></Page>} />
            <Route path="/lenders/policies" element={<Page roles={BANKING}><PolicyMatrixPage /></Page>} />
            <Route path="/lenders/:id" element={<Page roles={BANKING}><LenderProfilePage /></Page>} />
            {/* /tasks is the one canonical, registry-backed URL for this page
                — it used to also be reachable, unregistered, at
                /employee/tasks, which is exactly the hidden-but-accessible
                pattern this file's own registry check exists to catch (and
                did, the moment that second route lost its own registry
                entry). /employee/tasks is now a redirect, same as the
                "Legacy aliases" above, so EmployeeDashboard's existing links
                to it keep resolving. */}
            <Route path="/tasks" element={<Page roles={EMPLOYEE}><EmployeeTasksPage /></Page>} />
            <Route path="/employee/tasks" element={<Navigate to="/tasks" replace />} />
            <Route path="/profile" element={<Page><ProfilePage /></Page>} />
            <Route path="/help" element={<Page><CustomerSupportPage /></Page>} />
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </DefaultProviders>
  );
}
