/**
 * Real time-series for the dashboards. Nothing here is estimated: every point
 * is a count or a sum over rows the caller's own row-level security lets them
 * read, bucketed on the client.
 */
import { useQuery } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";
import { readAllPages } from "@/data/client.ts";

const DAY = 86_400_000;

export type CreatedTrend = {
  /** Oldest → newest, one count per week. */
  weekly: number[];
  /** Last 4 weeks. */
  recent: number;
  /** The 4 weeks before that. */
  previous: number;
  /** Percent change recent vs previous; null when previous is 0 (no base to compare). */
  changePct: number | null;
};

/** Weekly creation counts for the last 8 weeks. */
export function useCreatedTrend(table: "leads" | "applications") {
  return useQuery({
    queryKey: ["trend", table, "created-8w"],
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<CreatedTrend> => {
      const since = new Date(Date.now() - 56 * DAY).toISOString();
      const data = await readAllPages<{ created_at: string }>((a, b) => requireSupabase()
        .from(table)
        .select("created_at")
        .is("deleted_at", null)
        .gte("created_at", since)
        .order("id").range(a, b));
      const weekly = Array.from({ length: 8 }, () => 0);
      const now = Date.now();
      for (const r of (data ?? []) as Array<{ created_at: string }>) {
        const age = Math.floor((now - new Date(r.created_at).getTime()) / (7 * DAY));
        if (age >= 0 && age < 8) weekly[7 - age] += 1;
      }
      const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
      const recent = sum(weekly.slice(4));
      const previous = sum(weekly.slice(0, 4));
      return { weekly, recent, previous, changePct: previous > 0 ? ((recent - previous) / previous) * 100 : null };
    },
  });
}

export type MonthlyPoint = { key: string; label: string; amount: number };

/** Disbursed amount per calendar month, last 6 months (current month included). */
export function useMonthlyDisbursements() {
  return useQuery({
    queryKey: ["trend", "disbursements", "6m"],
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<MonthlyPoint[]> => {
      const now = new Date();
      const start = new Date(now.getFullYear(), now.getMonth() - 5, 1);
      const data = await readAllPages<{ amount: number | string; disbursed_on: string }>((a, b) => requireSupabase()
        .from("disbursements")
        .select("amount,disbursed_on")
        .gte("disbursed_on", start.toISOString().slice(0, 10))
        .order("id").range(a, b));
      const pts: MonthlyPoint[] = Array.from({ length: 6 }, (_, i) => {
        const d = new Date(start.getFullYear(), start.getMonth() + i, 1);
        return {
          key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
          label: d.toLocaleDateString("en-IN", { month: "short" }),
          amount: 0,
        };
      });
      const idx = new Map(pts.map((p, i) => [p.key, i]));
      for (const r of (data ?? []) as Array<{ amount: number | string; disbursed_on: string }>) {
        const i = idx.get(r.disbursed_on.slice(0, 7));
        if (i !== undefined) pts[i].amount += Number(r.amount) || 0;
      }
      return pts;
    },
  });
}
