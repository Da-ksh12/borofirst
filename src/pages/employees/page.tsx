/**
 * Employee Master — the directory of everyone who works for Borofirst, with the
 * facts HR needs at a glance: role, branch, manager, joining and probation dates,
 * status, and how complete each person's record is.
 *
 * Accounts (login, role, status) are managed in "Employees & Users"; hiring is
 * in "Recruitment & Hiring". This screen is the people record that sits between
 * them (sidebar PDF → HR → Employee Management).
 */
import { useEmployeeLabels } from "@/data/employee-labels.ts";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { IdCard, Users, UserCheck, CalendarClock, UserX, ClipboardCheck, ArrowRight } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { StatChip } from "@/pages/lenders/_components/shared.tsx";
import { usePermissions } from "@/hooks/use-iam.ts";
import {
  CURRENT_STATUSES, LEFT_STATUSES, completeness, employmentTypeLabel, statusLabel, useEmployeeDirectory, useEmployeesWithBank,
  type EmployeeRow,
} from "@/data/employees.ts";

const SCOPES = [
  { id: "current", label: "Current staff" },
  { id: "probation", label: "On probation" },
  { id: "confirmed", label: "Confirmed" },
  { id: "on_notice", label: "On notice" },
  { id: "left", label: "Left the company" },
  { id: "all", label: "Everyone" },
];

const ALL = "__all";
const dayDiff = (iso: string) => Math.ceil((new Date(iso + "T00:00:00").getTime() - Date.now()) / 86_400_000);
const fmt = (iso: string | null) => (iso ? new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : null);

function tone(s: string) {
  if (s === "confirmed") return "success" as const;
  if (s === "probation" || s === "joined") return "info" as const;
  if (s === "on_notice") return "warning" as const;
  if (LEFT_STATUSES.includes(s)) return "neutral" as const;
  return "neutral" as const;
}

