/**
 * Screen engine — renders any declared screen (see types.ts): register (list +
 * add/edit/actions), overview (live totals + recent records), report (grouped
 * figures) and tabbed combinations.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { Suspense, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, ArrowRight, DatabaseZap, Pencil } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, type Column } from "@/components/ui/data-table.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { SmoothTabs } from "@/components/ui/smooth-tabs.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { Combobox } from "@/components/ui/combobox.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { FormModal, FormFooter, FormError, Field as Wrap } from "@/components/ui/form-modal.tsx";
import { requireSupabase } from "@/supabase/client.ts";
import { assertUpdated, formatCurrency } from "@/data/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { notify } from "@/lib/toast.ts";
import { fillEmployeeNames } from "./names.ts";
import { navIcon } from "@/lib/nav-icons.ts";
import { usePermissions, useAuthContext } from "@/hooks/use-iam.ts";
import { useMyCompanyId } from "@/data/org.ts";
import type { Col, Ctx, Field, Overview, Register, Report, Row, RowAction, Screen } from "./types.ts";

import { branchTeamCategoryIds, channelOnly } from "@/data/partners.ts";
// ── helpers ──────────────────────────────────────────────────────────────────

export const get = (r: Row, key: string): any => key.split(".").reduce((a: any, k) => (a == null ? a : Array.isArray(a) ? a[0]?.[k] : a[k]), r);
const label = (s: string) => s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const fmtDate = (v: string, time = false) => {
  const d = new Date(v.length === 10 ? v + "T00:00:00" : v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleString("en-IN", time ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" });
};
const raw = (r: Row, c: Col) => (c.value ? c.value(r) : get(r, c.key));
export function render(r: Row, c: Col) {
  const v = raw(r, c) as any;
  if (v === null || v === undefined || v === "") return <span className="text-muted-foreground">—</span>;
  switch (c.type) {
    case "money": return <span className="tabular-nums">{formatCurrency(Number(v))}</span>;
    case "date": return fmtDate(String(v));
    case "datetime": return fmtDate(String(v), true);
    case "badge": return <StatusChip status={String(v)} size="sm" />;
    case "bool": return v ? "Yes" : "No";
    case "percent": return `${Number(v)}%`;
    case "number": return <span className="tabular-nums">{Number(v).toLocaleString("en-IN")}</span>;
    default: return <span className="line-clamp-2 max-w-[22rem]">{String(v)}</span>;
  }
}
const toColumns = (cols: Col[]): Column<Row>[] =>
  cols.map((c) => ({
    id: c.key, header: c.label, sortable: true, hidden: c.hide,
    align: c.type === "money" || c.type === "number" || c.type === "percent" ? "right" : "left",
    value: (r) => { const v = raw(r, c) as any; return v == null ? null : typeof v === "number" ? v : String(v); },
    cell: (r) => render(r, c),
  }));

const missingTable = (e: any) => e && (e.code === "PGRST205" || e.code === "42P01");

export function NeedsUpdate() {
  return (
    <div role="note" className="flex items-start gap-3 rounded-xl border border-warning-border bg-warning-bg p-4 text-sm text-warning-fg">
      <DatabaseZap className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <p><strong>This screen needs a database update.</strong> Run the latest SQL file in the <span className="font-mono">release</span> folder in Supabase → SQL Editor, then refresh. Nothing else is affected until then.</p>
    </div>
  );
}

export function useCtx(): Ctx | null {
  const auth = useAuthContext();
  const company = useMyCompanyId();
  return useMemo(() => {
    if (!auth || !company.data) return null;
    const sb = requireSupabase() as any;
    const call = async <T,>(fn: string, args: Record<string, unknown> = {}) => {
      const { data, error } = await sb.rpc(fn, args);
      if (error) throw toAppError(error);
      return data as T;
    };
    return {
      sb, call,
      companyId: company.data,
      userId: auth.user.id,
      employeeId: auth.employee?.id ?? null,
      today: new Date().toISOString().slice(0, 10),
      // app_next_number() lets ordinary staff draw a number. Until the database
      // update is run it is missing, and only administrators can number directly.
      nextNumber: async (series: string) => {
        const { data, error } = await sb.rpc("app_next_number", { p_series: series });
        if (!error) return data as string;
        if (error.code !== "PGRST202" && error.code !== "42883") throw toAppError(error);
        return call<string>("next_business_number", { p_company_id: company.data, p_series_type: series, p_financial_year: null, p_org_unit_id: null });
      },
    } satisfies Ctx;
  }, [auth, company.data]);
}

/**
 * The database answers at most 1,000 rows a request, so a list or a total built from one request is silently
 * wrong past that. When the first page is full, read the rest page by page in a stable order.
 */
