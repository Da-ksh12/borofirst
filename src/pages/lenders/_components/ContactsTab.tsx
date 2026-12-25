/** Bank employee directory — used both inside a lender's profile and as the all-lenders screen. */
import { useState } from "react";
import { Phone, Mail, Plus, Pencil, Trash2, UserX, UserCheck, Star } from "lucide-react";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { notify } from "@/lib/toast.ts";
import { contactRoleLabel, useDeleteContact, useLenderContacts, useSetContactActive, type LenderContact } from "@/data/lenders.ts";
import ContactFormDialog from "./ContactFormDialog.tsx";
import { StatChip } from "./shared.tsx";

type Props = {
  /** Fix the lender (profile tab). Omit for the all-lenders directory. */
  lenderId?: string;
  canWrite: boolean;
  /** Extra toolbar content, e.g. role filters. */
  filter?: (c: LenderContact) => boolean;
  showLender?: boolean;
  onOpenLender?: (id: string) => void;
};

export default function ContactsTab({ lenderId, canWrite, filter, showLender = !lenderId, onOpenLender }: Props) {
  const q = useLenderContacts(lenderId);
  const setActive = useSetContactActive();
  const del = useDeleteContact();
  const [editing, setEditing] = useState<LenderContact | null>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<LenderContact | null>(null);

  const data = q.data && filter ? q.data.filter(filter) : q.data;

  const columns: Column<LenderContact>[] = [
    {
      id: "name", header: "Person", sortable: true, value: (r) => r.full_name,
      cell: (r) => (
        <div>
          <p className="flex items-center gap-1.5 font-medium">{r.full_name}{r.is_primary && <Star className="size-3 fill-warning text-warning" aria-label="Primary contact" />}</p>
          <p className="text-xs text-muted-foreground">{r.designation ?? "—"}</p>
        </div>
      ),
    },
    ...(showLender ? [{
      id: "lender", header: "Bank / lender", sortable: true, value: (r: LenderContact) => r.lender_name,
      cell: (r: LenderContact) => (
        <button type="button" className="text-left text-sm font-medium text-primary hover:underline cursor-pointer" onClick={(e) => { e.stopPropagation(); onOpenLender?.(r.lender_id); }}>
          {r.lender_name ?? "—"}
        </button>
      ),
    } as Column<LenderContact>] : []),
    { id: "role", header: "Role", sortable: true, value: (r) => contactRoleLabel(r.contact_role), cell: (r) => <span className="text-sm">{contactRoleLabel(r.contact_role)}</span> },
    {
      id: "reach", header: "Reach", value: (r) => r.phone ?? r.email,
      cell: (r) => (
        <div className="space-y-0.5 text-xs">
          {r.phone ? <a href={`tel:${r.phone}`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-1.5 hover:underline"><Phone className="size-3 text-muted-foreground" />{r.phone}</a> : null}
          {r.email ? <a href={`mailto:${r.email}`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-1.5 hover:underline"><Mail className="size-3 text-muted-foreground" />{r.email}</a> : null}
          {!r.phone && !r.email && <span className="text-muted-foreground">—</span>}
        </div>
      ),
    },
    { id: "region", header: "Region", hideOnMobile: true, value: (r) => `${r.city_name ?? ""} ${r.state_name ?? ""}`.trim(), cell: (r) => <Cell value={[r.city_name, r.state_name].filter(Boolean).join(", ") || "All regions"} /> },
    { id: "esc", header: "Escalation", sortable: true, hideOnMobile: true, value: (r) => r.escalation_level, cell: (r) => <Cell value={r.escalation_level ? `Level ${r.escalation_level}` : null} /> },
    { id: "status", header: "Status", value: (r) => (r.is_active ? "Active" : "Inactive"), cell: (r) => <StatChip tone={r.is_active ? "success" : "neutral"}>{r.is_active ? "Active" : "Inactive"}</StatChip> },
  ];

  return (
    <div className="space-y-3">
      {canWrite && (
        <div className="flex justify-end">
          <Button size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => setAdding(true)}><Plus className="size-3.5" /> Add contact</Button>
        </div>
      )}
      <DataTable
        data={data}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={q.isLoading}
        error={q.error as Error | null}
        onRetry={() => void q.refetch()}
        caption="Bank contacts"
        searchPlaceholder="Search name, role, phone, email or city…"
        exportFileName="bank-contacts"
        onRowClick={canWrite ? (r) => setEditing(r) : undefined}
        rowActions={canWrite ? (r) => (
          <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
            <Button size="icon" variant="ghost" aria-label="Edit contact" className="cursor-pointer" onClick={() => setEditing(r)}><Pencil className="size-4" /></Button>
            <Button size="icon" variant="ghost" aria-label={r.is_active ? "Deactivate contact" : "Activate contact"} className="cursor-pointer"
              onClick={() => setActive.mutate({ id: r.id, isActive: !r.is_active }, { onSuccess: () => notify.success(r.is_active ? "Contact deactivated" : "Contact activated"), onError: (e) => notify.error(e, "Could not update contact") })}>
              {r.is_active ? <UserX className="size-4" /> : <UserCheck className="size-4" />}
            </Button>
            <Button size="icon" variant="ghost" aria-label="Delete contact" className="cursor-pointer text-danger hover:text-danger" onClick={() => setRemoving(r)}><Trash2 className="size-4" /></Button>
          </div>
        ) : undefined}
        emptyState={
          <EmptyState variant="first-run" size="sm" title="No bank contacts yet"
            description="Add the relationship managers, credit, operations and escalation contacts so the banking desk knows who to call and who to escalate to."
            action={canWrite ? { label: "Add a contact", onClick: () => setAdding(true), icon: Plus } : undefined} />
        }
      />

      <ContactFormDialog open={adding || !!editing} onClose={() => { setAdding(false); setEditing(null); }} contact={editing} lenderId={lenderId} />

      <AlertDialog open={!!removing} onOpenChange={(o) => { if (!o) setRemoving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removing?.full_name}?</AlertDialogTitle>
            <AlertDialogDescription>They disappear from the directory. Past files that mention them keep their history. To keep them listed but stop using them, deactivate instead.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer">Cancel</AlertDialogCancel>
            <AlertDialogAction className="cursor-pointer bg-danger text-white hover:bg-danger/90"
              onClick={() => removing && del.mutate(removing.id, { onSuccess: () => notify.success("Contact removed"), onError: (e) => notify.error(e, "Could not remove contact") })}>
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
