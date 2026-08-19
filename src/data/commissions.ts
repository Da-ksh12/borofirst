/**
 * Commission earnings.
 *
 * Replaces `api.commissions.*`. The Convex `commissions` table was flat —
 * amount, status, partner. `commission_earnings` (0013_finance_commission.sql)
 * separates gross, GST, TDS, other deductions and net, because Indian DSA
 * commission is taxed at both ends and a single "amount" cannot represent it.
 *
 * ── Scope note ───────────────────────────────────────────────────────────────
 * Phase 10 owns the commission ENGINE — rule evaluation, slab calculation,
 * clawback, invoice generation. This module deliberately does not implement any
 * of that. It reads what exists and exposes the one status transition the
 * existing screens already offered, so those screens keep working after Convex
 * is removed. When Phase 10 lands, `approve` here should be replaced by
 * whatever RPC that phase builds, exactly as the Credit and Legal screens call
 * `record_credit_decision()` and `decide_legal()` rather than updating rows.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";

export const COMMISSION_KEY = ["commissions"] as const;

export type CommissionEarning = {
  id: string;
  application_id: string | null;
  partner_id: string | null;
  employee_id: string | null;
  rule_kind: string | null;
  base_amount: number | null;
  rate_applied: number | null;
  gross_amount: number | null;
  gst_amount: number | null;
  tds_amount: number | null;
  other_deductions: number | null;
  net_amount: number | null;
  status: string;
  period: string | null;
  approved_at: string | null;
  created_at: string;
  application_number: string | null;
  partner_name: string | null;
};

type Raw = Omit<CommissionEarning, "application_number" | "partner_name"> & {
  applications: { application_number: string } | null;
  partners: { full_name: string | null; business_name: string | null } | null;
};

const SELECT = `
  id, application_id, partner_id, employee_id, rule_kind,
  base_amount, rate_applied, gross_amount, gst_amount, tds_amount,
  other_deductions, net_amount, status, period, approved_at, created_at,
  applications ( application_number ),
  partners ( full_name, business_name )
`;

function map(r: Raw): CommissionEarning {
  const { applications, partners, ...rest } = r;
  return {
    ...rest,
    application_number: applications?.application_number ?? null,
    partner_name: partners?.business_name ?? partners?.full_name ?? null,
  };
}

/**
 * Commission earnings visible to the caller.
 *
 * There is no `mine` variant. `commission_earnings` carries RLS: a partner sees
 * their own rows and their sub-partners', an employee sees theirs, Finance sees
 * the company's. The same query returns different rows per caller — which is
 * why the Convex split into `getAllCommissions` / `getMyCommissions` is not
 * reproduced here. Two functions differing only by a filter the database
 * already applies is two places to get it wrong.
 */
export function useCommissions(status?: string, limit = 200) {
  return useQuery({
    queryKey: [...COMMISSION_KEY, "list", status ?? "all", limit],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<CommissionEarning[]> => {
      const supabase = requireSupabase();
      let q = supabase
        .from("commission_earnings")
        .select(SELECT)
        .order("created_at", { ascending: false })
        .limit(limit);

      if (status && status !== "All") q = q.eq("status", status);

      const { data, error } = await q;
      if (error) throw toAppError(error);
      return ((data ?? []) as unknown as Raw[]).map(map);
    },
  });
}

export type CommissionStats = {
  total: number;
  pending: number;
  approved: number;
  paid: number;
  grossAmount: number;
  netAmount: number;
  pendingAmount: number;
};

export function useCommissionStats() {
  return useQuery({
    queryKey: [...COMMISSION_KEY, "stats"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<CommissionStats> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("commission_earnings")
        .select("status, gross_amount, net_amount");
      if (error) throw toAppError(error);

      const rows = (data ?? []) as Array<{
        status: string;
        gross_amount: number | null;
        net_amount: number | null;
      }>;

      const sum = (f: (r: (typeof rows)[number]) => number | null) =>
        rows.reduce((acc, r) => acc + (f(r) ?? 0), 0);

      return {
        total: rows.length,
        pending: rows.filter((r) => r.status === "pending_approval").length,
        approved: rows.filter((r) => r.status === "approved").length,
        paid: rows.filter((r) => r.status === "paid").length,
        grossAmount: sum((r) => r.gross_amount),
        netAmount: sum((r) => r.net_amount),
        pendingAmount: rows
          .filter((r) => r.status === "pending_approval")
          .reduce((a, r) => a + (r.net_amount ?? 0), 0),
      };
    },
  });
}

export function useUpdateCommissionStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const supabase = requireSupabase();
      const patch: Record<string, unknown> = { status };
      if (status === "approved") patch.approved_at = new Date().toISOString();

      const { error } = await supabase
        .from("commission_earnings")
        .update(patch)
        .eq("id", id);
      if (error) throw toAppError(error);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: COMMISSION_KEY });
    },
  });
}
