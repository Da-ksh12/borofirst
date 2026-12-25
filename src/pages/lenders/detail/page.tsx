/**
 * Bank / lender profile — one screen for everything about one lender:
 * overview and DSA agreement, bank contacts, product policies, locations served,
 * and payout terms with recent performance.
 *
 * The readiness checklist follows the client's own "Lender Onboarding Workflow"
 * (Phase 7): DSA agreement → policy collection → RM assignment → portal access →
 * product mapping → commission mapping → go live.
 */
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft, Landmark, Pencil, Power, Trash2, Globe, ExternalLink, CheckCircle2, Circle, CalendarClock, BadgeCheck, Rocket,
} from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { usePermissions } from "@/hooks/use-iam.ts";
import { notify } from "@/lib/toast.ts";
import {
  agreementState, lenderTypeLabel, useDeleteLender, useLender, useLenderCommissionRules, useLenderContacts,
  useLenderCoverage, useLenderProducts, useUpdateLender,
} from "@/data/lenders.ts";
import LenderFormDialog from "../_components/LenderFormDialog.tsx";
import ContactsTab from "../_components/ContactsTab.tsx";
import PoliciesTab from "../_components/PoliciesTab.tsx";
import CoverageTab from "../_components/CoverageTab.tsx";
import PayoutTab from "../_components/PayoutTab.tsx";
import InvoicingTab from "../_components/InvoicingTab.tsx";
import { StatChip } from "../_components/shared.tsx";

const longDate = (iso: string | null) => (iso ? new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : "Not recorded");

