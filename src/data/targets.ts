/**
 * Target Management — BF-BP-HRSP v1.1 §23.
 *
 * A target's actual progress is never fetched as a separate step: every RPC
 * here returns `{ target, achievement }` pairs, because `achievement` is
 * computed live in the database (see `compute_target_achievement()`,
 * 0075_performance_targets.sql) from applications/sanctions/disbursements —
 * there is no client-side aggregation to keep in sync.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { rpc } from "./client.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";
import { QK } from "@/realtime/registry.ts";

export type TargetCategory =
  | "leads" | "logins" | "sanctions" | "disbursements" | "revenue"
  | "active_partners" | "products" | "quality" | "tat";
export type TargetLevel = "corporate" | "nsm" | "rsm" | "bsm" | "branch";
export type TargetPeriodType = "monthly" | "quarterly" | "half_yearly" | "annual";
export type TargetUnit = "count" | "currency" | "percent" | "days";
export type TargetStatus = "draft" | "active" | "achieved" | "missed" | "cancelled";
export type TargetStatusBand = "no_data" | "critical" | "at_risk" | "on_track" | "achieved" | "exceeded";

export type Target = {
  id: string;
  category: TargetCategory;
  level: TargetLevel;
  org_unit_id: string | null;
  assigned_employee_id: string | null;
  product_id: string | null;
  period_type: TargetPeriodType;
  period_start: string;
  period_end: string;
  target_value: number;
  unit: TargetUnit;
  status: TargetStatus;
  parent_target_id: string | null;
  notes: string | null;
  created_by: string | null;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
};

export type TargetAchievement = {
  target_id: string;
  category: TargetCategory;
  target_value: number;
  unit: TargetUnit;
  actual_value: number | null;
  achieved_percent: number | null;
  status_band: TargetStatusBand;
  period_start: string;
  period_end: string;
};

export type TargetWithAchievement = { target: Target; achievement: TargetAchievement };

export type TargetFilters = {
  level?: TargetLevel;
  orgUnitId?: string;
  category?: TargetCategory;
  status?: TargetStatus;
};

/** `list_targets_with_achievement()` — the one call the list/dashboard needs. */
export function useTargets(filters: TargetFilters = {}) {
  return useQuery({
    queryKey: [...QK.targets, filters],
    enabled: isSupabaseConfigured,
    queryFn: () =>
      rpc<TargetWithAchievement[]>("list_targets_with_achievement", {
        p_level: filters.level ?? null,
        p_org_unit_id: filters.orgUnitId ?? null,
        p_category: filters.category ?? null,
        p_status: filters.status ?? null,
      }),
  });
}

/** A single target's live achievement — used by the detail drawer to refresh on demand. */
export function useTargetAchievement(targetId: string | undefined) {
  return useQuery({
    queryKey: [...QK.targets, "achievement", targetId],
    enabled: isSupabaseConfigured && Boolean(targetId),
    queryFn: () => rpc<TargetAchievement>("compute_target_achievement", { p_target_id: targetId }),
  });
}

export type CreateTargetInput = {
  category: TargetCategory;
  level: TargetLevel;
  periodType: TargetPeriodType;
  periodStart: string;
  periodEnd: string;
  targetValue: number;
  unit: TargetUnit;
  orgUnitId?: string | null;
  assignedEmployeeId?: string | null;
  productId?: string | null;
  notes?: string | null;
};

export function useCreateTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTargetInput) =>
      rpc<string>("create_target", {
        p_category: input.category,
        p_level: input.level,
        p_period_type: input.periodType,
        p_period_start: input.periodStart,
        p_period_end: input.periodEnd,
        p_target_value: input.targetValue,
        p_unit: input.unit,
        p_org_unit_id: input.orgUnitId ?? null,
        p_assigned_employee_id: input.assignedEmployeeId ?? null,
        p_product_id: input.productId ?? null,
        p_notes: input.notes ?? null,
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QK.targets }),
  });
}

export function useActivateTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (targetId: string) => rpc<void>("activate_target", { p_target_id: targetId }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QK.targets }),
  });
}

export function useCancelTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ targetId, reason }: { targetId: string; reason: string }) =>
      rpc<void>("cancel_target", { p_target_id: targetId, p_reason: reason }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QK.targets }),
  });
}

export function useUpdateTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { targetId: string; targetValue?: number; periodStart?: string; periodEnd?: string; notes?: string }) =>
      rpc<void>("update_target", {
        p_target_id: input.targetId,
        p_target_value: input.targetValue ?? null,
        p_period_start: input.periodStart ?? null,
        p_period_end: input.periodEnd ?? null,
        p_notes: input.notes ?? null,
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QK.targets }),
  });
}
