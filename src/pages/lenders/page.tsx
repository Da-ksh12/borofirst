/**
 * Bank Master — every bank, HFC, NBFC and insurer Borofirst works with.
 *
 * This is the lender directory. The profile (contacts, product policies, cities
 * served, payout terms, performance) opens on its own page — `/lenders/:id` —
 * so a banker can work on one lender at length without losing the list.
 */
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Landmark, Plus, ShieldAlert, FileSignature, Boxes, UsersRound, CalendarClock, Info } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatChip } from "@/pages/lenders/_components/shared.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { Button } from "@/components/ui/button.tsx";
import { usePermissions } from "@/hooks/use-iam.ts";
import { agreementState, lenderTypeLabel, useLenders, type Lender } from "@/data/lenders.ts";
import LenderFormDialog from "./_components/LenderFormDialog.tsx";

const SCOPES = [
  { id: "all", label: "All" },
  { id: "bank", label: "Banks" },
  { id: "hfc", label: "HFCs" },
  { id: "nbfc", label: "NBFCs" },
  { id: "other", label: "Insurers & fintech" },
  { id: "attention", label: "Needs attention" },
];

/** What is still missing before a lender can be used for real applications. */
export function lenderGaps(l: Lender): string[] {
  const gaps: string[] = [];
  if (!l.is_empanelled) gaps.push("Not empanelled");
  if (l.product_count === 0) gaps.push("No products mapped");
  if (l.contact_count === 0) gaps.push("No contacts");
  if (l.coverage_count === 0) gaps.push("No locations");
  const a = agreementState(l.agreement_valid_till).state;
  if (a === "expired") gaps.push("Agreement expired");
  else if (a === "expiring") gaps.push("Agreement expiring");
  else if (a === "none" && l.is_empanelled) gaps.push("No agreement date");
  return gaps;
}

