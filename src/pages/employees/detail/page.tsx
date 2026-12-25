/**
 * Employee profile — one screen for one person: overview, personal and contact
 * details, employment, statutory identifiers and salary account, and the
 * reporting line above and below them.
 */
import { useEmployeeLabels } from "@/data/employee-labels.ts";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft, Pencil, Mail, Phone, Building2, CalendarDays, CheckCircle2, Circle, ShieldCheck, Eye, EyeOff,
  Landmark, BadgeCheck, Trash2, UserRound, ArrowUp, Users2, AlertTriangle, KeyRound,
} from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { StatChip } from "@/pages/lenders/_components/shared.tsx";
import { usePermissions, useAuthContext } from "@/hooks/use-iam.ts";
import { notify } from "@/lib/toast.ts";
import { maskAccount } from "@/lib/employee-validation.ts";
import {
  CURRENT_STATUSES, GENDERS, MARITAL, completeness, employmentTypeLabel, statusLabel, useEmployee, useEmployeeBanks,
  useEmployeeDirectory, useRemoveEmployeeBank, useReportingLine, useVerifyEmployeeBank, type EmployeeBank,
} from "@/data/employees.ts";
import EmployeeEditDialog, { type Section } from "../_components/EmployeeEditDialog.tsx";
import BankDialog from "../_components/BankDialog.tsx";

import DeleteRecordButton from "@/components/DeleteRecordButton.tsx";
const long = (iso: string | null) => (iso ? new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : null);
const label = (list: { value: string; label: string }[], v: string | null) => list.find((x) => x.value === v)?.label ?? null;

function tenure(joined: string | null): string | null {
  if (!joined) return null;
  const d = Math.floor((Date.now() - new Date(joined + "T00:00:00").getTime()) / 86_400_000);
  if (d < 0) return "Joins in the future";
  if (d < 31) return `${d} day${d === 1 ? "" : "s"}`;
  const m = Math.floor(d / 30.44);
  return m < 24 ? `${m} months` : `${(m / 12).toFixed(1).replace(".0", "")} years`;
}

