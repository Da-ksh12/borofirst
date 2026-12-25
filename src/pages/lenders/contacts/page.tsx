/**
 * Bank Employee Master — every contact at every lender in one directory, so the
 * banking desk can find "the Indore RM for HDFC" or "who is the level-2 escalation
 * at Bajaj" without opening each lender.
 */
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { UsersRound, Landmark, PhoneCall, Siren, Star } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { usePermissions } from "@/hooks/use-iam.ts";
import { useLenderContacts } from "@/data/lenders.ts";
import ContactsTab from "../_components/ContactsTab.tsx";

const SCOPES = [
  { id: "all", label: "Everyone" },
  { id: "rm", label: "Relationship managers" },
  { id: "ops", label: "Credit & operations" },
  { id: "legal", label: "Legal & technical" },
  { id: "escalation", label: "Escalation ladder" },
];

export default function BankContactsPage() {
  const nav = useNavigate();
  const perms = usePermissions();
  const canWrite = perms.isSuperAdmin || perms.can("settings", "configure") || perms.can("masters", "configure") || perms.can("banking", "edit");
  const all = useLenderContacts();
  const [scope, setScope] = useState("all");

  const stats = useMemo(() => {
    const a = (all.data ?? []).filter((c) => c.is_active);
    return {
      total: a.length,
      banks: new Set(a.map((c) => c.lender_id)).size,
      rms: a.filter((c) => ["national_rm", "regional_rm", "local_rm"].includes(c.contact_role)).length,
      escalation: a.filter((c) => c.escalation_level != null).length,
      primary: a.filter((c) => c.is_primary).length,
    };
  }, [all.data]);

  const filter = useMemo(() => {
    switch (scope) {
      case "rm": return (c: { contact_role: string }) => ["national_rm", "regional_rm", "local_rm"].includes(c.contact_role);
      case "ops": return (c: { contact_role: string }) => ["credit", "operations", "payout"].includes(c.contact_role);
      case "legal": return (c: { contact_role: string }) => ["legal", "technical"].includes(c.contact_role);
      case "escalation": return (c: { escalation_level: number | null }) => c.escalation_level != null;
      default: return undefined;
    }
  }, [scope]);

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Bank Employee Master"
        subtitle="The people at every bank, HFC and NBFC — relationship managers, credit, operations, legal and escalation contacts, by region."
        icon={UsersRound}
        iconColor="oklch(0.50 0.13 175)"
      />

      {all.isLoading ? <StatGridSkeleton /> : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Active contacts" value={stats.total} tone="info" icon={UsersRound} />
          <StatCard label="Banks covered" value={stats.banks} tone="success" icon={Landmark} />
          <StatCard label="Relationship managers" value={stats.rms} tone="success" icon={PhoneCall} />
          <StatCard label="On an escalation ladder" value={stats.escalation} tone={stats.escalation ? "warning" : "neutral"} icon={Siren} />
        </div>
      )}

      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Star className="size-3 fill-warning text-warning" aria-hidden="true" /> marks the primary contact for that role. Click a row to edit; click a bank name to open its profile.
        {stats.primary ? ` ${stats.primary} primary contacts are set.` : ""}
      </p>

      <ScopeTabs scopes={SCOPES} value={scope} onChange={setScope} />

      <ContactsTab canWrite={canWrite} filter={filter} onOpenLender={(id) => nav(`/lenders/${id}?tab=contacts`)} />
    </div>
  );
}