export default function LendersPage() {
  const nav = useNavigate();
  const perms = usePermissions();
  const canWrite = perms.isSuperAdmin || perms.can("settings", "configure") || perms.can("masters", "configure") || perms.can("banking", "edit");
  const lenders = useLenders();
  const [scope, setScope] = useState("all");
  const [open, setOpen] = useState(false);

  const all = lenders.data;
  const rows = useMemo(() => {
    if (!all) return undefined;
    switch (scope) {
      case "bank": case "hfc": case "nbfc": return all.filter((l) => l.lender_type === scope);
      case "other": return all.filter((l) => l.lender_type === "insurance" || l.lender_type === "fintech");
      case "attention": return all.filter((l) => lenderGaps(l).length > 0);
      default: return all;
    }
  }, [all, scope]);

  const stats = useMemo(() => {
    const a = all ?? [];
    return {
      total: a.length,
      empanelled: a.filter((l) => l.is_empanelled && l.is_active).length,
      expiring: a.filter((l) => ["expiring", "expired"].includes(agreementState(l.agreement_valid_till).state)).length,
      incomplete: a.filter((l) => l.product_count === 0 || l.contact_count === 0).length,
    };
  }, [all]);

  const counts = useMemo(() => {
    const a = all ?? [];
    return {
      all: a.length, bank: a.filter((l) => l.lender_type === "bank").length, hfc: a.filter((l) => l.lender_type === "hfc").length,
      nbfc: a.filter((l) => l.lender_type === "nbfc").length,
      other: a.filter((l) => l.lender_type === "insurance" || l.lender_type === "fintech").length,
      attention: a.filter((l) => lenderGaps(l).length > 0).length,
    } as Record<string, number>;
  }, [all]);

  const columns: Column<Lender>[] = [
    {
      id: "name", header: "Bank / lender", sortable: true, value: (r) => r.name,
      cell: (r) => (
        <div className="flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Landmark className="size-4" /></span>
          <div className="min-w-0">
            <p className="truncate font-medium">{r.name}</p>
            <p className="truncate text-xs text-muted-foreground"><span className="font-mono">{r.code}</span>{r.legal_name && r.legal_name !== r.name ? ` · ${r.legal_name}` : ""}</p>
          </div>
        </div>
      ),
    },
    { id: "type", header: "Type", sortable: true, value: (r) => r.lender_type, cell: (r) => <span className="text-sm">{lenderTypeLabel(r.lender_type)}</span> },
    {
      id: "empanelled", header: "Empanelment", value: (r) => (r.is_empanelled ? "Empanelled" : "Not empanelled"),
      cell: (r) => <StatChip tone={r.is_empanelled ? "success" : "neutral"}>{r.is_empanelled ? "Empanelled" : "Not empanelled"}</StatChip>,
    },
    {
      id: "agreement", header: "DSA agreement", sortable: true, value: (r) => r.agreement_valid_till,
      cell: (r) => {
        const a = agreementState(r.agreement_valid_till);
        if (a.state === "none") return <span className="text-xs text-muted-foreground">Not recorded</span>;
        const date = new Date(r.agreement_valid_till! + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
        return (
          <div className="leading-tight">
            <StatChip tone={a.state === "valid" ? "success" : a.state === "expiring" ? "warning" : "danger"}>
              {a.state === "expired" ? "Expired" : a.state === "expiring" ? `${a.days}d left` : "Valid"}
            </StatChip>
            <p className="mt-0.5 text-[11px] text-muted-foreground">till {date}</p>
          </div>
        );
      },
    },
    { id: "products", header: "Products", sortable: true, align: "right", value: (r) => r.product_count, cell: (r) => <CountCell n={r.product_count} /> },
    { id: "contacts", header: "Contacts", sortable: true, align: "right", hideOnMobile: true, value: (r) => r.contact_count, cell: (r) => <CountCell n={r.contact_count} /> },
    { id: "coverage", header: "Locations", sortable: true, align: "right", hideOnMobile: true, value: (r) => r.coverage_count, cell: (r) => <CountCell n={r.coverage_count} /> },
    { id: "payout", header: "Payout cycle", hideOnMobile: true, value: (r) => r.default_payout_cycle_days, cell: (r) => <Cell value={r.default_payout_cycle_days ? `${r.default_payout_cycle_days} days` : null} /> },
    {
      id: "status", header: "Status", value: (r) => (r.is_active ? "Active" : "Inactive"),
      cell: (r) => <StatChip tone={r.is_active ? "success" : "neutral"}>{r.is_active ? "Active" : "Inactive"}</StatChip>,
    },
  ];

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Bank Master"
        subtitle="Banks, housing finance companies, NBFCs and insurers — their contacts, product policies, cities served and payout terms."
        icon={Landmark}
        iconColor="oklch(0.38 0.12 245)"
        actions={canWrite && (
          <Button size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => setOpen(true)}><Plus className="size-3.5" /> New bank / lender</Button>
        )}
      />

      {lenders.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Banks & lenders" value={stats.total} tone="info" icon={Landmark} />
          <StatCard label="Empanelled & active" value={stats.empanelled} tone="success" icon={FileSignature} />
          <StatCard label="Agreements expiring / expired" value={stats.expiring} tone={stats.expiring ? "warning" : "neutral"} icon={CalendarClock} />
          <StatCard label="Missing products or contacts" value={stats.incomplete} tone={stats.incomplete ? "danger" : "neutral"} icon={ShieldAlert} />
        </div>
      )}

      {all && all.length > 0 && stats.incomplete > 0 && (
        <div role="note" className="flex items-start gap-3 rounded-xl border border-warning-border bg-warning-bg px-4 py-3 text-sm text-warning-fg">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            <strong>{stats.incomplete} lender{stats.incomplete === 1 ? " is" : "s are"} not ready for real applications.</strong>{" "}
            A lender can only be recommended once it has at least one product policy, and the banking team needs a contact to chase. Open a lender and complete its profile, or use the <em>Needs attention</em> tab to see what is missing.
          </p>
        </div>
      )}

      <ScopeTabs scopes={SCOPES.map((s) => ({ ...s, count: counts[s.id] }))} value={scope} onChange={setScope} />

      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={lenders.isLoading}
        error={lenders.error as Error | null}
        onRetry={() => void lenders.refetch()}
        caption="Banks and lenders"
        searchPlaceholder="Search by name, code or type…"
        exportFileName="bank-master"
        onRowClick={(r) => nav(`/lenders/${r.id}`)}
        emptyState={
          <EmptyState
            variant="first-run" size="md"
            title="No banks or lenders yet"
            description="Add each bank, HFC and NBFC Borofirst has a DSA agreement with. Then attach its contacts, the products it offers with its policy limits, and the cities it serves — that is what lets Credit recommend the right lender for a file."
            action={canWrite ? { label: "Add the first lender", onClick: () => setOpen(true), icon: Plus } : undefined}
          />
        }
      />

      <section className="grid gap-3 sm:grid-cols-3" aria-label="How the Bank Master is used">
        {[
          { icon: Boxes, title: "Product policies", body: "Amount, tenure, age, CIBIL, FOIR, LTV, vintage, rates, fees and turnaround — per lender and product. Credit's lender matching reads these." },
          { icon: UsersRound, title: "Bank employee directory", body: "National, regional and local RMs plus credit, operations, legal and escalation contacts, by region, so the banking desk knows who to call." },
          { icon: Info, title: "Agreements & payout", body: "DSA agreement validity with expiry alerts, the lender's payout cycle and the commission rules agreed with it." },
        ].map(({ icon: Icon, title, body }) => (
          <div key={title} className="rounded-xl border border-border bg-card p-4">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><Icon className="size-4 text-primary" aria-hidden="true" />{title}</div>
            <p className="text-xs leading-relaxed text-muted-foreground">{body}</p>
          </div>
        ))}
      </section>

      <LenderFormDialog open={open} onClose={() => setOpen(false)} onSaved={(id) => nav(`/lenders/${id}`)} />
    </div>
  );
}

function CountCell({ n }: { n: number }) {
  return n === 0 ? <span className="text-xs font-medium text-warning-fg">None</span> : <span className="tabular-nums">{n}</span>;
}
