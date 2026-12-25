/**
 * BSM / RSM / NSM view: the performance formulas from the channel-partner SOP,
 * by branch, region, employee or partner, for leads received in a chosen period.
 * What a person sees is limited to the records their data scope allows.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { StatCard } from "@/components/StatCard.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { DataTable, type Column } from "@/components/ui/data-table.tsx";
import { db, must, rupee, Text } from "./shared.tsx";
import { fillEmployeeNames } from "../names.ts";

type Lead = {
  id: string; status: string; referral_decision: string | null; partner_id: string | null; assigned_to_id: string | null;
  org_unit_id: string | null; assigned_at: string | null; first_contacted_at: string | null;
  applications: { id: string; stage: string; disbursed_amount: number | null }[] | null;
  partners: { full_name: string; business_name: string | null } | null;
  owner: { id?: string; employee_code: string; users: { full_name: string } | null } | null;
};
type Row = {
  id: string; name: string; leads: number; accepted: number; acceptance: number; contact: number; qualification: number;
  application: number; disbursement: number; amount: number; response: number | null;
};

const QUALIFIED = ["interested", "documents_pending", "documents_received", "credit_review", "login_ready", "logged_in", "sanctioned", "disbursed", "closed"];
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

function measure(id: string, name: string, leads: Lead[]): Row {
  // A lead is accepted once the branch accepts it or gives it to someone.
  const accepted = leads.filter((l) => l.referral_decision === "accepted" || (!!l.assigned_to_id && !l.referral_decision));
  const contacted = leads.filter((l) => !!l.first_contacted_at || !["new", "assigned"].includes(l.status));
  const qualified = contacted.filter((l) => QUALIFIED.includes(l.status));
  const files = leads.filter((l) => (l.applications ?? []).length);
  const paid = leads.filter((l) => (l.applications ?? []).some((a) => Number(a.disbursed_amount) > 0));
  const hours = leads.filter((l) => l.assigned_at && l.first_contacted_at).map((l) => (Date.parse(l.first_contacted_at!) - Date.parse(l.assigned_at!)) / 36e5).filter((h) => h >= 0);
  return {
    id, name, leads: leads.length, accepted: accepted.length,
    acceptance: pct(accepted.length, leads.length), contact: pct(contacted.length, leads.length), qualification: pct(qualified.length, contacted.length),
    application: pct(files.length, accepted.length), disbursement: pct(paid.length, accepted.length),
    amount: leads.reduce((a, l) => a + (l.applications ?? []).reduce((b, x) => b + Number(x.disbursed_amount ?? 0), 0), 0),
    response: hours.length ? Math.round((hours.reduce((a, b) => a + b, 0) / hours.length) * 10) / 10 : null,
  };
}

const monthStart = () => new Date(new Date().getFullYear(), new Date().getMonth() - 2, 1).toISOString().slice(0, 10);

export default function PerformanceDashboard() {
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const [group, setGroup] = useState("branch");

  const q = useQuery({
    queryKey: ["screen", "performance", from, to],
    queryFn: async () => {
      const [leads, units, partners] = await Promise.all([
        must<Lead[]>(db().from("leads")
          .select("id,status,referral_decision,partner_id,assigned_to_id,org_unit_id,assigned_at,first_contacted_at,applications(id,stage,disbursed_amount),partners(full_name,business_name),owner:employees!leads_assigned_to_id_fkey(id,employee_code,users!employees_user_id_fkey(full_name))")
          .is("deleted_at", null).gte("created_at", from).lte("created_at", `${to}T23:59:59`).limit(5000)),
        must<any[]>(db().from("org_units").select("id,name,unit_type,parent_id").is("deleted_at", null)),
        must<any[]>(db().from("partners").select("id").eq("status", "active").is("deleted_at", null)),
      ]);
      await fillEmployeeNames(leads as unknown as Array<Record<string, unknown>>);   // owners the viewer cannot open still get their names
      return { leads, units, activePartners: partners.length };
    },
  });

  const view = useMemo(() => {
    if (!q.data) return null;
    const { leads, units, activePartners } = q.data;
    const unit = new Map(units.map((u) => [u.id, u]));
    const regionOf = (id: string | null) => {
      for (let u = id ? unit.get(id) : null; u; u = u.parent_id ? unit.get(u.parent_id) : null) if (u.unit_type === "region") return u.name;
      return null;
    };
    const key = (l: Lead): string | null =>
      group === "branch" ? unit.get(l.org_unit_id ?? "")?.name ?? "No branch"
        : group === "region" ? regionOf(l.org_unit_id) ?? "No region"
          : group === "employee" ? l.owner?.users?.full_name ?? "Unassigned"
            : l.partners ? l.partners.business_name || l.partners.full_name : null;
    const buckets = new Map<string, Lead[]>();
    for (const l of leads) {
      const k = key(l);
      if (k) buckets.set(k, [...(buckets.get(k) ?? []), l]);
    }
    const rows = [...buckets].map(([name, list]) => measure(name, name, list)).sort((a, b) => b.leads - a.leads);
    const referring = new Set(leads.filter((l) => l.partner_id).map((l) => l.partner_id)).size;
    return { rows, total: measure("all", "All", leads), activeRate: pct(referring, activePartners) };
  }, [q.data, group]);

  const n = (id: keyof Row, header: string, suffix = ""): Column<Row> => ({
    id, header, sortable: true, align: "right", value: (r) => r[id] as number,
    cell: (r) => <span className="tabular-nums">{r[id] == null ? "—" : `${r[id]}${suffix}`}</span>,
  });
  const columns: Column<Row>[] = [
    { id: "name", header: group.replace(/^./, (c) => c.toUpperCase()), sortable: true, value: (r) => r.name, cell: (r) => <span className="font-medium">{r.name}</span> },
    n("leads", "Leads"), n("acceptance", "Accepted", "%"), n("contact", "Contacted", "%"), n("qualification", "Qualified", "%"),
    n("application", "To application", "%"), n("disbursement", "To disbursal", "%"), n("response", "Response (hrs)"),
    { id: "amount", header: "Disbursed", sortable: true, align: "right", value: (r) => r.amount, cell: (r) => <span className="tabular-nums">{rupee(r.amount)}</span> },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Text label="Leads received from" type="date" value={from} onChange={setFrom} />
        <Text label="to" type="date" value={to} onChange={setTo} />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Leads" value={view ? view.total.leads : "—"} tone="info" />
        <StatCard label="Lead acceptance" value={view ? `${view.total.acceptance}%` : "—"} tone="info" />
        <StatCard label="Disbursement conversion" value={view ? `${view.total.disbursement}%` : "—"} tone="success" />
        <StatCard label="Disbursed" value={view ? rupee(view.total.amount) : "—"} tone="success" />
        <StatCard label="Active partner rate" value={view ? `${view.activeRate}%` : "—"} tone="warning" />
      </div>
      <ScopeTabs scopes={[{ id: "branch", label: "By branch" }, { id: "region", label: "By region" }, { id: "employee", label: "By employee" }, { id: "partner", label: "By partner" }]} value={group} onChange={setGroup} />
      <DataTable data={view?.rows} columns={columns} getRowId={(r) => r.id} isLoading={q.isLoading} error={q.error as Error | null} onRetry={() => void q.refetch()}
        caption="Performance" searchPlaceholder="Search…" exportFileName={`performance-${group}`} />
    </div>
  );
}