async function fetchRows(table: string, select: string, where?: (q: any) => any, order?: [string, boolean], limit = 20000): Promise<Row[]> {
  const rows = await fetchRowsRaw(table, select, where, order, limit);
  await fillEmployeeNames(rows);   // a person the viewer may not open still shows by name, not by employee code
  return rows;
}

async function fetchRowsRaw(table: string, select: string, where?: (q: any) => any, order?: [string, boolean], limit = 20000): Promise<Row[]> {
  const build = (stable: boolean) => {
    let q: any = (requireSupabase() as any).from(table).select(select);
    if (where) q = where(q);
    if (order) q = q.order(order[0], { ascending: order[1], nullsFirst: false });
    if (stable) q = q.order("id", { ascending: true });
    return q;
  };
  const PAGE = 1000;
  const { data, error } = await build(false).range(0, Math.min(limit, PAGE) - 1);
  if (error) {
    if (missingTable(error)) throw Object.assign(new Error("needs-update"), { needsUpdate: true });
    throw toAppError(error);
  }
  const first = (data ?? []) as Row[];
  if (first.length < PAGE || limit <= PAGE) return first;
  const all: Row[] = [];
  for (let from = 0; from < limit; from += PAGE) {
    const r = await build(true).range(from, Math.min(from + PAGE, limit) - 1);
    if (r.error) return first; // no id column to page by: keep the first page rather than fail
    all.push(...((r.data ?? []) as Row[]));
    if ((r.data ?? []).length < PAGE) break;
  }
  return all;
}

// ── generic form ─────────────────────────────────────────────────────────────

function LookupInput({ field, value, onChange }: { field: Field; value: string; onChange: (v: string) => void }) {
  const l = field.lookup!;
  const q = useQuery({
    queryKey: ["lookup", l.table, l.select],
    queryFn: () => fetchRows(l.table, l.select, l.filter, undefined, 1000),
  });
  const options = useMemo(
    () => (q.data ?? []).map((r) => ({ value: String(r[l.value ?? "id"]), label: l.label(r) || "—", hint: l.hint?.(r) })).sort((a, b) => a.label.localeCompare(b.label)),
    [q.data, l],
  );
  return <Combobox options={options} value={value} onChange={onChange} loading={q.isLoading} placeholder={`Select ${field.label.toLowerCase()}`} searchPlaceholder="Search…" emptyText="Nothing to choose yet." />;
}

export function initialValues(fields: Field[], ctx: Ctx, row?: Row): Row {
  const v: Row = {};
  for (const f of fields) {
    if (row) {
      const x = row[f.name];
      v[f.name] = f.type === "bool" ? !!x : f.type === "datetime" && x ? String(x).slice(0, 16) : x ?? "";
    } else {
      const d = typeof f.default === "function" ? (f.default as (c: Ctx) => unknown)(ctx) : f.default;
      v[f.name] = d ?? (f.type === "bool" ? false : "");
    }
  }
  return v;
}

