/**
 * Hierarchy Revenue Share — BF-BP-HRSP v1.1.
 *
 * The internal MD&CEO / NSM / RSM / BSM split of money Borofirst has
 * already received (distinct from the commission table above it, which is
 * what's paid OUT to partners/employees). See data/revenue-shares.ts.
 */
import { useState } from "react";
import { GitBranch, Pencil, Check, X as XIcon } from "lucide-react";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { formatCurrency } from "@/data/client.ts";
import { notify } from "@/lib/toast.ts";
import { usePermissions } from "@/hooks/use-iam.ts";
import {
  useActiveRevenueShareMatrix, useRevenueShareDistributions,
  useMarkRevenueSharePaid, useSetRevenueShareMatrix,
  type RevenueShareDistribution, type RevenueShareRole, type RevenueShareStatus,
} from "@/data/revenue-shares.ts";

const ROLE_LABEL: Record<RevenueShareRole, string> = {
  md_ceo: "MD & CEO", nsm: "NSM", rsm: "RSM", bsm: "BSM / Branch",
};

const SCOPES: { id: RevenueShareStatus | ""; label: string }[] = [
  { id: "", label: "All" },
  { id: "eligible", label: "Eligible" },
  { id: "on_hold", label: "On hold" },
  { id: "paid", label: "Paid" },
];

function MatrixBadge({ role, percent }: { role: RevenueShareRole; percent: number }) {
  return (
    <div className="flex flex-col items-center gap-0.5 rounded-lg border border-border px-3 py-2 min-w-[84px]" style={{ background: "oklch(0.985 0.005 245)" }}>
      <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{ROLE_LABEL[role]}</span>
      <span className="text-lg font-bold">{percent}%</span>
    </div>
  );
}

