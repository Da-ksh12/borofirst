/**
 * Lead Management.
 *
 * ── What this page used to be ────────────────────────────────────────────
 * Every figure on this screen — the list, the counts on the status strip, the
 * product filter's options — came from `MOCK_LEADS`, a hardcoded array of
 * fabricated people (`mock-leads.ts`, deleted). `useLeads()` already existed
 * in `data/leads.ts`, fully RLS-aware, and was never imported here. A lead
 * created through the fixed `CreateLeadModal` would not have appeared on this
 * screen no matter what — the screen was reading from a different universe.
 *
 * `DEMO_ROLE: Role = "super_admin"` was also hardcoded, and
 * `ROLE_VISIBLE_STATUSES` re-filtered rows by status per that fake role. Both
 * are gone rather than fixed: `useLeads()`'s own doc comment already explains
 * why — `leads` carries RLS keyed on `can_access_case()`, so the query
 * already returns only what the caller may see. A client-side status filter
 * keyed to a role would be a second, weaker copy of a rule the database
 * already enforces, layered on top of a role that was never real to begin
 * with.
 */
import { useEffect, useMemo, useState } from "react";
import { usePermissions } from "@/hooks/use-iam.ts";
import { useSearchParams } from "react-router-dom";
import { motion, AnimatePresence } from "motion/react";
import { cn } from "@/lib/utils.ts";
import {
  Search, Plus, SlidersHorizontal, Download, RefreshCw,
  ChevronRight, X, Target, Banknote, ArrowRight, AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import LeadStatusBadge from "@/components/ui/lead-status-badge.tsx";
import { ALL_LEAD_STATUSES, leadStatusConfig } from "@/lib/lead-status.ts";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import CreateLeadModal from "./_components/CreateLeadModal.tsx";
import LeadDetailDrawer from "./_components/LeadDetailDrawer.tsx";
import { useLeads, useLeadStats, type Lead, useLead } from "@/data/leads.ts";
import { useRealtime } from "@/realtime/hooks.ts";
import { useManagers } from "@/data/users.ts";
import { exportRows, type ExportColumn } from "@/lib/export.ts";
import { notify } from "@/lib/toast.ts";

import { useCanExport } from "@/permissions/exports.ts";
const PRIORITY_COLORS: Record<string, string> = {
  low:    "bg-muted text-muted-foreground",
  medium: "bg-amber-100 text-amber-700",
  high:   "bg-orange-100 text-orange-700",
  urgent: "bg-red-100 text-red-700",
};

const LEAD_EXPORT_COLUMNS: ExportColumn<Lead>[] = [
  { header: "Lead #", value: (l) => l.lead_number },
  { header: "First Name", value: (l) => l.first_name },
  { header: "Last Name", value: (l) => l.last_name },
  { header: "Phone", value: (l) => l.phone },
  { header: "Email", value: (l) => l.email },
  { header: "Status", value: (l) => l.status },
  { header: "Priority", value: (l) => l.priority },
  { header: "Requested Amount", value: (l) => l.requested_amount },
  { header: "Created", value: (l) => l.created_at },
];

export default function LeadsPage() {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");
  const [showFilters, setShowFilters] = useState(false);
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  // Deep link from the Ctrl+K search: /leads?lead=<id> opens that lead.
  const [params, setParams] = useSearchParams();
  const deepLead = useLead(params.get("lead") ?? undefined);
  useEffect(() => {
    if (deepLead.data) setSelectedLead(deepLead.data);
  }, [deepLead.data]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const leadPerms = usePermissions();
  const canCreateLead = leadPerms.isSuperAdmin || leadPerms.can("leads", "create");

  // A lead created, assigned, or moved by anyone else with visibility into
  // this query shows up here without a refresh.
  useRealtime("leads");

  const leads = useLeads({
    search: search || undefined,
    status: statusFilter === "all" ? undefined : statusFilter,
  });
  const stats = useLeadStats();

  const rows = useMemo(() => leads.data ?? [], [leads.data]);
  const filtered = useMemo(
    () =>
      priorityFilter === "all"
        ? rows
        : rows.filter((l) => l.priority === priorityFilter),
    [rows, priorityFilter],
  );

  const canExport = useCanExport();
  const handleExport = () => {
    exportRows(filtered, LEAD_EXPORT_COLUMNS, "leads");
    notify.success("Export ready", `${filtered.length} leads downloaded`);
  };

  return (
    <div className="flex flex-col gap-5 min-h-full p-4 md:p-6">
      {/* ── Header ─────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-foreground">Lead Management</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {leads.isLoading
              ? "Loading…"
              : `${filtered.length} of ${rows.length} lead${rows.length === 1 ? "" : "s"}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canExport && (<Button
            variant="ghost"
            size="sm"
            onClick={handleExport}
            disabled={filtered.length === 0}
            className="hidden sm:flex gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Export
          </Button>)}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowFilters(!showFilters)}
            className={cn("gap-2 cursor-pointer", showFilters && "bg-blue-50 text-blue-700")}
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span className="hidden sm:inline">Filters</span>
          </Button>
          {canCreateLead && (
            <Button
              size="sm"
              onClick={() => setShowCreateModal(true)}
              className="gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              New Lead
            </Button>
          )}
        </div>
      </div>

      {/* ── Status pipeline strip ──────────────────────────────────── */}
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
        <button
          type="button"
          onClick={() => setStatusFilter("all")}
          className={cn(
            "flex-shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer",
            statusFilter === "all"
              ? "bg-slate-800 text-white border-slate-800"
              : "bg-card text-muted-foreground border-border hover:border-border",
          )}
        >
          All {stats.data ? `(${stats.data.total ?? 0})` : ""}
        </button>
        {ALL_LEAD_STATUSES.map((s) => {
          const cfg = leadStatusConfig(s);
          const count = stats.data?.[s] ?? 0;
          if (!count) return null;
          return (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(statusFilter === s ? "all" : s)}
              className={cn(
                "flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer",
                statusFilter === s
                  ? `${cfg.bg} ${cfg.color} ring-1 ${cfg.ring}`
                  : "bg-card text-muted-foreground border-border hover:border-border",
              )}
            >
              <span className={cn("w-1.5 h-1.5 rounded-full", cfg.dot)} />
              {cfg.label} ({count})
            </button>
          );
        })}
      </div>

      {/* ── Advanced filters ───────────────────────────────────────── */}
      <AnimatePresence>
        {showFilters && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="p-4 bg-card rounded-xl border border-border shadow-sm flex flex-wrap gap-3 items-end">
              <div className="flex-1 min-w-40">
                <label className="text-xs font-medium text-muted-foreground mb-1 block">Priority</label>
                <Select value={priorityFilter} onValueChange={setPriorityFilter}>
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Priority" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Priorities</SelectItem>
                    <SelectItem value="urgent">Urgent</SelectItem>
                    <SelectItem value="high">High</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="low">Low</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setStatusFilter("all");
                  setPriorityFilter("all");
                  setSearch("");
                }}
                className="cursor-pointer text-muted-foreground"
              >
                <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Reset
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Search + view toggle ────────────────────────────────────── */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search by name, email, phone, lead number..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-9 text-sm"
          />
          {search && (
            <button type="button" onClick={() => setSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer">
              <X className="w-3.5 h-3.5 text-muted-foreground hover:text-muted-foreground" />
            </button>
          )}
        </div>
        <div className="flex rounded-lg border border-border overflow-hidden">
          {(["table", "cards"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setViewMode(m)}
              className={cn(
                "px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer capitalize",
                viewMode === m ? "bg-slate-800 text-white" : "bg-card text-muted-foreground hover:bg-muted/50",
              )}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {/* ── Content ────────────────────────────────────────────────── */}
      {leads.isLoading ? (
        <div className="space-y-2">
          {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)}
        </div>
      ) : leads.error ? (
        <div role="alert" className="flex flex-col items-center justify-center py-20 text-center">
          <AlertTriangle className="w-8 h-8 text-danger mb-3" />
          <p className="text-foreground font-semibold">Could not load leads</p>
          <p className="text-sm text-muted-foreground mt-1">{(leads.error as Error).message}</p>
          <Button variant="outline" size="sm" className="mt-4" onClick={() => void leads.refetch()}>
            Try again
          </Button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mb-4">
            <Target className="w-8 h-8 text-muted-foreground/60" />
          </div>
          <p className="text-muted-foreground font-semibold">
            {rows.length === 0 ? "No leads yet" : "No leads found"}
          </p>
          <p className="text-sm text-muted-foreground mt-1">
            {rows.length === 0
              ? "Create the first lead to get started."
              : "Try adjusting your filters or search."}
          </p>
        </div>
      ) : viewMode === "table" ? (
        <LeadTable leads={filtered} onSelect={setSelectedLead} />
      ) : (
        <LeadCards leads={filtered} onSelect={setSelectedLead} />
      )}

      {/* Drawers & Modals */}
      <LeadDetailDrawer
        lead={selectedLead}
        onClose={() => {
          setSelectedLead(null);
          if (params.has("lead")) {
            params.delete("lead");
            setParams(params, { replace: true });
          }
        }}
      />
      <CreateLeadModal open={showCreateModal} onClose={() => setShowCreateModal(false)} />
    </div>
  );
}

// ── Table view ───────────────────────────────────────────────────────────────

const AVATAR_GRADIENTS = [
  ["oklch(0.54 0.15 155)", "oklch(0.40 0.14 175)"],
  ["oklch(0.42 0.18 245)", "oklch(0.38 0.16 260)"],
  ["oklch(0.55 0.18 30)", "oklch(0.45 0.15 50)"],
  ["oklch(0.48 0.16 290)", "oklch(0.38 0.13 310)"],
];

function LeadTable({ leads, onSelect }: { leads: Lead[]; onSelect: (l: Lead) => void }) {
  // Show who the lead is with, not just that it is "Assigned".
  const { data: people } = useManagers();
  const nameOf = (id: string | null) => (id ? (people ?? []).find((e) => e.id === id)?.name : undefined);
  return (
    <div className="bg-card rounded-xl border border-border overflow-hidden shadow-sm">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/50">
              <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Lead</th>
              <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Status</th>
              <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide hidden lg:table-cell">Priority</th>
              <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide hidden lg:table-cell">Requested</th>
              <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide hidden xl:table-cell">Assigned</th>
              <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide hidden md:table-cell">Date</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">
            {leads.map((lead, idx) => {
              const [c1, c2] = AVATAR_GRADIENTS[idx % AVATAR_GRADIENTS.length];
              return (
                <motion.tr
                  key={lead.id}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.03, duration: 0.2 }}
                  className="hover:bg-muted/50 transition-colors cursor-pointer group"
                  onClick={() => onSelect(lead)}
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold text-white flex-shrink-0"
                        style={{ background: `linear-gradient(135deg, ${c1}, ${c2})` }}
                      >
                        {lead.first_name.charAt(0)}{(lead.last_name ?? "").charAt(0)}
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground truncate">
                          {lead.first_name} {lead.last_name}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">
                          {lead.lead_number}
                          {lead.is_duplicate && (
                            <span title="Another lead with this mobile number is already on the books — the Branch Sales Manager decides." className="ml-2 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">Possible duplicate</span>
                          )}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <LeadStatusBadge status={lead.status} size="sm" />
                  </td>
                  <td className="px-4 py-3 hidden lg:table-cell">
                    {lead.priority ? (
                      <span className={cn("text-[10px] font-bold px-2 py-0.5 rounded-full capitalize", PRIORITY_COLORS[lead.priority] ?? "bg-muted text-muted-foreground")}>
                        {lead.priority}
                      </span>
                    ) : "—"}
                  </td>
                  <td className="px-4 py-3 hidden lg:table-cell">
                    <span className="text-sm font-semibold text-foreground">
                      {lead.requested_amount
                        ? `₹${(lead.requested_amount / 100000).toFixed(1)}L`
                        : "—"}
                    </span>
                  </td>
                  <td className="px-4 py-3 hidden xl:table-cell">
                    <span className="text-xs text-muted-foreground">{lead.assigned_to_id ? (nameOf(lead.assigned_to_id) ?? "Assigned") : "Unassigned"}</span>
                  </td>
                  <td className="px-4 py-3 hidden md:table-cell text-xs text-muted-foreground">
                    {new Date(lead.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}
                  </td>
                  <td className="px-4 py-3">
                    <ChevronRight className="w-4 h-4 text-muted-foreground/60 group-hover:text-muted-foreground transition-colors" />
                  </td>
                </motion.tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Cards view ───────────────────────────────────────────────────────────────

function LeadCards({ leads, onSelect }: { leads: Lead[]; onSelect: (l: Lead) => void }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
      {leads.map((lead, idx) => {
        const [c1, c2] = AVATAR_GRADIENTS[idx % AVATAR_GRADIENTS.length];
        return (
          <motion.div
            key={lead.id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: idx * 0.05, duration: 0.25 }}
            className="bg-card rounded-xl border border-border p-4 hover:shadow-md hover:border-blue-200 transition-all cursor-pointer group"
            onClick={() => onSelect(lead)}
          >
            <div className="flex items-start justify-between mb-3">
              <div className="flex items-center gap-2.5">
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center text-xs font-bold text-white flex-shrink-0"
                  style={{ background: `linear-gradient(135deg, ${c1}, ${c2})` }}
                >
                  {lead.first_name.charAt(0)}{(lead.last_name ?? "").charAt(0)}
                </div>
                <div>
                  <p className="text-sm font-bold text-foreground">{lead.first_name} {lead.last_name}</p>
                  <p className="text-xs text-muted-foreground">{lead.phone}</p>
                </div>
              </div>
              <LeadStatusBadge status={lead.status} size="sm" />
            </div>

            <div className="space-y-1.5 mb-3">
              {lead.requested_amount && (
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Banknote className="w-3.5 h-3.5 text-muted-foreground/60" />
                  <span className="font-semibold text-foreground ml-auto">
                    ₹{(lead.requested_amount / 100000).toFixed(1)}L
                  </span>
                </div>
              )}
              {lead.property_location && (
                <div className="text-xs text-muted-foreground truncate">{lead.property_location}</div>
              )}
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-border">
              <span className="text-xs text-muted-foreground">
                {new Date(lead.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "2-digit" })}
              </span>
              {lead.priority && (
                <span className={cn("text-[10px] font-bold px-2 py-0.5 rounded-full capitalize", PRIORITY_COLORS[lead.priority] ?? "bg-muted text-muted-foreground")}>
                  {lead.priority}
                </span>
              )}
              <ArrowRight className="w-3.5 h-3.5 text-muted-foreground/60 group-hover:text-blue-500 transition-colors" />
            </div>
          </motion.div>
        );
      })}
    </div>
  );
}
