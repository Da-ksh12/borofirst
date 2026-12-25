/**
 * Targets — BF-BP-HRSP v1.1 §23 Target Management.
 *
 * Follows the reference pattern from `bank/approvals/page.tsx`: useRealtime
 * + a list hook + DataTable + PresetEmptyState. Achievement is never
 * computed here — `list_targets_with_achievement()` (0075) derives it live
 * from applications/sanctions/disbursements in the database.
 */
import { useMemo, useState } from "react";
import { Crosshair, LayoutGrid, Plus, Table2 } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { SmoothTabs } from "@/components/ui/smooth-tabs.tsx";
import { cn } from "@/lib/utils.ts";
import { Button } from "@/components/ui/button.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import { useRealtime } from "@/realtime/hooks.ts";
import { usePermissions } from "@/hooks/use-iam.ts";
import { useTargets, type TargetWithAchievement, type TargetCategory, type TargetLevel, type TargetStatus } from "@/data/targets.ts";
import { useOrgUnits } from "@/data/org.ts";
import { useManagers } from "@/data/users.ts";
import { formatCurrency, formatNumber, formatPercent } from "@/data/client.ts";
import CreateTargetDialog from "./_components/CreateTargetDialog.tsx";
import TargetDetailDrawer from "./_components/TargetDetailDrawer.tsx";
import { CATEGORY_META, TargetCard, TargetsHero } from "./_components/TargetCards.tsx";

const STATUS_SCOPES = [
  { id: "", label: "All" },
  { id: "draft", label: "Draft" },
  { id: "active", label: "Active" },
  { id: "achieved", label: "Achieved" },
  { id: "missed", label: "Missed" },
  { id: "cancelled", label: "Cancelled" },
];

const CATEGORY_LABELS: Record<TargetCategory, string> = {
  leads: "Leads", logins: "Logins", sanctions: "Sanctions", disbursements: "Disbursements",
  revenue: "Revenue", active_partners: "Active Partners", products: "Product-wise",
  quality: "Quality", tat: "TAT",
};

function formatValue(value: number | null, unit: string): string {
  if (value === null) return "—";
  if (unit === "currency") return formatCurrency(value);
  if (unit === "percent") return formatPercent(value);
  if (unit === "days") return `${value.toFixed(1)}d`;
  return formatNumber(value);
}

