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
import { readAllPages } from "@/data/client.ts";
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

/**
 * Commission earnings are of two opposite kinds, and adding them together is meaningless:
 *   lender_receivable   what a bank will pay Borofirst (money coming in)
 *   partner_payable / employee_incentive   what Borofirst owes partners and staff (money going out)
 * `calculated` and `pending_approval` both mean "waiting for approval"; cancelled and clawed-back earnings
 * are not live.
 */
export type CommissionStats = {
  /** Live earnings (not cancelled or clawed back), both kinds. */
  total: number;
  /** Waiting for approval, both kinds (the "To approve" tab). */
  pending: number;
  approved: number;
  paid: number;
  /** Money owed to partners and staff, net of GST and TDS: everything not yet paid. */
  owedNet: number;
  /** ...of which waiting for approval. */
  pendingAmount: number;
  /** ...of which approved and waiting to be paid out. */
  awaitingPayout: number;
  /** ...of which already paid out. */
  paidNet: number;
  /** What banks will pay Borofirst (gross), all live earnings. */
  fromBanksGross: number;
  /** Kept for older callers: same as owedNet. */
  netAmount: number;
  grossAmount: number;
};

export function useCommissionStats() {
  return useQuery({
    queryKey: [...COMMISSION_KEY, "stats"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<CommissionStats> => {
      const supabase = requireSupabase();
      const rows = await readAllPages<{
        status: string;
        rule_kind: string | null;
        gross_amount: number | null;
        net_amount: number | null;
      }>((a, b) => supabase.from("commission_earnings").select("status, rule_kind, gross_amount, net_amount").order("id").range(a, b));

      const live = rows.filter((r) => !["cancelled", "clawed_back"].includes(r.status));
      const owed = live.filter((r) => r.rule_kind !== "lender_receivable");
      const waiting = (r: { status: string }) => r.status === "calculated" || r.status === "pending_approval";
      const total = (list: typeof rows, f: (r: (typeof rows)[number]) => number | null) => list.reduce((acc, r) => acc + Number(f(r) ?? 0), 0);
      const unpaid = owed.filter((r) => r.status !== "paid");
      const owedNet = total(unpaid, (r) => r.net_amount);

      return {
        total: live.length,
        pending: live.filter(waiting).length,
        approved: live.filter((r) => r.status === "approved").length,
        paid: live.filter((r) => r.status === "paid").length,
        owedNet,
        pendingAmount: total(owed.filter(waiting), (r) => r.net_amount),
        awaitingPayout: total(owed.filter((r) => r.status === "approved" || r.status === "payable"), (r) => r.net_amount),
        paidNet: total(owed.filter((r) => r.status === "paid"), (r) => r.net_amount),
        fromBanksGross: total(live.filter((r) => r.rule_kind === "lender_receivable"), (r) => r.gross_amount),
        netAmount: owedNet,
        grossAmount: total(owed, (r) => r.gross_amount),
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
