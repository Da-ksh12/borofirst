/**
 * Task statistics.
 *
 * `tasks` (0028_task_and_assignment.sql) has never had a client hook — full
 * Task CRUD is genuinely not built (see `docs/CORE_FUNCTIONALITY_STATUS.md`).
 * This is deliberately narrower: a real, read-only count so dashboard tiles
 * can show the caller's actual "due today" / "completed today" numbers
 * instead of an unwired "No data yet" placeholder.
 *
 * ── Why this is two queries, not one embedded select ─────────────────────────
 * `assignments` is polymorphic (`entity_type`/`entity_id` — the same table
 * backs assignments for leads, applications and tasks), so there is no real
 * foreign key from `assignments` to `tasks` for PostgREST to embed through.
 * Attempting `tasks?select=id,assignments!inner(...)` was tried first and
 * fails with `PGRST200: Could not find a relationship between 'tasks' and
 * 'assignments'` — reproduced live before this was rewritten. Two sequential
 * queries (task ids assigned to me, then a count filtered to those ids) is
 * not a workaround for a bug; it is the only shape the schema supports.
 */
import { useQuery } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";

export type TaskStats = {
  dueToday: number;
  overdue: number;
  completedToday: number;
};

const OPEN_STATUSES = ["pending", "in_progress", "escalated"];

/** Task ids currently assigned to this employee (`assignments.entity_type = 'task'`). */
async function myTaskIds(employeeId: string): Promise<string[]> {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("assignments")
    .select("entity_id")
    .eq("entity_type", "task")
    .eq("assigned_to_employee_id", employeeId)
    .is("released_at", null);
  if (error) throw toAppError(error);
  return ((data ?? []) as Array<{ entity_id: string }>).map((r) => r.entity_id);
}

export function useTaskStats(employeeId: string | undefined) {
  return useQuery({
    queryKey: ["tasks", "stats", employeeId],
    enabled: isSupabaseConfigured && Boolean(employeeId),
    queryFn: async (): Promise<TaskStats> => {
      const supabase = requireSupabase();
      const ids = await myTaskIds(employeeId!);

      // Nothing assigned — genuinely 0, not an error, and not worth a query
      // PostgREST would answer with an empty result anyway.
      if (ids.length === 0) {
        return { dueToday: 0, overdue: 0, completedToday: 0 };
      }

      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      const todayEnd = new Date(todayStart);
      todayEnd.setDate(todayEnd.getDate() + 1);

      const [dueToday, overdue, completedToday] = await Promise.all([
        supabase
          .from("tasks")
          .select("id", { count: "exact", head: true })
          .in("id", ids)
          .is("deleted_at", null)
          .in("status", OPEN_STATUSES)
          .gte("due_at", todayStart.toISOString())
          .lt("due_at", todayEnd.toISOString()),
        supabase
          .from("tasks")
          .select("id", { count: "exact", head: true })
          .in("id", ids)
          .is("deleted_at", null)
          .in("status", OPEN_STATUSES)
          .lt("due_at", todayStart.toISOString()),
        supabase
          .from("tasks")
          .select("id", { count: "exact", head: true })
          .in("id", ids)
          .is("deleted_at", null)
          .eq("status", "completed")
          .gte("completed_at", todayStart.toISOString())
          .lt("completed_at", todayEnd.toISOString()),
      ]);

      if (dueToday.error) throw toAppError(dueToday.error);
      if (overdue.error) throw toAppError(overdue.error);
      if (completedToday.error) throw toAppError(completedToday.error);

      return {
        dueToday: dueToday.count ?? 0,
        overdue: overdue.count ?? 0,
        completedToday: completedToday.count ?? 0,
      };
    },
  });
}

/** Documents the caller personally uploaded today — `documents.uploaded_by` references `users.id`. */
export function useDocsSubmittedToday(userId: string | undefined) {
  return useQuery({
    queryKey: ["documents", "submitted-today", userId],
    enabled: isSupabaseConfigured && Boolean(userId),
    queryFn: async (): Promise<number> => {
      const supabase = requireSupabase();
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);

      const { count, error } = await supabase
        .from("documents")
        .select("id", { count: "exact", head: true })
        .eq("uploaded_by", userId!)
        .is("deleted_at", null)
        .gte("created_at", todayStart.toISOString());
      if (error) throw toAppError(error);
      return count ?? 0;
    },
  });
}