export default function EmployeeMasterPage() {
  const nav = useNavigate();
  const perms = usePermissions();
  const dir = useEmployeeDirectory();
  const banks = useEmployeesWithBank();
  const [scope, setScope] = useState("current");
  const [dept, setDept] = useState(ALL);
  const [branch, setBranch] = useState(ALL);

  const all = dir.data;
  const byId = useMemo(() => new Map((all ?? []).map((e) => [e.id, e])), [all]);
  // A manager at another office is not in this list; read just the name so the column is never blank.
  const otherManagers = useEmployeeLabels((all ?? []).map((e) => (e.reporting_manager_id && !byId.has(e.reporting_manager_id) ? e.reporting_manager_id : null)));
  const hasBank = (id: string) => banks.data?.has(id) ?? false;

  const departments = useMemo(() => [...new Set((all ?? []).map((e) => e.department_name).filter(Boolean) as string[])].sort(), [all]);
  const branches = useMemo(() => [...new Set((all ?? []).map((e) => e.org_unit_name).filter(Boolean) as string[])].sort(), [all]);

  const scoped = useMemo(() => {
    if (!all) return undefined;
    return all.filter((e) => {
      if (dept !== ALL && e.department_name !== dept) return false;
      if (branch !== ALL && e.org_unit_name !== branch) return false;
      switch (scope) {
        case "current": return CURRENT_STATUSES.includes(e.status);
        case "left": return LEFT_STATUSES.includes(e.status);
        case "all": return true;
        default: return e.status === scope;
      }
    });
  }, [all, scope, dept, branch]);

  const counts = useMemo(() => {
    const a = all ?? [];
    return {
      current: a.filter((e) => CURRENT_STATUSES.includes(e.status)).length,
      probation: a.filter((e) => e.status === "probation").length,
      confirmed: a.filter((e) => e.status === "confirmed").length,
      on_notice: a.filter((e) => e.status === "on_notice").length,
      left: a.filter((e) => LEFT_STATUSES.includes(e.status)).length,
      all: a.length,
    } as Record<string, number>;
  }, [all]);

  const stats = useMemo(() => {
    const cur = (all ?? []).filter((e) => CURRENT_STATUSES.includes(e.status));
    const recent = cur.filter((e) => e.joined_on && dayDiff(e.joined_on) >= -30).length;
    const probDue = cur.filter((e) => e.status === "probation" && e.probation_end_date && dayDiff(e.probation_end_date) <= 30).length;
    const noManager = cur.filter((e) => !e.reporting_manager_id).length;
    const incomplete = cur.filter((e) => { const c = completeness(e, hasBank(e.id)); return c.done < c.total; }).length;
    return { headcount: cur.length, recent, probDue, noManager, incomplete };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, banks.data]);

  const columns: Column<EmployeeRow>[] = [
    {
      id: "name", header: "Employee", sortable: true, value: (r) => r.full_name,
      cell: (r) => (
        <div className="flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
            {r.full_name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="truncate font-medium">{r.full_name}</p>
            <p className="truncate text-xs text-muted-foreground"><span className="font-mono">{r.employee_code}</span>{r.email ? ` · ${r.email}` : ""}</p>
          </div>
        </div>
      ),
    },
    {
      id: "role", header: "Role", sortable: true, value: (r) => r.designation_name ?? r.department_name,
      cell: (r) => <div><p className="text-sm">{r.designation_name ?? <span className="text-muted-foreground">No designation</span>}</p><p className="text-xs text-muted-foreground">{r.department_name ?? "—"}</p></div>,
    },
    { id: "branch", header: "Branch", sortable: true, hideOnMobile: true, value: (r) => r.org_unit_name, cell: (r) => <Cell value={r.org_unit_name} /> },
    {
      id: "manager", header: "Reports to", hideOnMobile: true, value: (r) => byId.get(r.reporting_manager_id ?? "")?.full_name ?? otherManagers.data?.get(r.reporting_manager_id ?? "")?.full_name ?? null,
      cell: (r) => r.reporting_manager_id
        ? <span className="text-sm">{byId.get(r.reporting_manager_id)?.full_name ?? otherManagers.data?.get(r.reporting_manager_id)?.full_name ?? "Outside your view"}</span>
        : <span className="text-xs font-medium text-warning-fg">Not set</span>,
    },
    { id: "type", header: "Type", hideOnMobile: true, value: (r) => r.employment_type, cell: (r) => <span className="text-xs">{employmentTypeLabel(r.employment_type)}</span> },
    { id: "joined", header: "Joined", sortable: true, hideOnMobile: true, value: (r) => r.joined_on, cell: (r) => <Cell value={fmt(r.joined_on)} /> },
    {
      id: "probation", header: "Probation ends", hideOnMobile: true, value: (r) => r.probation_end_date,
      cell: (r) => {
        if (r.status !== "probation" || !r.probation_end_date) return <Cell value={fmt(r.probation_end_date)} />;
        const d = dayDiff(r.probation_end_date);
        return <div className="leading-tight"><p className="text-xs">{fmt(r.probation_end_date)}</p><p className={`text-[11px] font-medium ${d < 0 ? "text-danger" : d <= 30 ? "text-warning-fg" : "text-muted-foreground"}`}>{d < 0 ? `${-d} days overdue — review due` : `in ${d} days`}</p></div>;
      },
    },
    {
      id: "record", header: "Record", sortable: true, value: (r) => completeness(r, hasBank(r.id)).done,
      cell: (r) => {
        const c = completeness(r, hasBank(r.id));
        const pct = Math.round((c.done / c.total) * 100);
        return (
          <div className="w-24" title={c.checks.filter((x) => !x.done).map((x) => x.label).join(", ") || "Complete"}>
            <div className="mb-0.5 flex justify-between text-[11px]"><span className="text-muted-foreground">{c.done}/{c.total}</span><span className={pct === 100 ? "font-medium text-success" : "text-muted-foreground"}>{pct}%</span></div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${pct === 100 ? "bg-success" : pct >= 60 ? "bg-primary" : "bg-warning"}`} style={{ width: `${pct}%` }} /></div>
          </div>
        );
      },
    },
    { id: "status", header: "Status", sortable: true, value: (r) => r.status, cell: (r) => <StatChip tone={tone(r.status)}>{statusLabel(r.status)}</StatChip> },
  ];

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Employee Master"
        subtitle="Every employee's profile — role, branch, reporting manager, joining and probation dates, statutory details and salary account."
        icon={IdCard}
        iconColor="oklch(0.50 0.13 175)"
        actions={
          <>
            {perms.can("hr_recruit", "view") || perms.can("hr_recruit", "create") ? (
              <Link to="/hr/recruitment" className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium hover:bg-muted">Recruitment &amp; Hiring <ArrowRight className="size-3.5" /></Link>
            ) : null}
            {perms.can("users", "view") ? (
              <Link to="/users" className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium hover:bg-muted">Logins &amp; access <ArrowRight className="size-3.5" /></Link>
            ) : null}
          </>
        }
      />

      {dir.isLoading ? <StatGridSkeleton /> : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
          <StatCard label="Current headcount" value={stats.headcount} tone="info" icon={Users} />
          <StatCard label="Joined in last 30 days" value={stats.recent} tone="success" icon={UserCheck} />
          <StatCard label="Probation ending ≤ 30 days" value={stats.probDue} tone={stats.probDue ? "warning" : "neutral"} icon={CalendarClock} />
          <StatCard label="No reporting manager" value={stats.noManager} tone={stats.noManager ? "danger" : "neutral"} icon={UserX} />
          <StatCard label="Records incomplete" value={stats.incomplete} tone={stats.incomplete ? "warning" : "success"} icon={ClipboardCheck} />
        </div>
      )}

      {stats.incomplete > 0 && !dir.isLoading && (
        <div role="note" className="flex items-start gap-3 rounded-xl border border-warning-border bg-warning-bg px-4 py-3 text-sm text-warning-fg">
          <ClipboardCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p><strong>{stats.incomplete} employee record{stats.incomplete === 1 ? " is" : "s are"} incomplete.</strong> Hover a record meter to see what is missing, or open the profile and use the completeness checklist. Complete records matter for payroll, statutory filing and audit.</p>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <ScopeTabs scopes={SCOPES.map((s) => ({ ...s, count: counts[s.id] }))} value={scope} onChange={setScope} />
        <div className="ml-auto flex flex-wrap gap-2">
          <Filter label="Department" value={dept} onChange={setDept} options={departments} />
          <Filter label="Branch" value={branch} onChange={setBranch} options={branches} />
        </div>
      </div>

      <DataTable
        data={scoped}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={dir.isLoading}
        error={dir.error as Error | null}
        onRetry={() => void dir.refetch()}
        caption="Employees"
        searchPlaceholder="Search by name, code, email, department or branch…"
        exportFileName="employee-master"
        onRowClick={(r) => nav(`/employees/${r.id}`)}
        emptyState={
          <EmptyState variant="first-run" size="md" title="No employees yet"
            description="Employees appear here once they have a login with an employee record. Create staff directly from Employees & Users, or hire them through Recruitment & Hiring, which reserves an Employee ID and creates the login at activation." />
        }
      />
    </div>
  );
}

function Filter({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: string[] }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-9 w-44 text-xs" aria-label={label}><SelectValue /></SelectTrigger>
      <SelectContent className="max-h-64">
        <SelectItem value={ALL}>All {label.toLowerCase()}s</SelectItem>
        {options.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
