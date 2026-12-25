import { Link } from "react-router-dom";
import { motion } from "motion/react";
import { Target, Users, BarChart3, CheckCircle, Download, Plus, UserCheck, Briefcase, ArrowRight } from "lucide-react";
import {
  KpiCard, SectionHeader, ChartPlaceholder, TablePlaceholder,
  FilterBar, QuickAction, OperationalPanel, StatusBadge,
} from "@/components/dashboard/DashboardPrimitives.tsx";
import { exportMetrics } from "@/lib/export.ts";
import { notify } from "@/lib/toast.ts";
import { useLeadConversion, useLeadStats, useLeads } from "@/data/leads.ts";
import { useUserStats } from "@/data/users.ts";
import { formatNumber, formatPercent } from "@/data/client.ts";
import { useRealtime } from "@/realtime/hooks.ts";

import { useCanExport } from "@/permissions/exports.ts";
import { useState } from "react";
import { usePermissions } from "@/hooks/use-iam.ts";
import CreateLeadModal from "@/pages/leads/_components/CreateLeadModal.tsx";
// BUG-06: wired to live lead and team counts.
//
// Conversion is computed here from the same status counts the pipeline tiles
// use, rather than invented: converted / total. It is left EMPTY when there
// are no leads at all — 0/0 is undefined, and rendering "0%" would report a
// failure the business has not had.

export default function ManagerDashboard() {
  useRealtime("dashboard");
  const leadStats = useLeadStats();
  const userStats = useUserStats();
  const teamLeads = useLeads({ limit: 6 });

  const perms = usePermissions();
  const canCreateLead = perms.isSuperAdmin || perms.can("leads", "create");
  const [creating, setCreating] = useState(false);
  // "converted" is not a lead status: a lead is converted when it was turned into a customer and a loan file.
  const conversion = useLeadConversion();
  const total = leadStats.data?.total ?? 0;
  const converted = conversion.data?.converted ?? 0;

  const KPIs = [
    { label: "Total Leads", icon: Target, color: "oklch(0.38 0.12 245)",
      value: leadStats.isLoading ? undefined : formatNumber(total) },
    { label: "Team Members", icon: Users, color: "oklch(0.54 0.15 155)",
      value: userStats.isLoading ? undefined : formatNumber(userStats.data?.employees) },
    { label: "Conversion Rate", icon: BarChart3, color: "oklch(0.60 0.10 220)",
      value: leadStats.isLoading || conversion.isLoading || total === 0 ? undefined : formatPercent((converted / total) * 100),
      sub: total === 0 ? "No leads yet" : `${formatNumber(converted)} of ${formatNumber(total)}` },
    { label: "Converted", icon: CheckCircle, color: "oklch(0.70 0.12 175)",
      value: conversion.isLoading ? undefined : formatNumber(converted) },
  ];

  // The Export button used to have no handler at all. It exports exactly what
  // is on screen — a tile with no value exports blank, not 0, so "not
  // measured" does not silently become "zero" in a spreadsheet.
  const canExport = useCanExport();
  const handleExport = () => {
    const rows = KPIs.map((k) => ({
      metric: k.label,
      value: k.value ?? "",
      detail: k.sub ?? "",
    }));
    exportMetrics(rows, "manager-dashboard");
    notify.success("Export ready", `${rows.length} metrics downloaded`);
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <SectionHeader
        title="Manager Dashboard"
        subtitle="Team performance, lead pipelines, and conversion analytics."
        actions={
          <>
            {canExport && (<button
              type="button"
              onClick={handleExport}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg px-3 py-1.5 transition-colors cursor-pointer">
              <Download className="w-3.5 h-3.5" /> Export
            </button>)}
            {canCreateLead && (
              <button
                type="button"
                onClick={() => setCreating(true)}
                className="flex items-center gap-1.5 text-xs font-semibold text-white px-3 py-1.5 rounded-lg cursor-pointer"
                style={{ background: "linear-gradient(135deg, var(--brand-blue), var(--brand-navy))" }}
              >
                <Plus className="w-3.5 h-3.5" /> New Lead
              </button>
            )}
          </>
        }
      />

      <CreateLeadModal open={creating} onClose={() => setCreating(false)} />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {KPIs.map((k, i) => <KpiCard key={k.label} {...k} iconColor={k.color} delay={0.05 * i} />)}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <ChartPlaceholder title="Lead Pipeline" subtitle="Leads by stage" type="bar" height="h-52" delay={0.2} />
        </div>
        <ChartPlaceholder title="Win Rate" subtitle="Won vs Lost leads" type="donut" height="h-52" delay={0.25} />
      </div>

      <FilterBar filters={["All Leads", "My Team", "High Priority", "This Month", "Won"]} delay={0.3} />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {teamLeads.data && teamLeads.data.length > 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.35 }}
            className="rounded-2xl overflow-hidden bg-card border border-border shadow-sm"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <div>
                <p className="text-sm font-semibold text-foreground">Lead Pipeline</p>
                <p className="text-xs text-muted-foreground mt-0.5">Active leads assigned to your team</p>
              </div>
              <Link to="/leads" className="text-xs text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer">
                View all <ArrowRight className="w-3 h-3" />
              </Link>
            </div>
            <div className="divide-y divide-border">
              {teamLeads.data.map((l) => (
                <Link
                  key={l.id}
                  to="/leads"
                  className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-secondary/50 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{l.first_name} {l.last_name ?? ""}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {l.lead_number}{l.requested_amount ? ` · ₹${l.requested_amount.toLocaleString("en-IN")}` : ""}
                    </p>
                  </div>
                  {l.status && <StatusBadge status={l.status} />}
                </Link>
              ))}
            </div>
          </motion.div>
        ) : (
          <TablePlaceholder
            title="Lead Pipeline"
            subtitle="Active leads assigned to your team"
            columns={["Lead", "Company", "Value", "Stage", "Assigned", "Status"]}
            emptyMessage={teamLeads.isLoading ? "Loading…" : "No leads in pipeline"}
            emptyDetail={teamLeads.isLoading ? undefined : "Leads assigned to your team will appear here."}
            delay={0.35}
          />
        )}
        <OperationalPanel
          title="Team Performance"
          subtitle="Employee activity and metrics"
          message="No team performance data yet"
          detail="Employee conversion metrics and activity will appear once leads are processed."
          icon={Users}
          iconColor="oklch(0.54 0.15 155)"
          delay={0.4}
          actions={
            <Link to="/users" className="text-xs text-blue-600 hover:text-blue-800 cursor-pointer flex items-center gap-1">
              Team <ArrowRight className="w-3 h-3" />
            </Link>
          }
        />
      </div>

      <div className="rounded-2xl p-5" style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)" }}>
        <p className="text-sm font-semibold text-foreground mb-4">Quick Actions</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            { icon: Plus,      label: "Add Lead",        iconColor: "oklch(0.38 0.12 245)" },
            { icon: UserCheck, label: "Review Team",     iconColor: "oklch(0.54 0.15 155)" },
            { icon: Briefcase, label: "Manage Policies", iconColor: "oklch(0.60 0.10 220)" },
            { icon: BarChart3, label: "View Reports",    iconColor: "oklch(0.70 0.12 175)" },
          ].map((a) => <QuickAction key={a.label} {...a} />)}
        </div>
      </div>
    </div>
  );
}
