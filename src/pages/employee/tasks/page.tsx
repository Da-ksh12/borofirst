/**
 * My Tasks.
 *
 * Rebuilt from a fully static shell (`OperationalTable` with no `rows` prop
 * — it has no capability to render data at all — and an "New Task"
 * `ActionButton` with no `onClick`, confirmed dead by clicking it live) to
 * `my_tasks()` / `create_task()` / `complete_task()` (migration 0028), a
 * complete task engine that had zero UI wired to it. See
 * docs/RUNTIME_APPLICATION_AUDIT.md, RC-4.
 */
import { useMemo, useState } from "react";
import { CheckSquare, Plus, Check } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useMyTasks, useCompleteTask, type MyTask } from "@/data/tasks.ts";
import { toAppError } from "@/lib/errors.ts";
import { useRealtime } from "@/realtime/hooks.ts";
import CreateTaskModal from "./_components/CreateTaskModal.tsx";

const SCOPES = [
  { id: "All", label: "All" },
  { id: "open", label: "Open" },
  { id: "in_progress", label: "In Progress" },
  { id: "blocked", label: "Blocked" },
  { id: "completed", label: "Completed" },
];

function CompleteAction({ task }: { task: MyTask }) {
  const complete = useCompleteTask();
  if (task.status === "completed" || task.status === "cancelled") return null;

  return (
    <Button
      size="icon"
      variant="ghost"
      aria-label="Mark complete"
      disabled={complete.isPending}
      onClick={() =>
        complete.mutate(
          { id: task.id },
          {
            onSuccess: () => toast.success("Task completed"),
            onError: (e) => toast.error("Could not complete", { description: toAppError(e).message }),
          },
        )
      }
    >
      <Check className="size-4 text-success" />
    </Button>
  );
}

export default function EmployeeTasksPage() {
  useRealtime("tasks");
  const [scope, setScope] = useState("All");
  const [createOpen, setCreateOpen] = useState(false);
  const list = useMyTasks(scope);

  const stats = useMemo(() => {
    const rows = list.data ?? [];
    const now = Date.now();
    return {
      total: rows.length,
      dueToday: rows.filter((r) => {
        if (!r.due_at || r.status === "completed" || r.status === "cancelled") return false;
        const due = new Date(r.due_at).getTime();
        return due >= new Date().setHours(0, 0, 0, 0) && due < new Date().setHours(24, 0, 0, 0);
      }).length,
      overdue: rows.filter((r) => r.is_overdue && r.status !== "completed" && r.status !== "cancelled").length,
      completed: rows.filter((r) => r.status === "completed").length,
    };
  }, [list.data]);

  const columns: Column<MyTask>[] = [
    {
      id: "title",
      header: "Task",
      sortable: true,
      value: (r) => r.title,
      cell: (r) => (
        <div>
          <p className="font-medium">{r.title}</p>
          {r.task_number && <p className="text-xs text-muted-foreground">{r.task_number}</p>}
        </div>
      ),
    },
    {
      id: "department_name",
      header: "Department",
      hideOnMobile: true,
      value: (r) => r.department_name,
      cell: (r) => <Cell value={r.department_name} />,
    },
    {
      id: "priority",
      header: "Priority",
      sortable: true,
      value: (r) => r.priority,
      cell: (r) => <StatusChip status={r.priority} size="sm" />,
    },
    {
      id: "due_at",
      header: "Due Date",
      sortable: true,
      value: (r) => r.due_at,
      cell: (r) =>
        r.due_at ? (
          <span className={r.is_overdue ? "text-danger font-medium" : undefined}>
            {new Date(r.due_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
          </span>
        ) : (
          <Cell value={null} />
        ),
    },
    {
      id: "status",
      header: "Status",
      sortable: true,
      value: (r) => r.status,
      cell: (r) => <StatusChip status={r.status} size="sm" />,
    },
  ];

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Task Queue"
        subtitle="Employee workspace — manage and complete your assigned tasks and follow-ups."
        icon={CheckSquare}
        iconColor="oklch(0.60 0.10 220)"
        actions={
          <Button
            size="sm"
            className="gap-1.5 text-xs cursor-pointer"
            onClick={() => setCreateOpen(true)}
            style={{ background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.30 0.12 255))" }}
          >
            <Plus className="w-3.5 h-3.5" /> New Task
          </Button>
        }
      />

      {list.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Total" value={stats.total} tone="info" />
          <StatCard label="Due Today" value={stats.dueToday} tone="warning" />
          <StatCard label="Overdue" value={stats.overdue} tone="danger" />
          <StatCard label="Completed" value={stats.completed} tone="success" />
        </div>
      )}

      <ScopeTabs scopes={SCOPES} value={scope} onChange={setScope} />

      <DataTable
        data={list.data}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={list.isLoading}
        error={list.error as Error | null}
        onRetry={() => void list.refetch()}
        caption="My tasks"
        searchPlaceholder="Search tasks…"
        exportFileName="my-tasks"
        rowActions={(row) => <CompleteAction task={row} />}
        emptyState={<PresetEmptyState preset="tasks" filtered={scope !== "All"} />}
      />

      <CreateTaskModal open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  );
}