export default function EmployeeProfilePage() {
  const { id } = useParams();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get("tab") ?? "overview";
  const perms = usePermissions();
  const auth = useAuthContext();
  const canEdit = perms.isSuperAdmin || perms.can("employees", "edit") || perms.can("users", "edit");

  const emp = useEmployee(id);
  const dir = useEmployeeDirectory();
  const banks = useEmployeeBanks(id);
  const line = useReportingLine(id);
  const [section, setSection] = useState<Section | null>(null);
  const [bankDialog, setBankDialog] = useState<{ bank: EmployeeBank | null } | null>(null);

  const names = useMemo(() => new Map((dir.data ?? []).map((e) => [e.id, e])), [dir.data]);
  // A manager at another office is not in the directory this person may read; read just the label.
  const otherManager = useEmployeeLabels([emp.data?.reporting_manager_id && !names.has(emp.data.reporting_manager_id) ? emp.data.reporting_manager_id : null]);

  if (emp.isLoading) return <div className="content-container space-y-4 p-4 sm:p-6 lg:p-8"><Skeleton className="h-28 w-full" /><Skeleton className="h-72 w-full" /></div>;
  const e = emp.data;
  if (!e) {
    return (
      <div className="content-container p-4 sm:p-6 lg:p-8">
        <EmptyState variant="error" title="This employee could not be found" description="The record may have been removed, or it is outside the people you are allowed to see."
          action={{ label: "Back to the Employee Master", onClick: () => nav("/employees") }} />
      </div>
    );
  }

  const isSelf = auth?.user.id === e.user_id;
  const canSeeBank = canEdit || isSelf || perms.can("payroll", "view");
  const bankRows = banks.data?.rows ?? [];
  const comp = completeness(e, bankRows.length > 0);
  const go = (t: string) => setSp({ tab: t }, { replace: true });
  const managerHere = e.reporting_manager_id ? names.get(e.reporting_manager_id) : undefined;
  const managerElsewhere = managerHere ? undefined : otherManager.data?.get(e.reporting_manager_id ?? "");
  const manager = managerHere ?? (managerElsewhere ? { id: "", full_name: managerElsewhere.full_name, designation_name: managerElsewhere.designation_name } : undefined);
  const managerOpenable = !!managerHere;
  const initials = e.full_name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  const current = CURRENT_STATUSES.includes(e.status);

  const checklistTarget: Record<string, () => void> = {
    dob: () => setSection("personal"), gender: () => setSection("personal"), address: () => setSection("personal"), emergency: () => setSection("personal"),
    pan: () => setSection("statutory"), manager: () => setSection("employment"), designation: () => setSection("employment"),
    bank: () => { go("finance"); if (!banks.data?.unavailable && canEdit) setBankDialog({ bank: null }); },
  };

  return (
    <div className="content-container space-y-5 p-4 sm:p-6 lg:p-8">
      <Link to="/employees" className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> Employee Master</Link>

      <header className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div className="flex min-w-0 items-center gap-4">
          <span className="flex size-16 shrink-0 items-center justify-center rounded-2xl text-xl font-bold text-white shadow-sm" style={{ background: "linear-gradient(135deg, var(--brand-green-deep), var(--brand-blue))" }}>{initials}</span>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-bold tracking-tight">{e.full_name}</h1>
            <p className="truncate text-sm text-muted-foreground">{e.designation_name ?? "No designation"} · {e.department_name ?? "No department"}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <StatChip tone="info">{e.employee_code}</StatChip>
              <StatChip tone={e.status === "confirmed" ? "success" : e.status === "on_notice" ? "warning" : current ? "info" : "neutral"}>{statusLabel(e.status)}</StatChip>
              <StatChip tone="neutral">{employmentTypeLabel(e.employment_type)}</StatChip>
              {e.user_status && e.user_status !== "active" && <StatChip tone="danger">{`Login ${e.user_status}`}</StatChip>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          {e.email && <a href={`mailto:${e.email}`} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-muted"><Mail className="size-3.5" />{e.email}</a>}
          {e.phone && <a href={`tel:${e.phone}`} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-muted"><Phone className="size-3.5" />{e.phone}</a>}
          {perms.allow("employees.delete", false) && perms.wired && <DeleteRecordButton table="employees" id={e.id} what="this employee" label="Remove employee" detail="They disappear from the employee list and their login is switched off. Their history is kept." onDone={() => nav("/employees")} />}
          {perms.can("users", "view") && <Link to="/users" className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-muted"><KeyRound className="size-3.5" />Login &amp; roles</Link>}
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Tabs value={tab} onValueChange={go} className="min-w-0">
          <TabsList className="h-auto w-full flex-wrap justify-start gap-1 bg-muted/60 p-1">
            <TabsTrigger value="overview" className="cursor-pointer">Overview</TabsTrigger>
            <TabsTrigger value="personal" className="cursor-pointer">Personal &amp; contact</TabsTrigger>
            <TabsTrigger value="employment" className="cursor-pointer">Employment</TabsTrigger>
            {canSeeBank && <TabsTrigger value="finance" className="cursor-pointer">Statutory &amp; bank</TabsTrigger>}
            <TabsTrigger value="team" className="cursor-pointer">Reporting line</TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="mt-4 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Fact icon={CalendarDays} k="With Borofirst" v={tenure(e.joined_on) ?? "Joining date not set"} sub={long(e.joined_on) ?? undefined} />
              <Fact icon={Building2} k="Branch" v={e.org_unit_name ?? "Not set"} sub={e.department_name ?? undefined} />
              <Fact icon={ArrowUp} k="Reports to" v={manager?.full_name ?? (e.reporting_manager_id ? "Outside your view" : "Not set")} sub={manager?.designation_name ?? undefined} />
              <Fact icon={Users2} k="Team below" v={String(line.data?.below.length ?? 0)} sub={`${(line.data?.below ?? []).filter((x) => x.depth === 1).length} direct reports`} />
            </div>
            {e.status === "probation" && e.probation_end_date && (() => {
              const d = Math.ceil((new Date(e.probation_end_date + "T00:00:00").getTime() - Date.now()) / 86_400_000);
              return (
                <div className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${d < 0 ? "border-danger-border bg-danger-bg text-danger" : d <= 30 ? "border-warning-border bg-warning-bg text-warning-fg" : "border-border bg-muted/40"}`}>
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <p>{d < 0 ? <><strong>Probation review is {-d} days overdue.</strong> Record the outcome — confirm, extend or not confirm — and update the status.</> : <>Probation ends on <strong>{long(e.probation_end_date)}</strong> ({d} days). The manager's review is due by then.</>}</p>
                </div>
              );
            })()}
            <div className="grid gap-4 md:grid-cols-2">
              <Card title="Contact" action={canEdit ? () => setSection("personal") : undefined}>
                <Row k="Work email" v={e.email} /><Row k="Mobile" v={e.phone} /><Row k="Personal email" v={e.personal_email} />
                <Row k="Emergency contact" v={e.emergency_contact_name ? `${e.emergency_contact_name}${e.emergency_contact_phone ? ` · ${e.emergency_contact_phone}` : ""}` : e.emergency_contact_phone} />
              </Card>
              <Card title="Employment" action={canEdit ? () => setSection("employment") : undefined}>
                <Row k="Employee code" v={<span className="font-mono">{e.employee_code}</span>} /><Row k="Type" v={employmentTypeLabel(e.employment_type)} />
                <Row k="Joined" v={long(e.joined_on)} /><Row k="Probation ends" v={long(e.probation_end_date)} /><Row k="Confirmed on" v={long(e.confirmed_on)} />
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="personal" className="mt-4">
            <Card title="Personal & contact details" action={canEdit ? () => setSection("personal") : undefined}>
              <Row k="Date of birth" v={long(e.date_of_birth)} /><Row k="Gender" v={label(GENDERS, e.gender)} /><Row k="Marital status" v={label(MARITAL, e.marital_status)} />
              <Row k="Work email" v={e.email} /><Row k="Personal email" v={e.personal_email} /><Row k="Mobile" v={e.phone} />
              <Row k="Emergency contact" v={e.emergency_contact_name} /><Row k="Emergency phone" v={e.emergency_contact_phone} />
              <Row k="Current address" v={e.current_address} /><Row k="Permanent address" v={e.permanent_address ?? (e.current_address ? "Same as current address" : null)} />
            </Card>
          </TabsContent>

          <TabsContent value="employment" className="mt-4">
            <Card title="Employment details" action={canEdit ? () => setSection("employment") : undefined}>
              <Row k="Employee code" v={<span className="font-mono">{e.employee_code}</span>} /><Row k="Status" v={statusLabel(e.status)} /><Row k="Employment type" v={employmentTypeLabel(e.employment_type)} />
              <Row k="Department" v={e.department_name} /><Row k="Designation" v={e.designation_name} /><Row k="Branch" v={e.org_unit_name} />
              <Row k="Reporting manager" v={manager ? (managerOpenable ? <Link className="text-primary hover:underline" to={`/employees/${manager.id}`}>{manager.full_name}</Link> : manager.full_name) : e.reporting_manager_id ? "Outside your view" : null} />
              <Row k="Date of joining" v={long(e.joined_on)} /><Row k="Probation ends" v={long(e.probation_end_date)} /><Row k="Confirmed on" v={long(e.confirmed_on)} /><Row k="Last working day" v={long(e.exit_date)} />
            </Card>
          </TabsContent>

          {canSeeBank && (
            <TabsContent value="finance" className="mt-4 space-y-4">
              <Card title="Statutory identifiers" icon={<ShieldCheck className="size-4 text-primary" />} action={canEdit ? () => setSection("statutory") : undefined}>
                <Row k="PAN" v={e.pan ? <span className="font-mono">{e.pan}</span> : null} /><Row k="Aadhaar (last 4)" v={e.aadhaar_last4 ? <span className="font-mono">•••• •••• {e.aadhaar_last4}</span> : null} />
                <Row k="UAN (PF)" v={e.uan ? <span className="font-mono">{e.uan}</span> : null} /><Row k="ESIC number" v={e.esic_number ? <span className="font-mono">{e.esic_number}</span> : null} />
              </Card>
              <SalaryAccounts employeeId={e.id} employeeName={e.full_name} rows={bankRows} unavailable={!!banks.data?.unavailable} loading={banks.isLoading}
                canEdit={canEdit} onEdit={(bank) => setBankDialog({ bank })} />
            </TabsContent>
          )}

          <TabsContent value="team" className="mt-4 space-y-4">
            <Card title="Reports up to" icon={<ArrowUp className="size-4 text-primary" />}>
              {(line.data?.above ?? []).length === 0 ? <p className="text-sm text-muted-foreground">{e.reporting_manager_id ? "Reporting line not available." : "No reporting manager is set, so this person is at the top of their line."}</p> : (
                <ol className="space-y-1.5">
                  {line.data!.above.map((l) => {
                    const p = names.get(l.employee_id);
                    return <li key={l.employee_id} className="flex items-center justify-between gap-3 text-sm"><span className="flex items-center gap-2"><span className="flex size-6 items-center justify-center rounded-full bg-muted text-[10px] font-semibold">{l.depth}</span>{p ? <Link className="font-medium text-primary hover:underline" to={`/employees/${p.id}`}>{p.full_name}</Link> : "Outside your view"}</span><span className="text-xs text-muted-foreground">{p?.designation_name ?? ""}</span></li>;
                  })}
                </ol>
              )}
            </Card>
            <Card title={`Team below (${line.data?.below.length ?? 0})`} icon={<Users2 className="size-4 text-primary" />}>
              {(line.data?.below ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Nobody reports to this person.</p> : (
                <ul className="divide-y divide-border">
                  {line.data!.below.slice(0, 60).map((l) => {
                    const p = names.get(l.employee_id);
                    return <li key={l.employee_id} className="flex items-center justify-between gap-3 py-2 text-sm"><span>{p ? <Link className="font-medium text-primary hover:underline" to={`/employees/${p.id}`}>{p.full_name}</Link> : "Outside your view"}<span className="ml-2 text-xs text-muted-foreground">{p?.designation_name ?? ""}</span></span><span className="text-xs text-muted-foreground">{l.depth === 1 ? "Direct report" : `${l.depth} levels down`}</span></li>;
                  })}
                </ul>
              )}
            </Card>
          </TabsContent>
        </Tabs>

        <aside aria-label="Record completeness" className="h-fit rounded-2xl border border-border bg-card p-4 shadow-sm lg:sticky lg:top-4">
          <div className="mb-3 flex items-center justify-between"><h2 className="flex items-center gap-2 text-sm font-semibold"><UserRound className="size-4 text-primary" /> Record completeness</h2><span className="text-xs tabular-nums text-muted-foreground">{comp.done}/{comp.total}</span></div>
          <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={comp.done} aria-valuemin={0} aria-valuemax={comp.total}><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(comp.done / comp.total) * 100}%` }} /></div>
          <ul className="space-y-0.5">
            {comp.checks.map((c) => (
              <li key={c.key}>
                <button type="button" disabled={c.done || !canEdit} onClick={checklistTarget[c.key]} className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg p-2 text-left text-sm transition-colors enabled:hover:bg-muted/60 disabled:cursor-default">
                  {c.done ? <CheckCircle2 className="size-4 shrink-0 text-success" aria-label="Done" /> : <Circle className="size-4 shrink-0 text-muted-foreground" aria-label="Missing" />}
                  <span className={c.done ? "text-muted-foreground" : "font-medium"}>{c.label}</span>
                  {!c.done && canEdit && <span className="ml-auto text-[11px] text-primary">Add</span>}
                </button>
              </li>
            ))}
          </ul>
          <p className={`mt-3 rounded-lg px-3 py-2 text-xs ${comp.done === comp.total ? "bg-success-bg text-success" : "bg-muted text-muted-foreground"}`}>
            {comp.done === comp.total ? "This record is complete." : "Complete records are needed for payroll, statutory filing and audits."}
          </p>
        </aside>
      </div>

      {section && <EmployeeEditDialog open onClose={() => setSection(null)} employee={e} section={section} />}
      {bankDialog && <BankDialog open onClose={() => setBankDialog(null)} employeeId={e.id} employeeName={e.full_name} bank={bankDialog.bank} />}
    </div>
  );
}

function SalaryAccounts({ employeeName, rows, unavailable, loading, canEdit, onEdit }: {
  employeeId: string; employeeName: string; rows: EmployeeBank[]; unavailable: boolean; loading: boolean; canEdit: boolean; onEdit: (b: EmployeeBank | null) => void;
}) {
  const verify = useVerifyEmployeeBank();
  const remove = useRemoveEmployeeBank();
  const [reveal, setReveal] = useState<string | null>(null);
  const [removing, setRemoving] = useState<EmployeeBank | null>(null);

  return (
    <Card title="Salary bank account" icon={<Landmark className="size-4 text-primary" />} action={canEdit && !unavailable && rows.length === 0 ? () => onEdit(null) : undefined} actionLabel="Add account">
      {loading ? <Skeleton className="h-20 w-full" /> : unavailable ? (
        <p className="rounded-lg border border-warning-border bg-warning-bg p-3 text-sm text-warning-fg">Salary accounts need the latest database update (migration 0084). Until it is applied the account cannot be stored.</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No salary account on file for {employeeName}. It is needed before salary or reimbursements can be paid.</p>
      ) : rows.map((b) => (
        <div key={b.id} className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <StatChip tone={b.is_verified ? "success" : "warning"}>{b.is_verified ? "Verified" : "Not verified"}</StatChip>
            {b.is_primary && <StatChip tone="info">Primary</StatChip>}
            {b.is_verified && b.verified_at && <span className="text-xs text-muted-foreground">on {new Date(b.verified_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span>}
          </div>
          <dl className="space-y-2.5">
            <Row k="Account holder" v={b.account_holder_name} /><Row k="Bank" v={`${b.bank_name}${b.branch_name ? ` — ${b.branch_name}` : ""}`} />
            <Row k="Account number" v={<span className="inline-flex items-center gap-2 font-mono">{reveal === b.id ? b.account_number : maskAccount(b.account_number)}<button type="button" className="cursor-pointer text-muted-foreground hover:text-foreground" aria-label={reveal === b.id ? "Hide account number" : "Show account number"} onClick={() => setReveal(reveal === b.id ? null : b.id)}>{reveal === b.id ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}</button></span>} />
            <Row k="IFSC" v={<span className="font-mono">{b.ifsc_code}</span>} /><Row k="Type" v={b.account_type.replace(/^./, (c) => c.toUpperCase())} />
          </dl>
          {canEdit && (
            <div className="flex flex-wrap gap-2 pt-1">
              <Button size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer" onClick={() => onEdit(b)}><Pencil className="size-3.5" /> Edit</Button>
              <Button size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer" disabled={verify.isPending}
                onClick={() => verify.mutate({ id: b.id, verified: !b.is_verified }, { onSuccess: () => notify.success(b.is_verified ? "Marked as not verified" : "Account verified"), onError: (e) => notify.error(e, "Could not update") })}>
                <BadgeCheck className="size-3.5" /> {b.is_verified ? "Mark not verified" : "Mark verified"}
              </Button>
              <Button size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer text-danger hover:text-danger" onClick={() => setRemoving(b)}><Trash2 className="size-3.5" /> Remove</Button>
            </div>
          )}
        </div>
      ))}
      <AlertDialog open={!!removing} onOpenChange={(o) => { if (!o) setRemoving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Remove this salary account?</AlertDialogTitle><AlertDialogDescription>Salary cannot be paid until a new account is added. Past payslips keep the account they were paid to.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer">Cancel</AlertDialogCancel>
            <AlertDialogAction className="cursor-pointer bg-danger text-white hover:bg-danger/90" onClick={() => removing && remove.mutate(removing.id, { onSuccess: () => notify.success("Account removed"), onError: (e) => notify.error(e, "Could not remove account") })}>Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function Fact({ icon: Icon, k, v, sub }: { icon: typeof Mail; k: string; v: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <p className="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="size-3.5" />{k}</p>
      <p className="truncate text-sm font-semibold">{v}</p>
      {sub && <p className="truncate text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

function Card({ title, icon, action, actionLabel = "Edit", children }: { title: string; icon?: React.ReactNode; action?: () => void; actionLabel?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">{icon}{title}</h3>
        {action && <Button size="sm" variant="outline" className="h-7 gap-1.5 px-2.5 text-xs cursor-pointer" onClick={action}><Pencil className="size-3" /> {actionLabel}</Button>}
      </div>
      <div className="space-y-2.5">{children}</div>
    </section>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  const empty = v === null || v === undefined || v === "";
  return (
    <div className="flex items-start justify-between gap-4 text-sm">
      <span className="shrink-0 text-muted-foreground">{k}</span>
      <span className={`min-w-0 text-right ${empty ? "text-muted-foreground/70" : "font-medium"}`}>{empty ? "Not recorded" : v}</span>
    </div>
  );
}