export function checkValues(fields: Field[], v: Row): Record<string, string> {
  const e: Record<string, string> = {};
  for (const f of fields) {
    const x = v[f.name];
    const empty = x === "" || x === null || x === undefined;
    if (f.required && f.type !== "bool" && empty) { e[f.name] = `${f.label} is required`; continue; }
    if (empty) continue;
    if ((f.type === "number" || f.type === "money") && (!Number.isFinite(Number(x)) || Number(x) < 0)) e[f.name] = "Enter a number (zero or more)";
    if (f.type === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(x))) e[f.name] = "Enter a valid email";
    if (f.type === "phone" && !/^[6-9][0-9]{9}$/.test(String(x).replace(/\D/g, "").replace(/^91(?=\d{10}$)/, ""))) e[f.name] = "Enter a 10-digit mobile number";
  }
  return e;
}

export function cleanValues(fields: Field[], v: Row): Row {
  const out: Row = {};
  for (const f of fields) {
    let x = v[f.name];
    if (f.type === "bool") { out[f.name] = !!x; continue; }
    if (typeof x === "string") x = x.trim();
    if (x === "" || x === undefined) { out[f.name] = null; continue; }
    if (f.type === "number" || f.type === "money") x = Number(x);
    if (f.type === "datetime") x = new Date(x).toISOString();
    if (f.type === "phone") x = String(x).replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
    out[f.name] = x;
  }
  return out;
}

