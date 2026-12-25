/**
 * Activity Logs — see data/activity-log.ts for why this reads `domain_events`
 * rather than `audit.record_changes` (schema not exposed to PostgREST).
 */
import { useMemo, useState } from "react";
import { Activity, ChevronDown, ChevronUp } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton, TableSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
  useActivityLog, useActivityEntityTypes, type ActivityEvent,
} from "@/data/activity-log.ts";

const EVENT_PREFIXES = [
  { id: "All", label: "All" },
  { id: "lead", label: "Leads" },
  { id: "task", label: "Tasks" },
  { id: "assignment", label: "Assignments" },
  { id: "document", label: "Documents" },
  { id: "application", label: "Applications" },
];

function EventRow({ event }: { event: ActivityEvent }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-border last:border-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-muted/30 transition-colors cursor-pointer"
      >
        <StatusChip status={event.event_code} size="sm" hideDot />
        <span className="text-xs text-muted-foreground flex-shrink-0">{event.entity_type}</span>
        <span className="text-xs text-muted-foreground flex-1 truncate font-mono">
          {event.entity_id ?? "—"}
        </span>
        <span className="text-xs font-medium text-foreground flex-shrink-0">
          {event.actor_name ?? "System"}
          {event.actor_role && <span className="text-muted-foreground"> · {event.actor_role}</span>}
        </span>
        <span className="text-xs text-muted-foreground flex-shrink-0 w-40 text-right">
          {new Date(event.occurred_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
        </span>
        {open ? <ChevronUp className="size-3.5 text-muted-foreground" /> : <ChevronDown className="size-3.5 text-muted-foreground" />}
      </button>
      {open && (
        <pre className="mx-4 mb-3 p-3 rounded-lg bg-muted/50 text-[11px] text-muted-foreground overflow-x-auto">
          {JSON.stringify(event.payload, null, 2)}
        </pre>
      )}
    </div>
  );
}

export default function ActivityLogPage() {
  const [entityType, setEntityType] = useState("All");
  const [eventPrefix, setEventPrefix] = useState("All");
  const [search, setSearch] = useState("");
  const entityTypes = useActivityEntityTypes();
  const log = useActivityLog({ entityType, eventPrefix, search });

  const entityScopes = useMemo(
    () => [{ id: "All", label: "All Types" }, ...(entityTypes.data ?? []).map((t) => ({ id: t, label: t }))],
    [entityTypes.data],
  );

  const stats = useMemo(() => {
    const rows = log.data ?? [];
    const today = new Date().toDateString();
    return {
      total: rows.length,
      today: rows.filter((r) => new Date(r.occurred_at).toDateString() === today).length,
      actors: new Set(rows.map((r) => r.actor_name).filter(Boolean)).size,
      entities: new Set(rows.map((r) => r.entity_type)).size,
    };
  }, [log.data]);

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Activity Logs"
        subtitle="System-wide event history — who did what, and when."
        icon={Activity}
        iconColor="oklch(0.48 0.16 290)"
      />

      {log.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Events Loaded" value={stats.total} tone="info" />
          <StatCard label="Today" value={stats.today} tone="progress" />
          <StatCard label="Distinct Actors" value={stats.actors} tone="success" />
          <StatCard label="Entity Types" value={stats.entities} tone="neutral" />
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-3">
        <Input
          placeholder="Search event type…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs h-9 text-sm"
        />
        <ScopeTabs scopes={EVENT_PREFIXES} value={eventPrefix} onChange={setEventPrefix} />
      </div>
      <ScopeTabs scopes={entityScopes} value={entityType} onChange={setEntityType} />

      <div className="rounded-2xl border border-border bg-card overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-2.5 border-b border-border bg-muted/30 text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
          <span className="w-28 flex-shrink-0">Event</span>
          <span className="flex-shrink-0">Type</span>
          <span className="flex-1">Entity</span>
          <span className="flex-shrink-0">Actor</span>
          <span className="flex-shrink-0 w-40 text-right">When</span>
          <span className="w-3.5" />
        </div>
        {log.isLoading ? (
          <TableSkeleton rows={8} />
        ) : (log.data ?? []).length === 0 ? (
          <PresetEmptyState preset="search" />
        ) : (
          (log.data ?? []).map((event) => <EventRow key={event.id} event={event} />)
        )}
      </div>
    </div>
  );
}
