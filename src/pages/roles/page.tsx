/**
 * Roles & Permissions.
 *
 * `/roles` used to redirect to `UsersPage`. Built here for real against the
 * RBAC tables (`roles`, `permissions`, `role_permissions`, `user_roles`).
 * See docs/RUNTIME_APPLICATION_AUDIT.md RC-2 and data/roles.ts for the three
 * separate authorisation boundaries this page respects.
 */
import { useMemo, useState } from "react";
import { ShieldCheck, Plus, Building2 } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { DataTable, Cell, type Column } from "@/components/ui/data-table.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { PresetEmptyState } from "@/components/ui/empty-state.tsx";
import { StatGridSkeleton } from "@/components/ui/skeleton.tsx";
import { StatCard } from "@/components/StatCard.tsx";
import { ScopeTabs } from "@/components/ScopeTabs.tsx";
import { Button } from "@/components/ui/button.tsx";
import { usePermissions } from "@/hooks/use-iam.ts";
import { useRoles, type Role } from "@/data/roles.ts";
import { useRealtime } from "@/realtime/hooks.ts";
import RoleDetailDrawer from "./_components/RoleDetailDrawer.tsx";
import CreateRoleDialog from "./_components/CreateRoleDialog.tsx";
import DepartmentsManagerDialog from "./_components/DepartmentsManagerDialog.tsx";

export default function RolesPage() {
  useRealtime("roles");
  const perms = usePermissions();
  const canWrite = perms.isSuperAdmin || perms.can("settings", "configure");
  const canCreateRole = perms.allow("roles.create", "settings.configure");
  const roles = useRoles();
  const [selected, setSelected] = useState<Role | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [deptOpen, setDeptOpen] = useState(false);
  const [focusRoleId, setFocusRoleId] = useState<string | null>(null);
  const [scope, setScope] = useState("all");

  const scoped = useMemo(() => {
    const list = roles.data ?? [];
    if (scope === "active") return list.filter((r) => r.is_active);
    if (scope === "inactive") return list.filter((r) => !r.is_active);
    if (scope === "system") return list.filter((r) => r.is_system);
    return list;
  }, [roles.data, scope]);

  const columns: Column<Role>[] = [
    {
      id: "name",
      header: "Role",
      sortable: true,
      value: (r) => r.name,
      cell: (r) => (
        <div>
          <p className="font-medium">{r.name}</p>
          <p className="text-xs text-muted-foreground font-mono">{r.code}</p>
        </div>
      ),
    },
    {
      id: "scope_level",
      header: "Scope",
      sortable: true,
      hideOnMobile: true,
      value: (r) => r.scope_level,
      cell: (r) => <StatusChip status={r.scope_level} size="sm" hideDot />,
    },
    {
      id: "principal_type",
      header: "For",
      hideOnMobile: true,
      value: (r) => r.principal_type,
      cell: (r) => <Cell value={r.principal_type} />,
    },
    {
      id: "permission_count",
      header: "Permissions",
      sortable: true,
      align: "right",
      value: (r) => r.permission_count,
      cell: (r) => <span className="font-medium">{r.permission_count}</span>,
    },
    {
      id: "user_count",
      header: "Users",
      sortable: true,
      align: "right",
      value: (r) => r.user_count,
      cell: (r) => <span className="font-medium">{r.user_count}</span>,
    },
    {
      id: "is_active",
      header: "Status",
      sortable: true,
      value: (r) => (r.is_active ? "active" : "inactive"),
      cell: (r) => <StatusChip status={r.is_active ? "active" : "inactive"} size="sm" />,
    },
  ];

  const totalPermissionGrants = (roles.data ?? []).reduce((a, r) => a + r.permission_count, 0);
  const activeCount = (roles.data ?? []).filter((r) => r.is_active).length;
  const systemCount = (roles.data ?? []).filter((r) => r.is_system).length;

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Roles & Permissions"
        subtitle="Manage roles, their permission grants, and who holds them."
        icon={ShieldCheck}
        iconColor="oklch(0.38 0.12 245)"
        actions={
          <>
            <Button variant="outline" size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => setDeptOpen(true)}>
              <Building2 className="w-3.5 h-3.5" /> Departments
            </Button>
            {canCreateRole && (
              <Button size="sm" className="gap-1.5 text-xs cursor-pointer" onClick={() => setCreateOpen(true)}>
                <Plus className="w-3.5 h-3.5" /> New Role
              </Button>
            )}
          </>
        }
      />

      {roles.isLoading ? (
        <StatGridSkeleton />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Total Roles" value={roles.data?.length ?? 0} tone="info" />
          <StatCard label="Active" value={activeCount} tone="success" />
          <StatCard label="System Roles" value={systemCount} tone="neutral" />
          <StatCard label="Permission Grants" value={totalPermissionGrants} tone="progress" />
        </div>
      )}

      <ScopeTabs
        scopes={[
          { id: "all", label: "All" },
          { id: "active", label: "Active" },
          { id: "inactive", label: "Inactive" },
          { id: "system", label: "System" },
        ]}
        value={scope}
        onChange={setScope}
      />

      <DataTable
        data={scoped}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={roles.isLoading}
        error={roles.error as Error | null}
        onRetry={() => void roles.refetch()}
        caption="Roles"
        searchPlaceholder="Search roles…"
        exportFileName="roles"
        onRowClick={(row) => setSelected(row)}
        emptyState={<PresetEmptyState preset="search" filtered={scope !== "all"} />}
        focusRowId={focusRoleId}
      />

      <RoleDetailDrawer role={selected} onClose={() => setSelected(null)} />
      <CreateRoleDialog open={createOpen} onClose={() => setCreateOpen(false)} onCreated={setFocusRoleId} />
      <DepartmentsManagerDialog open={deptOpen} onClose={() => setDeptOpen(false)} canWrite={canWrite} />
    </div>
  );
}
