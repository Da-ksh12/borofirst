import { useState, useMemo } from "react";
import { useUsers, useUserStats } from "@/data/users.ts";
import { useIam } from "@/hooks/use-iam.ts";
import { primaryRole } from "@/lib/current-user.ts";
import { motion } from "motion/react";
import {
  Users, UserPlus, Search, RefreshCw,
  ChevronDown, MoreHorizontal, Shield, Briefcase,
  TrendingUp, BarChart3, Landmark, Handshake, CreditCard,
  UserCheck, Building2,
} from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription, EmptyContent } from "@/components/ui/empty.tsx";
import CreateUserDialog from "./_components/CreateUserDialog.tsx";
import UserDetailSheet from "./_components/UserDetailSheet.tsx";
import { format } from "date-fns";
import { useRealtime } from "@/realtime/hooks.ts";

// ── Role config ───────────────────────────────────────────────────────────────
const ROLE_CONFIG: Record<string, { label: string; color: string; bg: string; icon: React.ElementType }> = {
  super_admin: { label: "Super Admin", color: "oklch(0.38 0.12 245)", bg: "oklch(0.38 0.12 245 / 10%)", icon: Shield },
  admin:       { label: "Admin",       color: "oklch(0.45 0.14 260)", bg: "oklch(0.45 0.14 260 / 10%)", icon: UserCheck },
  manager:     { label: "Manager",     color: "oklch(0.54 0.15 155)", bg: "oklch(0.54 0.15 155 / 10%)", icon: Users },
  employee:    { label: "Employee",    color: "oklch(0.60 0.10 220)", bg: "oklch(0.60 0.10 220 / 10%)", icon: Briefcase },
  finance:     { label: "Finance",     color: "oklch(0.48 0.16 290)", bg: "oklch(0.48 0.16 290 / 10%)", icon: TrendingUp },
  accounts:    { label: "Accounts",    color: "oklch(0.55 0.18 30)",  bg: "oklch(0.55 0.18 30 / 10%)",  icon: BarChart3 },
  bank:        { label: "Bank",        color: "oklch(0.42 0.18 245)", bg: "oklch(0.42 0.18 245 / 10%)", icon: Landmark },
  partner:     { label: "Partner",     color: "oklch(0.65 0.14 65)",  bg: "oklch(0.65 0.14 65 / 10%)",  icon: Handshake },
  customer:    { label: "Customer",    color: "oklch(0.70 0.12 175)", bg: "oklch(0.70 0.12 175 / 10%)", icon: CreditCard },
};

const STATUS_CONFIG: Record<string, { color: string; bg: string }> = {
  active:    { color: "oklch(0.42 0.15 155)", bg: "oklch(0.54 0.15 155 / 10%)" },
  pending:   { color: "oklch(0.45 0.18 30)",  bg: "oklch(0.55 0.18 30 / 10%)" },
  inactive:  { color: "oklch(0.45 0.04 240)", bg: "oklch(0.60 0.04 240 / 10%)" },
  suspended: { color: "oklch(0.50 0.20 25)",  bg: "oklch(0.62 0.20 25 / 10%)" },
};

const TABS = [
  { id: "all",      label: "All Users",   roleFilter: undefined },
  { id: "internal", label: "Internal Staff", roleFilter: "internal" },
  { id: "partner",  label: "Partners",    roleFilter: "partner" },
  { id: "customer", label: "Customers",   roleFilter: "customer" },
];

const INTERNAL_ROLES = ["super_admin", "admin", "manager", "employee", "finance", "accounts", "bank"];

/**
 * Mirrors `AppUser` from `@/data/users.ts`.
 *
 * `role` is singular here because the table renders one badge, but a Borofirst
 * user holds MANY roles — `roles` carries all of them and `role` is the first,
 * used for display only. Never branch on it for authorisation.
 */
type UserRow = {
  _id: string;
  name?: string;
  email?: string;
  phone?: string;
  role?: string;
  roles: string[];
  status?: string;
  department?: string;
  departmentId?: string | null;
  managerId?: string | null;
  lastLoginAt?: string;
  createdAt?: string;
};

