/**
 * My Team — manager's roster and team lead activity.
 *
 * Rebuilt from a fully static shell to `useMyTeam()` (new, data/users.ts) for
 * the roster and `useLeads()`/`useLeadStats()` for team activity — both
 * already scope to "my team" via RLS (`auth_team_scope()`), reused rather
 * than reinvented. See docs/RUNTIME_APPLICATION_AUDIT.md RC-4.
 */
import { useMemo, useState } from "react";
import { Building2, CalendarDays, Hash, Mail, Phone, UserCheck, Users } from "lucide-react";
import { useIam } from "@/hooks/use-iam.ts";
import { useEmployeeLabels } from "@/data/employee-labels.ts";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { useAvatarUrl, useMyTeam, type TeamMember } from "@/data/users.ts";
import { useLeads } from "@/data/leads.ts";

const TERMINAL = ["closed", "lost", "rejected", "disbursed"];

/** The person looking at the page, shown first as a profile card — the rest of the team follows below. */
function YouCard({ team }: { team: TeamMember[] | undefined }) {
  const { context } = useIam();
  const avatar = useAvatarUrl(context?.user.avatar_path);
  const emp = context?.employee ?? null;
  const mgr = useEmployeeLabels([emp?.reporting_manager_id]);
  if (!context) return null;
  const u = context.user;
  const me = team?.find((m) => m.id === emp?.id);
  const others = (team ?? []).filter((m) => m.id !== emp?.id).length;
  const manager = emp?.reporting_manager_id ? mgr.data?.get(emp.reporting_manager_id) : undefined;
  const initials = (u.full_name ?? "U").split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  const facts: Array<{ icon: React.ElementType; k: string; v: string | null | undefined }> = [
    { icon: Building2, k: "Branch", v: emp?.org_unit_name },
    { icon: Hash, k: "Employee code", v: emp?.employee_code },
    { icon: CalendarDays, k: "Joined", v: me?.joined_on ? new Date(me.joined_on).toLocaleDateString("en-IN", { dateStyle: "medium" }) : null },
    { icon: UserCheck, k: "Reports to", v: manager ? manager.full_name : null },
  ];
  return (
    <section data-testid="my-card" className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <div className="h-20" style={{ background: "linear-gradient(120deg, var(--brand-navy), var(--brand-blue) 55%, var(--brand-green-deep))" }} aria-hidden="true" />
      <div className="flex flex-wrap items-start gap-x-6 gap-y-4 px-5 pb-5">
        <div className="-mt-10 flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-4 border-card bg-primary text-2xl font-bold text-primary-foreground shadow-md">
          {avatar.data ? <img src={avatar.data} alt="" className="size-full object-cover" /> : initials}
        </div>
        <div className="min-w-0 flex-1 basis-64 pt-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold leading-tight">{u.full_name}</h2>
            <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-primary">You</span>
            {me && <StatusChip status={me.status} size="sm" />}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {context.roles.map((r) => <span key={r.code} className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold">{r.name}</span>)}
          </div>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {[emp?.designation_name, emp?.department_name].filter(Boolean).join(" · ") || "Your role in the team"}
          </p>
          <p className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
            {u.email && <span className="inline-flex items-center gap-1.5"><Mail className="size-3.5" aria-hidden="true" />{u.email}</span>}
            {u.phone && <span className="inline-flex items-center gap-1.5"><Phone className="size-3.5" aria-hidden="true" />{u.phone}</span>}
          </p>
        </div>
        <dl className="grid min-w-[16rem] flex-1 basis-72 grid-cols-2 gap-2 pt-2 lg:max-w-md">
          {facts.map((f) => (
            <div key={f.k} className="rounded-xl bg-muted/50 px-3 py-2">
              <dt className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><f.icon className="size-3" aria-hidden="true" />{f.k}</dt>
              <dd className="mt-0.5 truncate text-sm font-semibold">{f.v || "—"}</dd>
            </div>
          ))}
          <div className="col-span-2 rounded-xl bg-primary/5 px-3 py-2">
            <dt className="text-[11px] text-muted-foreground">Your team</dt>
            <dd className="mt-0.5 text-sm font-semibold">{team ? (others === 0 ? "No one else yet" : `${others} ${others === 1 ? "person" : "people"} below you`) : "…"}</dd>
          </div>
        </dl>
      </div>
    </section>
  );
}

export default function ManagerTeamPage() {
  const team = useMyTeam();
  const leads = useLeads({ limit: 200 });
  const [roleFilter, setRoleFilter] = useState("all");
  const meId = useIam().context?.employee?.id;

  // "Role" is the person's real role when it can be read; otherwise their designation (as before).
  const rolesKnown = (team.data ?? []).every((m) => m.roles !== null);
  const roleOf = (m: TeamMember): string[] => {
    const r = rolesKnown ? (m.roles ?? []) : m.designation ? [m.designation] : [];
    return r.length ? r : ["No role"];
  };

  const roleTabs = useMemo(() => {
    const rows = team.data ?? [];
    const counts = new Map<string, number>();
    for (const m of rows) for (const r of new Set(roleOf(m))) counts.set(r, (counts.get(r) ?? 0) + 1);
    return [
      { id: "all", label: "All roles", count: rows.length },
      ...[...counts.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([r, n]) => ({ id: r, label: r, count: n })),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [team.data, rolesKnown]);

  // A chosen role that no longer exists (the list refreshed) quietly goes back to "All roles".
  const activeRole = roleTabs.some((t) => t.id === roleFilter) ? roleFilter : "all";
  const shown = useMemo(
    () => (activeRole === "all" ? team.data : (team.data ?? []).filter((m) => roleOf(m).includes(activeRole))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [team.data, activeRole, rolesKnown],
  );

  const stats = useMemo(() => {
    const rows = leads.data ?? [];
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
    return {
      activeLeads: rows.filter((r) => r.status && !TERMINAL.includes(r.status)).length,
      closedThisWeek: rows.filter((r) => r.status === "disbursed" && new Date(r.updated_at).getTime() >= weekAgo).length,
      newJoiners: (team.data ?? []).filter((m) => new Date(m.joined_on).getTime() >= monthStart).length,
    };
  }, [leads.data, team.data]);

  const columns: Column<TeamMember>[] = [
    {
      id: "name",
      header: "Employee",
      sortable: true,
      value: (r) => r.name,
      cell: (r) => (
        <div>
          <p className="font-medium">{r.name}{r.id === meId && <span className="ml-1.5 rounded-full bg-primary/10 px-1.5 py-0.5 align-middle text-[10px] font-semibold uppercase text-primary">You</span>}</p>
          <p className="text-xs text-muted-foreground">{r.email}</p>
        </div>
      ),
    },
    {
      id: "role",
      header: "Role",
      value: (r) => roleOf(r).join(", "),
      cell: (r) => <Cell value={roleOf(r).join(", ")} />,
    },
    ...(rolesKnown
      ? [{
          id: "designation",
          header: "Designation",
          hideOnMobile: true,
          value: (r: TeamMember) => r.designation,
          cell: (r: TeamMember) => <Cell value={r.designation} />,
        }]
      : []),
    {
      id: "department",
      header: "Department",
      hideOnMobile: true,
      value: (r) => r.department,
      cell: (r) => <Cell value={r.department} />,
    },
    {
      id: "joined_on",
      header: "Joined",
      sortable: true,
      hideOnMobile: true,
      value: (r) => r.joined_on,
      cell: (r) => <span className="text-xs">{new Date(r.joined_on).toLocaleDateString("en-IN", { dateStyle: "medium" })}</span>,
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
        title="My Team"
        subtitle="Manager view — your team's roster and lead activity."
        icon={Users}
        iconColor="oklch(0.45 0.14 260)"
      />

      <YouCard team={team.data} />

      {team.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Team Members" value={team.data?.length ?? 0} tone="info" />
          <StatCard label="Active Leads" value={stats.activeLeads} tone="progress" />
          <StatCard label="Disbursed This Week" value={stats.closedThisWeek} tone="success" />
          <StatCard label="New Joiners (MTD)" value={stats.newJoiners} tone="info" />
        </div>
      )}

      {roleTabs.length > 2 && (
        <ScopeTabs
          scopes={roleTabs}
          value={activeRole}
          onChange={setRoleFilter}
        />
      )}

      <DataTable
        data={shown}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={team.isLoading}
        error={team.error as Error | null}
        onRetry={() => void team.refetch()}
        caption="Team roster"
        searchPlaceholder="Search team members by name, role, department…"
        exportFileName="my-team"
        emptyState={<PresetEmptyState preset="search" />}
      />
    </div>
  );
}