export default function TargetsPage() {
  const perms = usePermissions();
  const canCreate = perms.isSuperAdmin || perms.can("targets", "create");

  const [status, setStatus] = useState("");
  const [level, setLevel] = useState<TargetLevel | "">("");
  const [category, setCategory] = useState<TargetCategory | "">("");
  const [sort, setSort] = useState<"attention" | "best" | "ending">("attention");
  const [view, setView] = useState<"cards" | "table">("cards");
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useRealtime("targets");

  const targets = useTargets({
    status: (status || undefined) as TargetStatus | undefined,
    level: (level || undefined) as TargetLevel | undefined,
  });
  const { data: orgUnits } = useOrgUnits();
  const { data: managers } = useManagers();

  const orgUnitName = useMemo(() => {
    const m = new Map((orgUnits ?? []).map((u) => [u.id, u.name]));
    return (id: string | null) => (id ? m.get(id) ?? "—" : null);
  }, [orgUnits]);
  const employeeName = useMemo(() => {
    const m = new Map((managers ?? []).map((e) => [e.id, e.name]));
    return (id: string | null) => (id ? m.get(id) ?? "—" : null);
  }, [managers]);

  const scopeLabel = (item: TargetWithAchievement): string => {
    const t = item.target;
    if (t.level === "corporate") return "Company-wide";
    if (t.org_unit_id) return orgUnitName(t.org_unit_id) ?? "—";
    if (t.assigned_employee_id) return employeeName(t.assigned_employee_id) ?? "—";
    return "—";
  };

  const rows = targets.data ?? [];
  const selected = rows.find((r) => r.target.id === selectedId) ?? null;

  const columns: Column<TargetWithAchievement>[] = [
    {
      id: "category",
      header: "Category",
      sortable: true,
      value: (r) => r.target.category,
      cell: (r) => <span className="font-medium">{CATEGORY_LABELS[r.target.category]}</span>,
    },
    {
      id: "level",
      header: "Level",
      sortable: true,
      value: (r) => r.target.level,
      cell: (r) => <span className="uppercase text-xs font-semibold text-muted-foreground">{r.target.level}</span>,
    },
    {
      id: "scope",
      header: "Scope",
      value: (r) => scopeLabel(r),
      cell: (r) => <Cell value={scopeLabel(r)} />,
    },
    {
      id: "period",
      header: "Period",
      sortable: true,
      value: (r) => r.target.period_start,
      cell: (r) => <span className="text-xs text-muted-foreground">{r.target.period_start} → {r.target.period_end}</span>,
    },
    {
      id: "target_value",
      header: "Target",
      align: "right",
      sortable: true,
      value: (r) => r.target.target_value,
      cell: (r) => <Cell value={formatValue(r.target.target_value, r.target.unit)} />,
    },
    {
      id: "actual_value",
      header: "Actual",
      align: "right",
      sortable: true,
      value: (r) => r.achievement.actual_value,
      cell: (r) => <span className="font-medium">{formatValue(r.achievement.actual_value, r.target.unit)}</span>,
    },
    {
      id: "achieved_percent",
      header: "Achieved",
      align: "right",
      sortable: true,
      value: (r) => r.achievement.achieved_percent,
      cell: (r) => (
        <div className="flex items-center justify-end gap-2">
          <div className="h-1.5 w-14 rounded-full bg-muted overflow-hidden">
            <div
              className="h-full rounded-full"
              style={{
                width: `${Math.min(100, Math.max(0, r.achievement.achieved_percent ?? 0))}%`,
                background: (r.achievement.achieved_percent ?? 0) >= 100 ? "oklch(0.62 0.15 155)" : (r.achievement.achieved_percent ?? 0) >= 75 ? "oklch(0.65 0.15 90)" : "oklch(0.58 0.2 25)",
              }}
            />
          </div>
          <span className="text-xs font-medium w-10 text-right">
            {r.achievement.achieved_percent !== null ? `${r.achievement.achieved_percent.toFixed(0)}%` : "—"}
          </span>
        </div>
      ),
    },
    {
      id: "status_band",
      header: "Band",
      value: (r) => r.achievement.status_band,
      cell: (r) => <StatusChip status={r.achievement.status_band} size="sm" />,
    },
    {
      id: "status",
      header: "Status",
      sortable: true,
      value: (r) => r.target.status,
      cell: (r) => <StatusChip status={r.target.status} size="sm" />,
    },
  ];

  // what is on screen: the chosen category, in the chosen order (default: the ones needing attention first)
  const shownRows = useMemo(() => {
    const list = category ? rows.filter((r) => r.target.category === category) : rows;
    const pct = (r: TargetWithAchievement) => r.achievement.achieved_percent ?? -1;
    const sorted = [...list];
    if (sort === "attention") sorted.sort((x, y) => pct(x) - pct(y));
    else if (sort === "best") sorted.sort((x, y) => pct(y) - pct(x));
    else sorted.sort((x, y) => x.target.period_end.localeCompare(y.target.period_end));
    return sorted;
  }, [rows, category, sort]);
  const categoriesPresent = useMemo(() => {
    const counts = new Map<TargetCategory, number>();
    for (const r of rows) counts.set(r.target.category, (counts.get(r.target.category) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Goals & Targets"
        subtitle="Branch, RSM and NSM performance targets with live achievement against them."
        icon={Crosshair}
        iconColor="oklch(0.45 0.14 260)"
        actions={
          canCreate && (
            <Button size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => setCreateOpen(true)}>
              <Plus className="w-3.5 h-3.5" /> New Target
            </Button>
          )
        }
      />

      {targets.isLoading ? <StatGridSkeleton /> : <TargetsHero rows={rows} />}

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <SmoothTabs label="Filter by status" scopes={STATUS_SCOPES} value={status} onChange={setStatus} className="min-w-[16rem] flex-1" />
          <Select value={level || "__all"} onValueChange={(v) => setLevel(v === "__all" ? "" : (v as TargetLevel))}>
            <SelectTrigger className="h-9 w-36 text-xs" aria-label="Level"><SelectValue placeholder="All levels" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__all">All levels</SelectItem>
              <SelectItem value="corporate">Corporate</SelectItem>
              <SelectItem value="nsm">NSM</SelectItem>
              <SelectItem value="rsm">RSM</SelectItem>
              <SelectItem value="bsm">BSM</SelectItem>
              <SelectItem value="branch">Branch</SelectItem>
            </SelectContent>
          </Select>
          <Select value={sort} onValueChange={(v) => setSort(v as typeof sort)}>
            <SelectTrigger className="h-9 w-44 text-xs" aria-label="Order"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="attention">Needs attention first</SelectItem>
              <SelectItem value="best">Best result first</SelectItem>
              <SelectItem value="ending">Ending soonest</SelectItem>
            </SelectContent>
          </Select>
          <div role="group" aria-label="View" className="flex overflow-hidden rounded-lg border border-border">
            {([["cards", "Cards", LayoutGrid], ["table", "Table", Table2]] as const).map(([id, text, Ico]) => (
              <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}
                className={cn("flex cursor-pointer items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors", view === id ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-muted")}>
                <Ico className="size-3.5" aria-hidden="true" /> {text}
              </button>
            ))}
          </div>
        </div>
        {categoriesPresent.length > 1 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Category">
            <button type="button" aria-pressed={category === ""} onClick={() => setCategory("")}
              className={cn("cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors", category === "" ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-muted-foreground hover:bg-muted")}>
              All categories
            </button>
            {categoriesPresent.map(([c, n]) => {
              const Ico = CATEGORY_META[c].icon;
              return (
                <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(category === c ? "" : c)}
                  className={cn("inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors", category === c ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-muted-foreground hover:bg-muted")}>
                  <Ico className="size-3" aria-hidden="true" /> {CATEGORY_META[c].label} <span className="tabular-nums opacity-70">{n}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {view === "cards" ? (
        targets.isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="h-64 animate-pulse rounded-2xl bg-muted/60" />)}</div>
        ) : targets.error ? (
          <p role="alert" className="text-sm text-danger">Could not load targets. <button type="button" className="underline" onClick={() => void targets.refetch()}>Try again</button></p>
        ) : shownRows.length === 0 ? (
          <PresetEmptyState preset="targets" filtered={Boolean(status || level || category)} onAction={canCreate ? () => setCreateOpen(true) : undefined} />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="target-cards">
            {shownRows.map((r) => <TargetCard key={r.target.id} item={r} scope={scopeLabel(r)} format={formatValue} onOpen={() => setSelectedId(r.target.id)} />)}
          </div>
        )
      ) : (
        <DataTable
          data={shownRows}
          columns={columns}
          getRowId={(r) => r.target.id}
          isLoading={targets.isLoading}
          error={targets.error as Error | null}
          onRetry={() => void targets.refetch()}
          caption="Performance targets"
          searchPlaceholder="Search targets…"
          exportFileName="targets"
          onRowClick={(row) => setSelectedId(row.target.id)}
          emptyState={
            <PresetEmptyState
              preset="targets"
              filtered={Boolean(status || level || category)}
              onAction={canCreate ? () => setCreateOpen(true) : undefined}
            />
          }
        />
      )}

      <TargetDetailDrawer item={selected} scopeLabel={selected ? scopeLabel(selected) : ""} onClose={() => setSelectedId(null)} />
      <CreateTargetDialog open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  );
}