function fmt(iso?: string) {
  if (!iso) return "—";
  try { return format(new Date(iso), "dd MMM yyyy"); } catch { return "—"; }
}

/**
 * `ROLE_CONFIG` is a curated set of 9 broad categories for coloring/iconing —
 * it was never meant to, and cannot, cover all ~54 real role codes seeded in
 * `roles` (accounts_executive, banking_exec, credit_analyst, team_leader, …).
 * The old fallback (`ROLE_CONFIG[role] ?? ROLE_CONFIG.customer`) silently
 * relabelled every one of those real roles as "Customer" — confirmed live:
 * once the User Management query itself was fixed (RC-1,
 * docs/RUNTIME_APPLICATION_AUDIT.md), every employee row rendered with a
 * "Customer" badge. An unmatched role now falls back to its own humanized
 * code — wrong-but-honest ("Accounts Executive") beats
 * wrong-and-misleading ("Customer").
 */
function humanizeRole(role: string) {
  return role.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function RoleBadge({ role }: { role?: string }) {
  const key = role ?? "";
  const cfg = ROLE_CONFIG[key];
  if (cfg) {
    const Icon = cfg.icon;
    return (
      <span
        className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap"
        style={{ background: cfg.bg, color: cfg.color }}
      >
        <Icon className="w-3 h-3" />
        {cfg.label}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap bg-muted text-muted-foreground">
      {role ? humanizeRole(role) : "No role"}
    </span>
  );
}

function StatusBadge({ status }: { status?: string }) {
  const cfg = STATUS_CONFIG[status ?? "active"] ?? STATUS_CONFIG.active;
  return (
    <span
      className="text-[11px] font-bold px-2.5 py-0.5 rounded-full capitalize"
      style={{ background: cfg.bg, color: cfg.color }}
    >
      {status ?? "active"}
    </span>
  );
}

export default function UsersPage() {
  useRealtime("users");
  const { context } = useIam();
  const { data: stats } = useUserStats();
  const [activeTab, setActiveTab] = useState("all");
  const [search, setSearch] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [selectedUser, setSelectedUser] = useState<UserRow | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const roleFilter = useMemo(() => {
    const tab = TABS.find((t) => t.id === activeTab);
    if (!tab || !tab.roleFilter) return undefined;
    if (tab.roleFilter === "internal") return undefined; // handled client-side
    return tab.roleFilter;
  }, [activeTab]);

  const { data: rawUsers, isLoading } = useUsers(search);

  // Adapt the Supabase shape to what this table renders.
  const users: UserRow[] = useMemo(
    () =>
      (rawUsers ?? [])
        .filter((u) => !roleFilter || u.roles.includes(roleFilter))
        .map((u) => ({
          _id: u.id,
          name: u.full_name,
          email: u.email ?? undefined,
          phone: u.phone ?? undefined,
          role: u.roles[0],
          roles: u.roles,
          status: u.status,
          department: u.department ?? undefined,
          departmentId: u.department_id,
          managerId: u.reporting_manager_id,
          lastLoginAt: u.last_login_at ?? undefined,
          createdAt: u.created_at,
        })),
    [rawUsers, roleFilter],
  );

  // Filter client-side for search & internal tab
  const filtered = useMemo(() => {
    let list = users ?? [];
    if (activeTab === "internal") {
      // A user counts as internal if ANY held role is internal.
      list = list.filter((u) => u.roles.some((r) => INTERNAL_ROLES.includes(r)));
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (u) =>
          u.name?.toLowerCase().includes(q) ||
          u.email?.toLowerCase().includes(q) ||
          u.role?.toLowerCase().includes(q) ||
          u.department?.toLowerCase().includes(q)
      );
    }
    return list;
  }, [users, search, activeTab]);

  const callerRole = primaryRole(context);

  const STAT_CARDS = [
    { label: "Total Users",  value: stats?.total ?? "—", color: "oklch(0.38 0.12 245)", icon: Users },
    { label: "Active",       value: stats?.active ?? "—", color: "oklch(0.54 0.15 155)", icon: UserCheck },
    { label: "Pending",      value: stats?.pending ?? "—", color: "oklch(0.55 0.18 30)", icon: Building2 },
    { label: "Suspended",    value: stats?.suspended ?? "—", color: "oklch(0.62 0.20 25)", icon: Shield },
  ];

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      {/* Header */}
      <motion.div
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div>
          <h1 className="text-2xl font-black text-foreground">User Management</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Manage all platform users, provision internal staff, and control access roles.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setRefreshKey((k) => k + 1)}
            className="p-2.5 rounded-xl border border-border hover:bg-muted transition-colors cursor-pointer"
          >
            <RefreshCw className="w-4 h-4 text-muted-foreground" />
          </button>
          {callerRole === "super_admin" && (
            <Button
              onClick={() => setShowCreate(true)}
              className="gap-2 cursor-pointer h-10 px-5 font-semibold"
              style={{
                background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.28 0.12 250))",
                color: "white",
                border: "none",
              }}
            >
              <UserPlus className="w-4 h-4" />
              Create User
            </Button>
          )}
        </div>
      </motion.div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {STAT_CARDS.map(({ label, value, color, icon: Icon }, i) => (
          <motion.div
            key={label}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: i * 0.06 }}
            className="rounded-2xl p-4"
            style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)", boxShadow: "0 2px 8px oklch(0.38 0.12 245 / 4%)" }}
          >
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-medium text-muted-foreground">{label}</p>
              <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: `${color}15` }}>
                <Icon className="w-3.5 h-3.5" style={{ color }} />
              </div>
            </div>
            <p className="text-2xl font-black text-foreground">{value}</p>
          </motion.div>
        ))}
      </div>

      {/* Role distribution */}
      {stats && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.25 }}
          className="rounded-2xl p-5"
          style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)" }}
        >
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-4">Role Distribution</p>
          <div className="flex flex-wrap gap-2">
            {Object.entries(ROLE_CONFIG).map(([role, cfg]) => {
              const count = stats?.byRole[role] ?? 0;
              if (count === 0) return null;
              const Icon = cfg.icon;
              return (
                <span
                  key={role}
                  className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full cursor-pointer transition-all hover:opacity-80"
                  style={{ background: cfg.bg, color: cfg.color }}
                  onClick={() => {
                    if (INTERNAL_ROLES.includes(role)) setActiveTab("internal");
                    else setActiveTab(role === "customer" ? "customer" : role === "partner" ? "partner" : "all");
                    setSearch("");
                  }}
                >
                  <Icon className="w-3 h-3" />
                  {cfg.label}
                  <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px]" style={{ background: `${cfg.color}25` }}>{count}</span>
                </span>
              );
            })}
          </div>
        </motion.div>
      )}

      {/* Tabs + search */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.3 }}
        className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
      >
        {/* Tabs */}
        <div
          className="flex rounded-xl p-1 gap-1 shrink-0"
          style={{ background: "oklch(0.94 0.01 220)", border: "1px solid oklch(0.89 0.015 230)" }}
        >
          {TABS.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap"
              style={
                activeTab === tab.id
                  ? { background: "oklch(1 0 0)", color: "oklch(0.18 0.03 240)", boxShadow: "0 2px 8px oklch(0.38 0.12 245 / 8%)" }
                  : { color: "oklch(0.52 0.04 240)" }
              }
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search by name, email, role…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-10 rounded-xl"
          />
        </div>
      </motion.div>

      {/* Table */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.35 }}
        className="rounded-2xl overflow-hidden"
        style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)", boxShadow: "0 2px 8px oklch(0.38 0.12 245 / 4%)" }}
      >
        {/* Table header */}
        <div className="hidden md:grid grid-cols-[2fr_2fr_1.5fr_1.2fr_1fr_1fr_44px] gap-4 px-5 py-3 border-b border-border">
          {["User", "Email", "Role", "Department", "Last Login", "Status", ""].map((h) => (
            <span key={h} className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{h}</span>
          ))}
        </div>

        {/* Loading */}
        {isLoading && (
          <div className="divide-y divide-border">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="px-5 py-4 flex items-center gap-4">
                <Skeleton className="w-9 h-9 rounded-xl" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-48" />
                </div>
                <Skeleton className="h-6 w-20 rounded-full" />
                <Skeleton className="h-6 w-16 rounded-full" />
              </div>
            ))}
          </div>
        )}

        {/* Empty */}
        {!isLoading && filtered.length === 0 && (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><Users /></EmptyMedia>
              <EmptyTitle>No users found</EmptyTitle>
              <EmptyDescription>
                {search ? "Try adjusting your search query." : "No users in this category yet."}
              </EmptyDescription>
            </EmptyHeader>
            {callerRole === "super_admin" && !search && (
              <EmptyContent>
                <Button size="sm" onClick={() => setShowCreate(true)} className="gap-2 cursor-pointer">
                  <UserPlus className="w-4 h-4" /> Create User
                </Button>
              </EmptyContent>
            )}
          </Empty>
        )}

        {/* Rows */}
        {filtered.length > 0 && (
          <div className="divide-y divide-border">
            {filtered.map((user, i) => {
              const initials = (user.name ?? user.email ?? "?")
                .split(" ")
                .map((w) => w[0])
                .join("")
                .slice(0, 2)
                .toUpperCase();
              const avatarColor = (user.role && ROLE_CONFIG[user.role]?.color) || "oklch(0.55 0.02 230)";

              return (
                <motion.div
                  key={user._id}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.25, delay: i * 0.03 }}
                  className="grid grid-cols-1 md:grid-cols-[2fr_2fr_1.5fr_1.2fr_1fr_1fr_44px] gap-4 px-5 py-4 items-center hover:bg-muted/30 transition-colors cursor-pointer group"
                  onClick={() => setSelectedUser(user)}
                >
                  {/* User */}
                  <div className="flex items-center gap-3">
                    <div
                      className="w-9 h-9 rounded-xl flex items-center justify-center text-[11px] font-black text-white shrink-0"
                      style={{ background: `linear-gradient(135deg, ${avatarColor}, ${avatarColor}cc)` }}
                    >
                      {initials}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground truncate">{user.name ?? "Unnamed"}</p>
                      <p className="text-xs text-muted-foreground md:hidden truncate">{user.email ?? "—"}</p>
                    </div>
                  </div>

                  {/* Email */}
                  <p className="hidden md:block text-xs text-muted-foreground truncate">{user.email ?? "—"}</p>

                  {/* Role */}
                  <div className="hidden md:flex">
                    <RoleBadge role={user.role} />
                  </div>

                  {/* Dept */}
                  <p className="hidden md:block text-xs text-muted-foreground truncate">{user.department ?? "—"}</p>

                  {/* Last login */}
                  <p className="hidden md:block text-xs text-muted-foreground">{fmt(user.lastLoginAt)}</p>

                  {/* Status */}
                  <div className="hidden md:flex">
                    <StatusBadge status={user.status} />
                  </div>

                  {/* Action */}
                  <div className="hidden md:flex justify-center">
                    <button
                      className="w-8 h-8 rounded-lg flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-muted cursor-pointer"
                      onClick={(e) => { e.stopPropagation(); setSelectedUser(user); }}
                    >
                      <MoreHorizontal className="w-4 h-4 text-muted-foreground" />
                    </button>
                  </div>

                  {/* Mobile badges */}
                  <div className="md:hidden flex gap-2 flex-wrap">
                    <RoleBadge role={user.role} />
                    <StatusBadge status={user.status} />
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}

        {/* `usePaginatedQuery`'s cursor-based "load more" has no direct
            Supabase equivalent. The query returns the full authorised set —
            RLS already narrows it — so the count is shown instead of a
            pagination control that would page over data already in memory. */}
        {!isLoading && filtered.length > 0 && (
          <div className="flex justify-center border-t border-border px-5 py-3">
            <p className="text-xs text-muted-foreground" role="status">
              Showing {filtered.length} {filtered.length === 1 ? "user" : "users"}
            </p>
          </div>
        )}
      </motion.div>

      {/* Dialogs */}
      <CreateUserDialog
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onCreated={() => setRefreshKey((k) => k + 1)}
      />
      <UserDetailSheet
        user={selectedUser}
        onClose={() => setSelectedUser(null)}
        onUpdated={() => setRefreshKey((k) => k + 1)}
        callerRole={callerRole}
      />
    </div>
  );
}