function EditMatrixForm({ onDone }: { onDone: () => void }) {
  const { data } = useActiveRevenueShareMatrix();
  const setMatrix = useSetRevenueShareMatrix();
  const initial = Object.fromEntries((data ?? []).map((l) => [l.role_code, String(l.share_percent)]));
  const [values, setValues] = useState<Record<string, string>>({
    md_ceo: initial.md_ceo ?? "", nsm: initial.nsm ?? "", rsm: initial.rsm ?? "", bsm: initial.bsm ?? "",
  });
  const sum = Object.values(values).reduce((a, v) => a + (Number(v) || 0), 0);

  const submit = () => {
    const lines = (Object.entries(values) as [RevenueShareRole, string][]).map(([role_code, v]) => ({
      role_code, share_percent: Number(v),
    }));
    setMatrix.mutate(lines, {
      onSuccess: () => { notify.success("Revenue share matrix updated"); onDone(); },
      onError: (e) => notify.error(e, "Could not update matrix"),
    });
  };

  return (
    <div className="rounded-xl border border-border p-4 space-y-3" style={{ background: "oklch(0.985 0.005 245)" }}>
      <div className="grid grid-cols-4 gap-3">
        {(Object.keys(ROLE_LABEL) as RevenueShareRole[]).map((role) => (
          <div key={role} className="space-y-1">
            <label className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{ROLE_LABEL[role]}</label>
            <Input type="number" min="0" max="100" step="0.1" className="h-8 text-sm"
              value={values[role]} onChange={(e) => setValues({ ...values, [role]: e.target.value })} />
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between">
        <span className={`text-xs font-medium ${sum === 100 ? "text-success" : "text-danger"}`}>
          Total: {sum.toFixed(1)}% {sum === 100 ? "" : "— must equal 100%"}
        </span>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" className="gap-1 cursor-pointer" onClick={onDone}><XIcon className="size-3.5" /> Cancel</Button>
          <Button size="sm" className="gap-1 cursor-pointer" disabled={sum !== 100 || setMatrix.isPending} onClick={submit}>
            <Check className="size-3.5" /> Save
          </Button>
        </div>
      </div>
    </div>
  );
}

function RowActions({ row }: { row: RevenueShareDistribution }) {
  const perms = usePermissions();
  const markPaid = useMarkRevenueSharePaid();
  const canApprove = perms.isSuperAdmin || perms.can("revenue_shares", "approve");
  if (!canApprove || row.status !== "eligible") return null;

  return (
    <Button size="icon" variant="ghost" aria-label="Mark paid" className="cursor-pointer"
      onClick={() =>
        markPaid.mutate({ distributionId: row.id }, {
          onSuccess: () => notify.success("Marked paid"),
          onError: (e) => notify.error(e, "Could not update"),
        })
      }
    >
      <Check className="size-4 text-success" />
    </Button>
  );
}

/**
 * The revenue-share block is only for people the database lets read it
 * (`revenue_shares.view`, `commissions.approve`, or super admin). Everyone else
 * used to get this section anyway and the split call failed for them — the
 * function can't even log the refusal inside a read-only transaction, so the
 * accounts team saw a raw "cannot execute INSERT in a read-only transaction"
 * error on Commissions and Transactions. Now the block simply isn't shown.
 */
export default function RevenueShareSection() {
  const perms = usePermissions();
  const allowed = perms.isSuperAdmin || perms.can("revenue_shares", "view") || perms.can("commissions", "approve");
  if (!allowed) return null;
  return <RevenueShareBody />;
}

function RevenueShareBody() {
  const perms = usePermissions();
  const canConfigure = perms.isSuperAdmin || perms.can("revenue_shares", "configure");
  const [status, setStatus] = useState<RevenueShareStatus | "">("");
  const [editing, setEditing] = useState(false);

  const matrix = useActiveRevenueShareMatrix();
  const distributions = useRevenueShareDistributions(status || undefined);

  const columns: Column<RevenueShareDistribution>[] = [
    {
      id: "application_number",
      header: "Application",
      value: (r) => r.application_number,
      cell: (r) => <Cell value={r.application_number} />,
    },
    {
      id: "role_code",
      header: "Role",
      value: (r) => r.role_code,
      cell: (r) => <span className="text-xs font-semibold uppercase">{ROLE_LABEL[r.role_code]}</span>,
    },
    {
      id: "beneficiary_name",
      header: "Beneficiary",
      value: (r) => r.beneficiary_name,
      cell: (r) => <Cell value={r.beneficiary_name} />,
    },
    {
      id: "org_unit_name",
      header: "Branch",
      hideOnMobile: true,
      value: (r) => r.org_unit_name,
      cell: (r) => <Cell value={r.org_unit_name} />,
    },
    {
      id: "share_amount",
      header: "Share",
      align: "right",
      sortable: true,
      value: (r) => r.share_amount,
      cell: (r) => <span className="font-medium">{formatCurrency(r.share_amount)} <span className="text-muted-foreground text-xs">({r.share_percent}%)</span></span>,
    },
    {
      id: "status",
      header: "Status",
      value: (r) => r.status,
      cell: (r) => (
        <div className="flex flex-col gap-0.5">
          <StatusChip status={r.status} size="sm" />
          {r.hold_reason && <span className="text-[10px] text-muted-foreground">{r.hold_reason.replace(/_/g, " ")}</span>}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
          <GitBranch className="size-4" /> Hierarchy Revenue Share
        </h2>
        {canConfigure && !editing && (
          <Button size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer" onClick={() => setEditing(true)}>
            <Pencil className="size-3.5" /> Edit split
          </Button>
        )}
      </div>

      {editing ? (
        <EditMatrixForm onDone={() => setEditing(false)} />
      ) : (
        <div className="flex gap-3 flex-wrap">
          {(matrix.data ?? []).map((l) => (
            <MatrixBadge key={l.role_code} role={l.role_code} percent={l.share_percent} />
          ))}
        </div>
      )}

      <ScopeTabs scopes={SCOPES.map((s) => ({ id: s.id, label: s.label }))} value={status} onChange={(v) => setStatus(v as RevenueShareStatus | "")} />

      <DataTable
        data={distributions.data}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={distributions.isLoading}
        error={distributions.error as Error | null}
        onRetry={() => void distributions.refetch()}
        caption="Hierarchy revenue share distributions"
        searchPlaceholder="Search distributions…"
        exportFileName="revenue-shares"
        rowActions={(row) => <RowActions row={row} />}
        emptyState={<PresetEmptyState preset="reports" filtered={Boolean(status)} />}
      />
    </div>
  );
}
