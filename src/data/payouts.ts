/**
 * Payouts.
 *
 * Replaces `api.payouts.*`. As with commissions, Phase 10 owns the payout
 * ENGINE — batching, approval ladder, bank-file generation, UTR reconciliation.
 * This module reads what exists and exposes the one status transition the
 * current screens offer, so they survive Convex removal.
 *
 * `payouts` and `commission_earnings` are separate for a real reason: a payout
 * settles MANY earnings in one transfer (`payout_items` is the join), and it
 * carries the payment instrument — method, UTR, paid date, failure reason —
 * which does not belong on an individual earning.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";

export const PAYOUT_KEY = ["payouts"] as const;

export type Payout = {
  id: string;
  payout_number: string;
  beneficiary_type: string;
  partner_id: string | null;
  employee_id: string | null;
  period: string | null;
  gross_amount: number | null;
  gst_amount: number | null;
  tds_amount: number | null;
  other_deductions: number | null;
  net_amount: number | null;
  status: string;
  payment_method: string | null;
  paid_on: string | null;
  utr_reference: string | null;
  failure_reason: string | null;
  approved_at: string | null;
  created_at: string;
  partner_name: string | null;
};

type Raw = Omit<Payout, "partner_name"> & {
  partners: { full_name: string | null; business_name: string | null } | null;
};

const SELECT = `
  id, payout_number, beneficiary_type, partner_id, employee_id, period,
  gross_amount, gst_amount, tds_amount, other_deductions, net_amount,
  status, payment_method, paid_on, utr_reference, failure_reason,
  approved_at, created_at,
  partners ( full_name, business_name )
`;

function map(r: Raw): Payout {
  const { partners, ...rest } = r;
  return {
    ...rest,
    partner_name: partners?.business_name ?? partners?.full_name ?? null,
  };
}

/** RLS scopes the result — see the note in `commissions.ts`. */
export function usePayouts(status?: string, limit = 200) {
  return useQuery({
    queryKey: [...PAYOUT_KEY, "list", status ?? "all", limit],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<Payout[]> => {
      const supabase = requireSupabase();
      let q = supabase
        .from("payouts")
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

export type PayoutStats = {
  total: number;
  pending: number;
  approved: number;
  paid: number;
  failed: number;
  netAmount: number;
  pendingAmount: number;
  paidAmount: number;
};

export function usePayoutStats() {
  return useQuery({
    queryKey: [...PAYOUT_KEY, "stats"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<PayoutStats> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("payouts")
        .select("status, net_amount");
      if (error) throw toAppError(error);

      const rows = (data ?? []) as Array<{
        status: string;
        net_amount: number | null;
      }>;
      const sumWhere = (pred: (s: string) => boolean) =>
        rows.filter((r) => pred(r.status)).reduce((a, r) => a + (r.net_amount ?? 0), 0);

      return {
        total: rows.length,
        pending: rows.filter((r) => r.status === "pending_approval").length,
        approved: rows.filter((r) => r.status === "approved").length,
        paid: rows.filter((r) => r.status === "completed").length,
        failed: rows.filter((r) => r.status === "failed").length,
        netAmount: rows.reduce((a, r) => a + (r.net_amount ?? 0), 0),
        pendingAmount: sumWhere((s) => s === "pending_approval" || s === "approved"),
        paidAmount: sumWhere((s) => s === "completed"),
      };
    },
  });
}

export function useUpdatePayoutStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      status,
      utr,
      failureReason,
    }: {
      id: string;
      status: string;
      utr?: string;
      failureReason?: string;
    }) => {
      const supabase = requireSupabase();
      const patch: Record<string, unknown> = { status };

      if (status === "approved") patch.approved_at = new Date().toISOString();
      if (status === "completed") {
        patch.paid_on = new Date().toISOString().slice(0, 10);
        if (utr) patch.utr_reference = utr;
      }
      if (status === "failed" && failureReason) patch.failure_reason = failureReason;

      const { error } = await supabase.from("payouts").update(patch).eq("id", id);
      if (error) throw toAppError(error);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: PAYOUT_KEY });
    },
  });
}