export function FieldInputs({ fields, values, errors, set }: { fields: Field[]; values: Row; errors: Record<string, string>; set: (n: string, v: unknown) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {fields.map((f) => {
        const v = values[f.name] ?? "";
        const full = f.full || f.type === "textarea";
        if (f.type === "bool") {
          return (
            <label key={f.name} className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border p-3 text-sm ${errors[f.name] ? "border-danger" : "border-border"} ${full ? "sm:col-span-2" : ""}`}>
              <span>
                <span className="font-medium">{f.label}</span>
                {errors[f.name] && <span role="alert" className="block text-xs text-danger">{errors[f.name]}</span>}
              </span>
              <Switch checked={!!v} onCheckedChange={(c) => set(f.name, c)} />
            </label>
          );
        }
        return (
          <Wrap key={f.name} label={f.label} required={f.required} error={errors[f.name]} hint={f.hint} className={full ? "sm:col-span-2" : ""}>
            {f.type === "textarea" ? (
              <Textarea value={v} onChange={(e) => set(f.name, e.target.value)} placeholder={f.placeholder} className="min-h-20 text-sm" aria-invalid={!!errors[f.name]} />
            ) : f.type === "select" ? (
              <Select value={v ? String(v) : "__none"} onValueChange={(x) => set(f.name, x === "__none" ? "" : x)}>
                <SelectTrigger className="h-9 w-full text-sm" aria-invalid={!!errors[f.name]}><SelectValue /></SelectTrigger>
                <SelectContent className="max-h-64">
                  <SelectItem value="__none">{f.required ? "Select…" : "Not set"}</SelectItem>
                  {(f.options ?? []).map((o) => { const [val, lab] = Array.isArray(o) ? o : [o, label(o)]; return <SelectItem key={val} value={val}>{lab}</SelectItem>; })}
                </SelectContent>
              </Select>
            ) : f.type === "lookup" ? (
              <LookupInput field={f} value={String(v)} onChange={(x) => set(f.name, x)} />
            ) : (
              <Input
                value={v} onChange={(e) => set(f.name, e.target.value)} placeholder={f.placeholder} autoComplete="off" className="h-9 text-sm" aria-invalid={!!errors[f.name]}
                type={f.type === "date" ? "date" : f.type === "datetime" ? "datetime-local" : "text"}
                inputMode={f.type === "number" || f.type === "money" ? "decimal" : f.type === "phone" ? "tel" : undefined}
              />
            )}
          </Wrap>
        );
      })}
    </div>
  );
}

/** A pop-up form: validates, runs `submit`, shows the database's answer inline. */
export function FormDialog({ title, subtitle, fields, ctx, row, defaults, validate, submit, onClose, cta = "Save", extra }: {
  title: string; subtitle?: string; fields: Field[]; ctx: Ctx; row?: Row; /** Starting values for a NEW record. */ defaults?: Row; validate?: (v: Row, row?: Row) => Record<string, string | undefined>;
  submit: (clean: Row) => Promise<void>; onClose: () => void; cta?: string; extra?: React.ReactNode;
}) {
  const [values, setValues] = useState<Row>(() => ({ ...initialValues(fields, ctx, row), ...(row ? {} : defaults ?? {}) }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (n: string, v: unknown) => { setValues((x) => ({ ...x, [n]: v })); setErrors((e) => ({ ...e, [n]: "" })); };

  const go = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setError(null);
    const errs = Object.fromEntries(
      Object.entries({ ...checkValues(fields, values), ...(validate?.(values, row) ?? {}) }).filter(([, m]) => !!m),
    ) as Record<string, string>;
    setErrors(errs);
    if (Object.values(errs).some(Boolean)) { setError("Please fix the highlighted fields."); return; }
    setBusy(true);
    try {
      await submit(cleanValues(fields, values));
      onClose();
    } catch (e) {
      setError(toAppError(e).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormModal open onClose={onClose} busy={busy} size={fields.length > 6 ? "lg" : "md"} title={title} subtitle={subtitle} icon={Pencil}>
      <form onSubmit={(e) => void go(e)} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {error && <FormError>{error}</FormError>}
        {extra}
        <FieldInputs fields={fields} values={values} errors={errors} set={set} />
        <FormFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy} className="flex-1 cursor-pointer">Cancel</Button>
          <Button type="submit" disabled={busy} className="flex-1 cursor-pointer">{busy ? "Saving…" : cta}</Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}

// ── register ─────────────────────────────────────────────────────────────────

export type Gate = (codes: string[] | undefined, fallback: boolean) => boolean;

export function RegisterView({ view, name, canWrite, gate, wired, createPerms, removePerms }: { view: Register; name: string; canWrite: boolean; gate: Gate; wired: boolean; createPerms?: string[]; removePerms?: string[] }) {
  const ctx = useCtx();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const key = ["screen", view.table, view.select ?? "*", name];
  const q = useQuery({ queryKey: key, queryFn: () => fetchRows(view.table, view.select ?? "*", view.where, view.order ?? ["created_at", false]), retry: false });
  const [tab, setTab] = useState(view.tabs?.[0]?.id ?? "all");
  const [groupTab, setGroupTab] = useState("all");
  const gt = view.groupTabs;
  const groupExtra = useQuery({
    queryKey: ["lookup", gt?.extra?.table, gt?.extra?.select],
    enabled: !!gt?.extra,
    queryFn: () => fetchRows(gt!.extra!.table, gt!.extra!.select, gt!.extra!.filter, undefined, 1000),
  });
  const groups = useMemo(() => {
    if (!gt) return [];
    const map = new Map<string, { id: string; label: string; count: number; offered: boolean }>();
    for (const r of groupExtra.data ?? []) {
      const id = String(r[gt.extra!.value ?? "id"]);
      map.set(id, { id, label: gt.extra!.label(r) || "—", count: 0, offered: true });
    }
    for (const r of q.data ?? []) {
      const g = gt.of(r);
      if (!g) continue;
      const cur = map.get(g.id) ?? { id: g.id, label: g.label, count: 0, offered: false };
      cur.count += 1;
      map.set(g.id, cur);
    }
    // groups that have rows first, then empty ones; within each, the ones you can still add to before the others (e.g. removed departments)
    return [...map.values()].sort((a, b) => Number(b.count > 0) - Number(a.count > 0) || Number(b.offered) - Number(a.offered) || a.label.localeCompare(b.label));
  }, [gt, groupExtra.data, q.data]);
  const activeGroup = groupTab === "all" || groups.some((g) => g.id === groupTab) ? groupTab : "all";
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [acting, setActing] = useState<{ action: RowAction; row: Row } | null>(null);
  const [removing, setRemoving] = useState<Row | null>(null);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["screen"] }); void qc.invalidateQueries({ queryKey: ["lookup"] }); };

  const run = useMutation({
    mutationFn: async ({ action, row, values }: { action: RowAction; row: Row; values: Row }) => { await action.run(row, values, ctx!); },
    onSuccess: (_d, v) => { notify.success(v.action.done ?? `${v.action.label}: done`); refresh(); },
  });

  const rows = useMemo(() => {
    let data = q.data;
    if (data && gt && activeGroup !== "all") data = data.filter((r) => gt.of(r)?.id === activeGroup);
    const t = view.tabs?.find((x) => x.id === tab);
    if (!data || !t?.filter) return data;
    return data.filter((r) => t.filter!(r, { employeeId: ctx?.employeeId ?? null, today: new Date().toISOString().slice(0, 10) }));
  }, [q.data, tab, view.tabs, ctx?.employeeId, gt, activeGroup]);

  if ((q.error as any)?.needsUpdate) return <NeedsUpdate />;

  const editable = canWrite && !!view.fields && view.editable !== false;
  const canCreate = gate(view.createPerms ?? createPerms, canWrite);
  // A removal that did not exist before the database rules (removeNeedsWiring) stays hidden until they are installed.
  const canRemove = !!view.remove && !(view.removeNeedsWiring && !wired) && gate(view.removePerms ?? removePerms, canWrite);
  const formFields = (isNew: boolean) => (view.fields ?? []).filter((f) => (isNew ? !f.editOnly : !f.createOnly) && gate(f.perms, true));
  const rowActions = (view.actions ?? []).filter((a) => gate(a.perms, canWrite));

  const save = async (values: Row) => {
    const isNew = editing === "new";
    const existing = isNew ? undefined : (editing as Row);
    if (isNew && view.create) { await view.create(values, ctx!); }
    else {
      const payload = view.prepare ? await view.prepare(values, ctx!, existing) : values;
      if (isNew) {
        const { error } = await ctx!.sb.from(view.table).insert(payload);
        if (error) throw toAppError(error);
      } else {
        const { data, error } = await ctx!.sb.from(view.table).update(payload).eq("id", existing!.id).select("id");
        if (error) throw toAppError(error);
        assertUpdated(data as unknown[] | null);
      }
    }
    notify.success(isNew ? `${name}: added` : `${name}: saved`);
    refresh();
  };

  const remove = async (row: Row) => {
    try {
      const base = ctx!.sb.from(view.table);
      const { data, error } = view.remove === "soft"
        ? await base.update({ deleted_at: new Date().toISOString() }).eq("id", row.id).select("id")
        : await base.delete().eq("id", row.id).select("id");
      if (error) throw toAppError(error);
      assertUpdated(data as unknown[] | null, "this record");
      notify.success("Removed");
      refresh();
    } catch (e) {
      const msg = toAppError(e).message;
      notify.error(/still use it/i.test(msg) && view.removeInUseHint ? `${msg} ${view.removeInUseHint}` : e, "Could not remove");
    }
  };

  const [wizardOpen, setWizardOpen] = useState(false);
  const Wizard = view.createWith;
  const hasRowTools = (canWrite && editable) || canRemove || rowActions.length > 0;

  return (
    <div className="space-y-5">
      {view.stats && (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {view.stats.map((s) => <StatCard key={s.label} label={s.label} value={q.data ? s.value(q.data) : "—"} tone={s.tone ?? "info"} />)}
        </div>
      )}
      {view.note && <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">{view.note}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {view.tabs ? <ScopeTabs scopes={view.tabs.map((t) => ({ id: t.id, label: t.label }))} value={tab} onChange={setTab} />
          : gt ? <SmoothTabs
              className="min-w-[16rem] flex-1" label={gt.label ?? "Filter"}
              scopes={[{ id: "all", label: gt.allLabel, count: q.data?.length ?? 0 }, ...groups.map((g) => ({ id: g.id, label: g.label, count: g.count }))]}
              value={activeGroup} onChange={setGroupTab} />
          : <span />}
        {canCreate && view.createLink && view.addLabel && (
          <Button size="sm" data-testid="screen-add" className="gap-1.5 text-xs cursor-pointer" disabled={!ctx} onClick={() => navigate(view.createLink!)}><Plus className="size-3.5" /> {view.addLabel}</Button>
        )}
        {canCreate && !view.createLink && Wizard && view.addLabel && (
          <Button size="sm" data-testid="screen-add" className="gap-1.5 text-xs cursor-pointer" disabled={!ctx} onClick={() => setWizardOpen(true)}><Plus className="size-3.5" /> {view.addLabel}</Button>
        )}
        {canCreate && !view.createLink && !Wizard && view.fields && view.addLabel && (
          <Button size="sm" data-testid="screen-add" className="gap-1.5 text-xs cursor-pointer" disabled={!ctx} onClick={() => setEditing("new")}><Plus className="size-3.5" /> {view.addLabel}</Button>
        )}
      </div>
      <DataTable
        data={rows}
        columns={toColumns(view.columns)}
        getRowId={(r) => String(r.id)}
        isLoading={q.isLoading}
        error={q.error as Error | null}
        onRetry={() => void q.refetch()}
        caption={name}
        searchPlaceholder="Search…"
        exportFileName={name.toLowerCase().replace(/\W+/g, "-")}
        onRowClick={editable ? (r) => setEditing(r) : undefined}
        rowActions={hasRowTools ? (r) => (
          <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
            {rowActions.filter((a) => a.show?.(r) ?? true).map((a) => (
              <Button key={a.label} size="sm" variant="outline" className={`h-7 px-2.5 text-xs cursor-pointer ${a.danger ? "text-danger hover:text-danger" : ""}`} disabled={run.isPending || !ctx}
                onClick={() => { if (a.fields || a.confirm) setActing({ action: a, row: r }); else run.mutate({ action: a, row: r, values: {} }, { onError: (e) => notify.error(e, `${a.label} failed`) }); }}>
                {a.label}
              </Button>
            ))}
            {editable && <Button size="icon" variant="ghost" aria-label="Edit" className="size-7 cursor-pointer" onClick={() => setEditing(r)}><Pencil className="size-3.5" /></Button>}
            {canRemove && <Button size="icon" variant="ghost" aria-label="Remove" className="size-7 cursor-pointer text-danger hover:text-danger" onClick={() => setRemoving(r)}><Trash2 className="size-3.5" /></Button>}
          </div>
        ) : undefined}
        emptyState={
          <EmptyState variant="first-run" size="sm" title="Nothing here yet" description={view.emptyText ?? "Records will appear here as they are added."}
            action={canCreate && view.addLabel && view.fields ? { label: view.addLabel, onClick: () => setEditing("new"), icon: Plus } : undefined} />
        }
      />

      {Wizard && wizardOpen && (
        <Suspense fallback={null}>
          <Wizard open onClose={() => setWizardOpen(false)} onCreated={refresh} />
        </Suspense>
      )}

      {editing && ctx && view.fields && (
        <FormDialog
          title={editing === "new" ? view.addLabel ?? `Add ${name}` : `Edit ${name.toLowerCase()}`}
          fields={formFields(editing === "new")} ctx={ctx} row={editing === "new" ? undefined : editing}
          defaults={editing === "new" && gt?.defaultField && activeGroup !== "all" && groups.find((g) => g.id === activeGroup)?.offered ? { [gt.defaultField]: activeGroup } : undefined}
          validate={view.validate} submit={save} onClose={() => setEditing(null)}
        />
      )}

      {acting?.action.fields && ctx && (
        <FormDialog title={acting.action.label} fields={acting.action.fields} ctx={ctx} cta={acting.action.label} onClose={() => setActing(null)}
          submit={async (values) => { await acting.action.run(acting.row, values, ctx); notify.success(acting.action.done ?? `${acting.action.label}: done`); refresh(); }} />
      )}

      <AlertDialog open={!!acting && !acting.action.fields} onOpenChange={(o) => { if (!o) setActing(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>{acting?.action.label}?</AlertDialogTitle><AlertDialogDescription>{acting?.action.confirm}</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer">Cancel</AlertDialogCancel>
            <AlertDialogAction className="cursor-pointer" onClick={() => acting && run.mutate({ ...acting, values: {} }, { onError: (e) => notify.error(e, "Could not complete") })}>Confirm</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!removing} onOpenChange={(o) => { if (!o) setRemoving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Remove this record?</AlertDialogTitle><AlertDialogDescription>It disappears from this list. This cannot be undone from the screen.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer">Cancel</AlertDialogCancel>
            <AlertDialogAction className="cursor-pointer bg-danger text-white hover:bg-danger/90" onClick={() => removing && void remove(removing)}>Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ── overview ─────────────────────────────────────────────────────────────────

function OverviewStat({ s }: { s: Overview["stats"][number] }) {
  const q = useQuery({
    queryKey: ["screen", "count", s.table, s.label],
    queryFn: async () => {
      let x: any = (requireSupabase() as any).from(s.table).select("*", { count: "exact", head: true });
      if (s.where) x = s.where(x);
      if (s.channelOnly) { const only = channelOnly(await branchTeamCategoryIds()); if (only) x = x.or(only); }
      const { count, error } = await x;
      if (error) throw toAppError(error);
      return count ?? 0;
    },
  });
  const card = <StatCard label={s.label} value={q.isLoading ? "…" : q.error ? "—" : q.data!} tone={s.tone ?? "info"} />;
  return s.to ? <Link to={s.to} className="block rounded-xl focus-visible:outline-2 focus-visible:outline-ring">{card}</Link> : card;
}

function OverviewPanel({ p }: { p: Overview["panels"][number] }) {
  const q = useQuery({
    queryKey: ["screen", "panel", p.table, p.title],
    queryFn: async () => {
      const only = p.channelOnly ? channelOnly(await branchTeamCategoryIds()) : null;
      return fetchRows(p.table, p.select, only ? (x: any) => (p.where ? p.where(x) : x).or(only) : p.where, p.order ?? ["created_at", false], 8);
    },
    retry: false,
  });
  return (
    <section className="rounded-xl border border-border bg-card">
      <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <h2 className="text-sm font-semibold">{p.title}</h2>
        {p.to && <Link to={p.to} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">Open <ArrowRight className="size-3" /></Link>}
      </header>
      {q.isLoading ? <div className="p-4"><Skeleton className="h-24 w-full" /></div> : q.error ? <p className="p-4 text-sm text-muted-foreground">Could not load this list.</p> : !q.data?.length ? (
        <p className="p-4 text-sm text-muted-foreground">Nothing yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground">{p.columns.map((c) => <th key={c.key} className="px-4 py-2 font-medium">{c.label}</th>)}</tr></thead>
            <tbody>{q.data.map((r) => <tr key={r.id} className="border-t border-border">{p.columns.map((c) => <td key={c.key} className="px-4 py-2 align-top">{render(r, c)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function OverviewView({ view }: { view: Overview }) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">{view.stats.map((s) => <OverviewStat key={s.label} s={s} />)}</div>
      <div className="grid gap-4 xl:grid-cols-2">{view.panels.map((p) => <OverviewPanel key={p.title} p={p} />)}</div>
    </div>
  );
}

// ── report ───────────────────────────────────────────────────────────────────

export function ReportView({ view, name }: { view: Report; name: string }) {
  const q = useQuery({ queryKey: ["screen", "report", view.table, view.select, name], queryFn: () => fetchRows(view.table, view.select, view.where, undefined, 20000), retry: false });
  const [groupId, setGroup] = useState(view.groups[0]!.id);
  const group = view.groups.find((g) => g.id === groupId) ?? view.groups[0]!;
  const rows = useMemo(() => {
    const m = new Map<string, Row[]>();
    for (const r of q.data ?? []) { const k = group.key(r) || "Not set"; m.set(k, [...(m.get(k) ?? []), r]); }
    return [...m.entries()].map(([k, list]) => {
      const o: Row = { id: k, group: k };
      view.metrics.forEach((mt, i) => { o[`m${i}`] = mt.calc(list); });
      return o;
    }).sort((a, b) => Number(b.m0) - Number(a.m0));
  }, [q.data, group, view.metrics]);

  if ((q.error as any)?.needsUpdate) return <NeedsUpdate />;
  const columns: Col[] = [
    { key: "group", label: group.label },
    ...view.metrics.map((m, i): Col => ({ key: `m${i}`, label: m.label, type: m.money ? "money" : m.percent ? "percent" : "number" })),
  ];
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {view.metrics.slice(0, 4).map((m) => { const v = q.data ? m.calc(q.data) : null; return <StatCard key={m.label} label={m.label} value={v == null ? "—" : m.money ? formatCurrency(v) : m.percent ? `${v}%` : v} tone="info" />; })}
      </div>
      {view.note && <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">{view.note}</p>}
      {view.groups.length > 1 && <ScopeTabs scopes={view.groups.map((g) => ({ id: g.id, label: `By ${g.label.toLowerCase()}` }))} value={groupId} onChange={setGroup} />}
      <DataTable data={q.isLoading ? undefined : rows} columns={toColumns(columns)} getRowId={(r) => String(r.id)} isLoading={q.isLoading} error={q.error as Error | null} onRetry={() => void q.refetch()}
        caption={name} searchPlaceholder="Search…" exportFileName={name.toLowerCase().replace(/\W+/g, "-")}
        emptyState={<EmptyState variant="first-run" size="sm" title="No figures yet" description="The report fills in as records are created." />} />
    </div>
  );
}

// ── screen ───────────────────────────────────────────────────────────────────

export default function ScreenView({ screen }: { screen: Screen }) {
  const perms = usePermissions();
  const canWrite = perms.isSuperAdmin || ((perms.wired ? undefined : screen.legacyWritePerms) ?? screen.writePerms ?? screen.perms).some((c) => perms.has(c as any));
  // A restrictive tick decides once the database rules are installed; until then the old rule (canWrite) applies.
  const gate: Gate = (codes, fallback) => perms.isSuperAdmin || (codes && perms.wired ? codes.some((c) => perms.has(c as any)) : fallback);
  const [tab, setTab] = useState(screen.view.kind === "tabs" ? screen.view.tabs[0]!.id : "");
  const v = screen.view;
  const title = screen.title ?? screen.label;
  return (
    <div className="content-container space-y-5 p-4 sm:p-6 lg:p-8">
      <PageHeader title={title} subtitle={screen.subtitle} icon={navIcon(screen.icon)} iconColor="oklch(0.52 0.13 175)" />
      {v.kind === "register" && <RegisterView key={screen.id} view={v} name={title} canWrite={canWrite} gate={gate} wired={perms.wired} createPerms={screen.createPerms} removePerms={screen.removePerms} />}
      {v.kind === "overview" && <OverviewView view={v} />}
      {v.kind === "report" && <ReportView key={screen.id} view={v} name={title} />}
      {v.kind === "custom" && <v.component />}
      {v.kind === "tabs" && (
        <>
          <div role="tablist" data-testid="screen-tabs" className="flex flex-wrap gap-1 rounded-lg bg-muted/60 p-1">
            {v.tabs.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} type="button" onClick={() => setTab(t.id)}
                className={`cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${tab === t.id ? "bg-card shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
                {t.label}
              </button>
            ))}
          </div>
          {v.tabs.filter((t) => t.id === tab).map((t) => t.view.kind === "register"
            ? <RegisterView key={t.id} view={t.view} name={t.label} canWrite={canWrite} gate={gate} wired={perms.wired} createPerms={screen.createPerms} removePerms={screen.removePerms} />
            : <ReportView key={t.id} view={t.view} name={t.label} />)}
        </>
      )}
    </div>
  );
}
