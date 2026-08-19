/**
 * Cross-domain "needs attention" counts for the Super Admin dashboard —
 * things genuinely blocked on a human decision, not just recent activity.
 * Partner approvals already have a real count (`usePartnerStats`,
 * data/partners.ts); this adds the other two the dashboard brief asked for.
 */
import { useQuery } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";

/** Leads with no owner are only "stuck" while still open — a closed/lost/
 *  rejected/disbursed lead with no owner is just finished, not neglected. */
const LEAD_TERMINAL_STATUSES = ["closed", "lost", "rejected", "disbursed"];

/** Mirrors tasks.ts's OPEN_STATUSES — the tasks_status CHECK constraint (0028). */
const OPEN_TASK_STATUSES = ["open", "in_progress", "blocked"];

export type AttentionSummary = {
  unassignedLeads: number;
  overdueTasks: number;
};

export function useAttentionSummary() {
  return useQuery({
    queryKey: ["dashboard", "attention"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<AttentionSummary> => {
      const supabase = requireSupabase();

      const [unassigned, overdue] = await Promise.all([
        supabase
          .from("leads")
          .select("id", { count: "exact", head: true })
          .is("deleted_at", null)
          .is("assigned_to_id", null)
          .not("status", "in", `(${LEAD_TERMINAL_STATUSES.join(",")})`),
        supabase
          .from("tasks")
          .select("id", { count: "exact", head: true })
          .is("deleted_at", null)
          .in("status", OPEN_TASK_STATUSES)
          .lt("due_at", new Date().toISOString()),
      ]);

      if (unassigned.error) throw toAppError(unassigned.error);
      if (overdue.error) throw toAppError(overdue.error);

      return {
        unassignedLeads: unassigned.count ?? 0,
        overdueTasks: overdue.count ?? 0,
      };
    },
  });
}