export default function LenderProfilePage() {
  const { id } = useParams();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get("tab") ?? "overview";
  const perms = usePermissions();
  const canWrite = perms.isSuperAdmin || perms.can("settings", "configure") || perms.can("masters", "configure") || perms.can("banking", "edit");
  // The invoicing tab is also for billing staff: the database lets financials.edit write it.
  const canWriteInvoicing = canWrite || perms.can("financials", "edit");

  const lender = useLender(id);
  const policies = useLenderProducts(id);
  const contacts = useLenderContacts(id);
  const coverage = useLenderCoverage(id);
  const rules = useLenderCommissionRules(id);
  const update = useUpdateLender();
  const del = useDeleteLender();
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (lender.isLoading) {
    return <div className="content-container space-y-4 p-4 sm:p-6 lg:p-8"><Skeleton className="h-24 w-full" /><Skeleton className="h-64 w-full" /></div>;
  }
  const l = lender.data;
  if (!l) {
    return (
      <div className="content-container p-4 sm:p-6 lg:p-8">
        <EmptyState variant="error" title="This lender could not be found" description="It may have been removed, or you may not have access."
          action={{ label: "Back to the Bank Master", onClick: () => nav("/lenders") }} />
      </div>
    );
  }

  const agreement = agreementState(l.agreement_valid_till);
  const activePolicies = (policies.data ?? []).filter((p) => p.is_active).length;
  const rmContacts = (contacts.data ?? []).filter((c) => c.is_active && ["national_rm", "regional_rm", "local_rm"].includes(c.contact_role)).length;
  const activeRules = (rules.data ?? []).filter((r) => r.is_active).length;

  const steps: { key: string; label: string; done: boolean; hint: string; tab: string }[] = [
    { key: "agreement", label: "DSA agreement signed", done: l.is_empanelled && agreement.state !== "expired", tab: "overview",
      hint: !l.is_empanelled ? "Mark the lender as empanelled and record the agreement dates." : agreement.state === "expired" ? "The agreement has expired — renew it." : "Empanelled with a valid agreement." },
    { key: "policy", label: "Policies collected & products mapped", done: activePolicies > 0, tab: "policies",
      hint: activePolicies ? `${activePolicies} active product ${activePolicies === 1 ? "policy" : "policies"}.` : "Add at least one product policy." },
    { key: "rm", label: "Relationship managers assigned", done: rmContacts > 0, tab: "contacts",
      hint: rmContacts ? `${rmContacts} RM contact${rmContacts === 1 ? "" : "s"}.` : "Add a national, regional or local RM." },
    { key: "portal", label: "Portal access recorded", done: !!l.login_portal_url, tab: "overview",
      hint: l.login_portal_url ? "Login portal address saved." : "Add the lender's login portal address." },
    { key: "commission", label: "Commission mapped", done: activeRules > 0, tab: "payout",
      hint: activeRules ? `${activeRules} active commission rule${activeRules === 1 ? "" : "s"}.` : "Create a commission rule naming this lender in Commission Management." },
    { key: "coverage", label: "Locations served recorded", done: (coverage.data ?? []).length > 0, tab: "locations",
      hint: (coverage.data ?? []).length ? `${coverage.data!.length} location${coverage.data!.length === 1 ? "" : "s"}.` : "Add the states or cities it serves." },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const ready = doneCount === steps.length;

  const go = (t: string) => setSp({ tab: t }, { replace: true });

  return (
    <div className="content-container space-y-5 p-4 sm:p-6 lg:p-8">
      <Link to="/lenders" className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" /> Bank Master
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div className="flex min-w-0 items-center gap-4">
          <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl text-white shadow-sm"
            style={{ background: "linear-gradient(135deg, var(--brand-green-deep), var(--brand-blue))" }}><Landmark className="size-7" /></span>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-bold tracking-tight">{l.name}</h1>
            <p className="truncate text-sm text-muted-foreground"><span className="font-mono">{l.code}</span>{l.legal_name && l.legal_name !== l.name ? ` · ${l.legal_name}` : ""}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <StatChip tone="info">{lenderTypeLabel(l.lender_type)}</StatChip>
              <StatChip tone={l.is_empanelled ? "success" : "neutral"}>{l.is_empanelled ? "Empanelled" : "Not empanelled"}</StatChip>
              <StatChip tone={l.is_active ? "success" : "neutral"}>{l.is_active ? "Active" : "Inactive"}</StatChip>
              {agreement.state === "expiring" && <StatChip tone="warning">{`Agreement ends in ${agreement.days} days`}</StatChip>}
              {agreement.state === "expired" && <StatChip tone="danger">Agreement expired</StatChip>}
            </div>
          </div>
        </div>
        {canWrite && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer" onClick={() => setEditing(true)}><Pencil className="size-3.5" /> Edit</Button>
            <Button size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer" disabled={update.isPending}
              onClick={() => update.mutate({ id: l.id, patch: { is_active: !l.is_active } }, {
                onSuccess: () => notify.success(l.is_active ? "Lender deactivated — hidden from new recommendations" : "Lender activated"),
                onError: (e) => notify.error(e, "Could not update lender"),
              })}>
              <Power className="size-3.5" /> {l.is_active ? "Deactivate" : "Activate"}
            </Button>
            <Button size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer text-danger hover:text-danger" onClick={() => setConfirmDelete(true)}><Trash2 className="size-3.5" /> Delete</Button>
          </div>
        )}
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Tabs value={tab} onValueChange={go} className="min-w-0">
          <TabsList className="h-auto w-full flex-wrap justify-start gap-1 bg-muted/60 p-1">
            <TabsTrigger value="overview" className="cursor-pointer">Overview</TabsTrigger>
            <TabsTrigger value="contacts" className="cursor-pointer">Contacts <Count n={contacts.data?.length} /></TabsTrigger>
            <TabsTrigger value="policies" className="cursor-pointer">Products &amp; policy <Count n={policies.data?.length} /></TabsTrigger>
            <TabsTrigger value="locations" className="cursor-pointer">Locations <Count n={coverage.data?.length} /></TabsTrigger>
            <TabsTrigger value="payout" className="cursor-pointer">Payout &amp; performance</TabsTrigger>
            <TabsTrigger value="invoicing" className="cursor-pointer">Invoicing</TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="mt-4 space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <Card title="Basic details">
                <Row label="Lender ID" value={<span className="font-mono">{l.code}</span>} />
                <Row label="Name" value={l.name} />
                <Row label="Legal name" value={l.legal_name ?? "Not recorded"} />
                <Row label="Type" value={lenderTypeLabel(l.lender_type)} />
                <Row label="Status" value={l.is_active ? "Active" : "Inactive"} />
              </Card>
              <Card title="DSA agreement" icon={<BadgeCheck className="size-4 text-primary" />}>
                <Row label="Empanelled" value={l.is_empanelled ? "Yes" : "No"} />
                <Row label="Empanelled on" value={longDate(l.empanelled_on)} />
                <Row label="Valid till" value={longDate(l.agreement_valid_till)} />
                <Row label="Agreement" value={agreement.state === "none" ? "No date recorded" : agreement.state === "expired" ? <span className="font-medium text-danger">Expired {Math.abs(agreement.days!)} days ago</span> : agreement.state === "expiring" ? <span className="font-medium text-warning-fg">Ends in {agreement.days} days — start the renewal</span> : <span className="text-success">{agreement.days} days remaining</span>} />
                <Row label="Payout cycle" value={l.default_payout_cycle_days ? `${l.default_payout_cycle_days} days after disbursement` : "Not recorded"} />
              </Card>
              <Card title="Online access" icon={<Globe className="size-4 text-primary" />}>
                <Row label="Website" value={l.website ? <a href={l.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">{l.website.replace(/^https?:\/\//, "")} <ExternalLink className="size-3" /></a> : "Not recorded"} />
                <Row label="Login portal" value={l.login_portal_url ? <a href={l.login_portal_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">Open portal <ExternalLink className="size-3" /></a> : "Not recorded"} />
              </Card>
              <Card title="At a glance" icon={<CalendarClock className="size-4 text-primary" />}>
                <Row label="Product policies" value={`${policies.data?.length ?? 0} (${activePolicies} active)`} />
                <Row label="Contacts" value={String(contacts.data?.length ?? 0)} />
                <Row label="Locations" value={String(coverage.data?.length ?? 0)} />
                <Row label="Added" value={new Date(l.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} />
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="contacts" className="mt-4"><ContactsTab lenderId={l.id} canWrite={canWrite} /></TabsContent>
          <TabsContent value="policies" className="mt-4"><PoliciesTab lenderId={l.id} canWrite={canWrite} /></TabsContent>
          <TabsContent value="locations" className="mt-4"><CoverageTab lenderId={l.id} canWrite={canWrite} /></TabsContent>
          <TabsContent value="payout" className="mt-4"><PayoutTab lenderId={l.id} payoutDays={l.default_payout_cycle_days} /></TabsContent>
          <TabsContent value="invoicing" className="mt-4"><InvoicingTab lender={l} canWrite={canWriteInvoicing} /></TabsContent>
        </Tabs>

        <aside aria-label="Go-live checklist" className="h-fit rounded-2xl border border-border bg-card p-4 shadow-sm lg:sticky lg:top-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold"><Rocket className="size-4 text-primary" /> Go-live checklist</h2>
            <span className="text-xs tabular-nums text-muted-foreground">{doneCount}/{steps.length}</span>
          </div>
          <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={doneCount} aria-valuemin={0} aria-valuemax={steps.length}>
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
          </div>
          <ol className="space-y-1">
            {steps.map((s) => (
              <li key={s.key}>
                <button type="button" onClick={() => go(s.tab)} className="flex w-full cursor-pointer items-start gap-2.5 rounded-lg p-2 text-left transition-colors hover:bg-muted/60">
                  {s.done ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="Done" /> : <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="Not done" />}
                  <span className="min-w-0">
                    <span className={`block text-sm ${s.done ? "text-muted-foreground" : "font-medium"}`}>{s.label}</span>
                    <span className="block text-xs text-muted-foreground">{s.hint}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <p className={`mt-3 rounded-lg px-3 py-2 text-xs ${ready ? "bg-success-bg text-success" : "bg-muted text-muted-foreground"}`}>
            {ready ? "Everything is in place — this lender is ready for real applications." : "Finish these steps before sending real applications to this lender."}
          </p>
        </aside>
      </div>

      <LenderFormDialog open={editing} onClose={() => setEditing(false)} lender={l} />

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {l.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              It is removed from the Bank Master and can no longer be selected. Applications already sent to it keep their history. To pause it temporarily, use Deactivate instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer">Cancel</AlertDialogCancel>
            <AlertDialogAction className="cursor-pointer bg-danger text-white hover:bg-danger/90"
              onClick={() => del.mutate(l.id, { onSuccess: () => { notify.success(`${l.name} deleted`); nav("/lenders"); }, onError: (e) => notify.error(e, "Could not delete lender") })}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Count({ n }: { n: number | undefined }) {
  return n ? <span className="ml-1 rounded-full bg-muted px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">{n}</span> : null;
}

function Card({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">{icon}{title}</h3>
      <dl className="space-y-2.5">{children}</dl>
    </section>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium">{value}</dd>
    </div>
  );
}
