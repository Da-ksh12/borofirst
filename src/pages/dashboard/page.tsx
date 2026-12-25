import { Navigate } from "react-router-dom";
import { useIam } from "@/hooks/use-iam.ts";
import { primaryRole } from "@/lib/current-user.ts";
import { PageSkeleton } from "@/components/ui/skeleton.tsx";
import type { Role } from "@/lib/nav.ts";

// Role-specific shells
import SuperAdminDashboard from "./shells/SuperAdminDashboard.tsx";
import AdminDashboard from "./shells/AdminDashboard.tsx";
import ManagerDashboard from "./shells/ManagerDashboard.tsx";
import EmployeeDashboard from "./shells/EmployeeDashboard.tsx";
import FinanceDashboard from "./shells/FinanceDashboard.tsx";
import AccountsDashboard from "./shells/AccountsDashboard.tsx";
import BankDashboard from "./shells/BankDashboard.tsx";
import PartnerDashboard from "./shells/PartnerDashboard.tsx";
import CustomerDashboard from "./shells/CustomerDashboard.tsx";

const ROLE_SHELL: Record<Role, React.ComponentType> = {
  super_admin: SuperAdminDashboard,
  admin:       AdminDashboard,
  manager:     ManagerDashboard,
  employee:    EmployeeDashboard,
  finance:     FinanceDashboard,
  accounts:    AccountsDashboard,
  bank:        BankDashboard,
  partner:     PartnerDashboard,
  customer:    CustomerDashboard,
};

export default function Dashboard() {
  const { context, isLoading } = useIam();

  if (isLoading) return <PageSkeleton />;

  // `primaryRole` picks the highest-authority role held, rather than reading a
  // single `user.role` field. Borofirst users hold many roles (54 seeded across
  // 818 mappings), so taking the first would show a Head of Credit the
  // Employee dashboard.
  // A partner applicant has no operating portal yet — their one job is the
  // application, so the dashboard sends them there.
  if (context?.roles.some((r) => r.code === "partner_applicant")) {
    return <Navigate to="/onboarding/application" replace />;
  }

  const role = primaryRole(context) as Role;
  const Shell = ROLE_SHELL[role] ?? CustomerDashboard;
  return <Shell />;
}
