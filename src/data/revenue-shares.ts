/**
 * Hierarchy Revenue-Sharing — BF-BP-HRSP v1.1.
 *
 * Distinct from `data/commissions.ts`: that file is what Borofirst pays a
 * partner/employee per disbursement. This is the internal split of money
 * Borofirst has already received (`commission_earnings.rule_kind =
 * 'lender_receivable'`) across the MD&CEO → NSM → RSM → BSM chain that
 * sourced it. See 0074_hierarchy_revenue_sharing.sql for the engine.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { rpc } from "./client.ts";
import { toAppError } from "@/lib/errors.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";
import { QK } from "@/realtime/registry.ts";

export type RevenueShareRole = "md_ceo" | "nsm" | "rsm" | "bsm";
export type RevenueShareStatus = "eligible" | "on_hold" | "paid" | "clawed_back";

export type MatrixLine = {
  role_code: RevenueShareRole;
  share_percent: number;
  matrix_version_id: string;
  effective_from: string;
};

/** `get_active_revenue_share_matrix()` — the currently-approved split. */
export function useActiveRevenueShareMatrix(enabled = true) {
  return useQuery({
    queryKey: [...QK.revenueShares, "matrix"],
    enabled: isSupabaseConfigured && enabled,
    queryFn: () => rpc<MatrixLine[]>("get_active_revenue_share_matrix"),
  });
}

export type RevenueShareDistribution = {
  id: string;
  application_id: string;
  application_number: string | null;
  customer_name: string | null;
  org_unit_id: string | null;
  org_unit_name: string | null;
  role_code: RevenueShareRole;
  beneficiary_employee_id: string | null;
  beneficiary_name: string | null;
  share_percent: number;
  base_amount: number;
  share_amount: number;
  status: RevenueShareStatus;
  hold_reason: string | null;
  created_at: string;
  paid_at: string | null;
};

type DistributionRow = {
  id: string;
  application_id: string;
  org_unit_id: string | null;
  role_code: RevenueShareRole;
  beneficiary_employee_id: string | null;
  share_percent: number;
  base_amount: number;
  share_amount: number;
  status: RevenueShareStatus;
  hold_reason: string | null;
  created_at: string;
  paid_at: string | null;
  applications: { application_number: string; customers: { first_name: string; last_name: string | null } | null } | null;
  org_units: { name: string } | null;
  employees: { users: { full_name: string } | null } | null;
};

const SELECT = `
  id, application_id, org_unit_id, role_code, beneficiary_employee_id,
  share_percent, base_amount, share_amount, status, hold_reason, created_at, paid_at,
  applications ( application_number, customers ( first_name, last_name ) ),
  org_units ( name ),
  employees:beneficiary_employee_id ( users!employees_user_id_fkey ( full_name ) )
`;

/** Distributions visible to the caller — RLS already scopes this to "their own" unless they hold `revenue_shares.view`. */
export function useRevenueShareDistributions(status?: RevenueShareStatus) {
  return useQuery({
    queryKey: [...QK.revenueShares, "distributions", status ?? "all"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<RevenueShareDistribution[]> => {
      const supabase = requireSupabase();
      let q = supabase.from("revenue_share_distributions").select(SELECT)
        .order("created_at", { ascending: false }).limit(300);
      if (status) q = q.eq("status", status);
      const { data, error } = await q;
      if (error) throw toAppError(error);
      return ((data ?? []) as unknown as DistributionRow[]).map((r) => ({
        id: r.id,
        application_id: r.application_id,
        application_number: r.applications?.application_number ?? null,
        customer_name: r.applications?.customers
          ? [r.applications.customers.first_name, r.applications.customers.last_name].filter(Boolean).join(" ")
          : null,
        org_unit_id: r.org_unit_id,
        org_unit_name: r.org_units?.name ?? null,
        role_code: r.role_code,
        beneficiary_employee_id: r.beneficiary_employee_id,
        beneficiary_name: r.employees?.users?.full_name ?? null,
        share_percent: r.share_percent,
        base_amount: r.base_amount,
        share_amount: r.share_amount,
        status: r.status,
        hold_reason: r.hold_reason,
        created_at: r.created_at,
        paid_at: r.paid_at,
      }));
    },
  });
}

export function useMarkRevenueSharePaid() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ distributionId, notes }: { distributionId: string; notes?: string }) =>
      rpc<{ status: string }>("mark_revenue_share_paid", { p_distribution_id: distributionId, p_notes: notes ?? null }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QK.revenueShares }),
  });
}

export function useHoldRevenueShare() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ distributionId, reason }: { distributionId: string; reason: string }) =>
      rpc<{ status: string }>("hold_revenue_share", { p_distribution_id: distributionId, p_reason: reason }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QK.revenueShares }),
  });
}

/** Admin-only: replace the active matrix. Percentages must total exactly 100. */
export function useSetRevenueShareMatrix() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (lines: { role_code: RevenueShareRole; share_percent: number }[]) =>
      rpc<string>("set_revenue_share_matrix", { p_lines: lines, p_notes: null }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QK.revenueShares }),
  });
}
