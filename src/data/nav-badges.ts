/**
 * Sidebar work-count badges — real numbers, only for the entries a person can
 * actually reach, so a query never runs for a role that has no such menu item.
 *
 * Query keys match the dashboards' own hooks, so opening a dashboard after the
 * sidebar has loaded (or the other way round) reuses the cached result.
 */
import { useQuery } from "@tanstack/react-query";
import { rpc } from "./client.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";

type OnboardingDash = { in_verification: number; pending_reviews: number; pending_agreements: number };
type HrDash = { requests_open: number; selections_pending: number };

export function useNavBadges(paths: ReadonlySet<string>): Record<string, number> {
  const onboarding = useQuery({
    queryKey: ["onboarding", "dashboard"],
    enabled: isSupabaseConfigured && paths.has("/team/partner-onboarding"),
    queryFn: () => rpc<OnboardingDash>("onboarding_dashboard"),
    staleTime: 60_000,
  });
  const hr = useQuery({
    queryKey: ["hr-recruitment", "dashboard"],
    enabled: isSupabaseConfigured && paths.has("/hr/recruitment"),
    queryFn: () => rpc<HrDash>("hr_dashboard"),
    staleTime: 60_000,
  });
  const unassigned = useQuery({
    queryKey: ["dashboard", "unassigned-leads"],
    enabled: isSupabaseConfigured && paths.has("/leads"),
    staleTime: 60_000,
    queryFn: async (): Promise<number> => {
      const { count, error } = await requireSupabase()
        .from("leads")
        .select("id", { count: "exact", head: true })
        .is("deleted_at", null)
        .is("assigned_to_id", null)
        .not("status", "in", "(closed,lost,rejected,disbursed)");
      if (error) throw toAppError(error);
      return count ?? 0;
    },
  });

  const out: Record<string, number> = {};
  const o = onboarding.data;
  if (o) out["/team/partner-onboarding"] = o.in_verification + o.pending_reviews + o.pending_agreements;
  const h = hr.data;
  if (h) out["/hr/recruitment"] = h.requests_open + h.selections_pending;
  if (typeof unassigned.data === "number") out["/leads"] = unassigned.data;
  return out;
}
