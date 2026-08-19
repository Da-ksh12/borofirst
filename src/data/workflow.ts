/**
 * Workflow engine — configured definitions and running instances.
 *
 * There is no "workflow designer" backend (no stage-editor RPC, no drag-drop
 * persistence) — only `workflow_definitions`/`workflow_stages` (configured by
 * migration, Tier 1 reference data) and `workflow_instances` (runtime
 * progression via `start_workflow`/`advance_workflow`, migration 0026). This
 * module reads what's real: the configured workflows and their live
 * instances. Inventing a rule-editor UI with nothing behind it would be
 * exactly the "fully-designed empty state with zero backing query" pattern
 * this pass exists to remove. See docs/RUNTIME_APPLICATION_AUDIT.md RC-4.
 */
import { useQuery } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { isSupabaseConfigured } from "@/lib/env.ts";

export type WorkflowStage = {
  id: string;
  code: string;
  name: string;
  sequence: number;
  is_initial: boolean;
  is_terminal: boolean;
  is_parallel: boolean;
};

export type WorkflowDefinition = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  entity_type: string;
  version: number;
  is_active: boolean;
  stages: WorkflowStage[];
};

export function useWorkflowDefinitions() {
  return useQuery({
    queryKey: ["workflow", "definitions"],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<WorkflowDefinition[]> => {
      const supabase = requireSupabase();
      const { data, error } = await supabase
        .from("workflow_definitions")
        .select(
          "id,code,name,description,entity_type,version,is_active," +
            "workflow_stages(id,code,name,sequence,is_initial,is_terminal,is_parallel)",
        )
        .eq("is_current", true)
        .order("name");
      if (error) throw toAppError(error);
      return ((data ?? []) as unknown as Array<WorkflowDefinition & { workflow_stages: WorkflowStage[] }>).map((d) => ({
        ...d,
        stages: (d.workflow_stages ?? []).sort((a, b) => a.sequence - b.sequence),
      }));
    },
  });
}

export type WorkflowInstanceRow = {
  id: string;
  entity_type: string;
  entity_id: string;
  status: string;
  started_at: string;
  completed_at: string | null;
  workflow_name: string;
  current_stage_name: string | null;
};

export function useWorkflowInstances(status?: string, limit = 200) {
  return useQuery({
    queryKey: ["workflow", "instances", status ?? null, limit],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<WorkflowInstanceRow[]> => {
      const supabase = requireSupabase();
      let q = supabase
        .from("workflow_instances")
        .select(
          "id,entity_type,entity_id,status,started_at,completed_at," +
            "workflow_definitions(name),workflow_stages(name)",
        )
        .order("started_at", { ascending: false })
        .limit(limit);
      if (status && status !== "All") q = q.eq("status", status);
      const { data, error } = await q;
      if (error) throw toAppError(error);
      return (
        (data ?? []) as unknown as Array<{
          id: string;
          entity_type: string;
          entity_id: string;
          status: string;
          started_at: string;
          completed_at: string | null;
          workflow_definitions: { name: string } | null;
          workflow_stages: { name: string } | null;
        }>
      ).map((r) => ({
        id: r.id,
        entity_type: r.entity_type,
        entity_id: r.entity_id,
        status: r.status,
        started_at: r.started_at,
        completed_at: r.completed_at,
        workflow_name: r.workflow_definitions?.name ?? "—",
        current_stage_name: r.workflow_stages?.name ?? null,
      }));
    },
  });
}
