/**
 * Customer Dashboard — live data: own applications, KPI counts, quick links.
 */
import { motion } from "motion/react";
import { Link, useNavigate } from "react-router-dom";
import {
  FileText, Bell, Plus, ArrowRight, BadgeCheck,
  Layers, PhoneCall, Upload, Clock, CheckCircle2, XCircle, Banknote,
} from "lucide-react";
import { useLeads } from "@/data/leads.ts";
import { useUnreadCount } from "@/data/notifications.ts";
import LeadStatusBadge from "@/components/ui/lead-status-badge.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { format } from "date-fns";
import { cn } from "@/lib/utils.ts";
import { useRealtime } from "@/realtime/hooks.ts";

const PORTAL_LINKS = [
  { label: "My Applications", href: "/my-applications",    icon: Layers,    color: "oklch(0.42 0.18 245)" },
  { label: "Upload Documents",href: "/customer/documents", icon: Upload,    color: "oklch(0.54 0.15 155)" },
  { label: "KYC Status",      href: "/customer/kyc",       icon: BadgeCheck,color: "oklch(0.70 0.12 175)" },
  { label: "Support",         href: "/customer/support",   icon: PhoneCall, color: "oklch(0.65 0.14 65)"  },
];

// Was a second, independent copy of the invented 11-value status vocabulary
// already found and fixed in lib/lead-status.ts — it didn't match the real
// 15-value `lead_status` enum either, and would render nothing for any
// status the fake list didn't happen to include. leadStatusConfig() is the
// one place this mapping lives now.

export default function CustomerDashboard() {
  useRealtime("leads");
  const navigate = useNavigate();
  // RLS scopes `leads` to the caller, so this returns only their own.
  const { data: leads } = useLeads();
  const { data: unread, isLoading: unreadLoading } = useUnreadCount();

  const total    = leads?.length ?? 0;
  const active   = leads?.filter(l => !["approved","disbursed","rejected","closed"].includes(l.status ?? "")).length ?? 0;
  const approved = leads?.filter(l => l.status === "approved" || l.status === "disbursed").length ?? 0;
  const recent   = leads?.filter(l => true).slice(0, 3) ?? [];

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-3xl mx-auto">

      {/* Header */}
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}
        className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-lg font-black text-slate-800">My Dashboard</h1>
          <p className="text-xs text-slate-500">Track your applications, documents, and KYC status.</p>
        </div>
        <Link
          to="/onboarding/customer"
          className="flex items-center gap-1.5 text-xs font-semibold text-white px-3 py-1.5 rounded-lg cursor-pointer"
          style={{ background: "linear-gradient(135deg, oklch(0.42 0.18 245), oklch(0.38 0.16 260))" }}
        >
          <Plus className="w-3.5 h-3.5" /> New Application
        </Link>
      </motion.div>

      {/* KPI Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Applications",  value: leads === undefined ? null : total,    icon: FileText,   color: "oklch(0.42 0.18 245)" },
          { label: "In Progress",   value: leads === undefined ? null : active,   icon: Clock,      color: "oklch(0.60 0.15 40)"  },
          { label: "Approved",      value: leads === undefined ? null : approved, icon: CheckCircle2,color: "oklch(0.42 0.14 155)" },
          { label: "Notifications", value: unreadLoading ? null : unread ?? 0,    icon: Bell,       color: "oklch(0.65 0.14 65)"  },
        ].map((k, i) => (
          <motion.div key={k.label}
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.05 + i * 0.05 }}
            className="rounded-2xl p-4"
            style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.91 0.01 230)" }}
          >
            <div className="w-8 h-8 rounded-lg flex items-center justify-center mb-2"
              style={{ background: `${k.color}18` }}>
              <k.icon className="w-4 h-4" style={{ color: k.color } as React.CSSProperties} />
            </div>
            {k.value !== null ? (
              <p className="text-xl font-black" style={{ color: k.color }}>{k.value}</p>
            ) : (
              <p className="text-xl font-black text-slate-300">—</p>
            )}
            <p className="text-[11px] font-semibold text-slate-500 mt-0.5">{k.label}</p>
          </motion.div>
        ))}
      </div>

      {/* Portal Quick Links */}
      <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, delay: 0.28 }}
        className="grid grid-cols-2 gap-3"
      >
        {PORTAL_LINKS.map((link) => (
          <Link key={link.href} to={link.href}
            className="flex items-center gap-3 p-4 rounded-2xl hover:shadow-md transition-all group cursor-pointer"
            style={{ background: "oklch(1 0 0)", border: `1.5px solid ${link.color}20` }}
          >
            <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0"
              style={{ background: `${link.color}15` }}>
              <link.icon className="w-4 h-4" style={{ color: link.color }} />
            </div>
            <p className="text-sm font-semibold text-foreground flex-1 min-w-0">{link.label}</p>
            <ArrowRight className="w-3.5 h-3.5 text-muted-foreground group-hover:text-foreground transition-colors flex-shrink-0" />
          </Link>
        ))}
      </motion.div>

      {/* My Applications — live data */}
      <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.35 }}
        className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <p className="text-sm font-bold text-slate-800">My Applications</p>
          <Link to="/my-applications" className="text-xs text-blue-600 flex items-center gap-1 cursor-pointer">
            View all <ArrowRight className="w-3 h-3" />
          </Link>
        </div>

        {leads === undefined ? (
          <div className="p-5 space-y-3">
            {[1,2].map(i => <Skeleton key={i} className="h-14 rounded-xl" />)}
          </div>
        ) : recent.length === 0 ? (
          <div className="flex flex-col items-center py-10 px-6 text-center">
            <div className="w-11 h-11 rounded-2xl bg-secondary flex items-center justify-center mb-3">
              <Layers className="w-5 h-5 text-muted-foreground" />
            </div>
            <p className="text-sm font-semibold text-foreground mb-1">No applications yet</p>
            <p className="text-xs text-muted-foreground max-w-[200px] mb-4">
              Once you submit an application, you can track its progress here.
            </p>
            <button
              onClick={() => navigate("/onboarding/customer")}
              className="text-xs font-semibold text-white px-3 py-1.5 rounded-lg cursor-pointer"
              style={{ background: "linear-gradient(135deg, oklch(0.42 0.18 245), oklch(0.38 0.16 260))" }}
            >
              Apply Now
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {recent.map((lead) => {
              // `lead_number` is allocated by the database, so it IS the reference.
              const ref = lead.lead_number;
              return (
                <div key={lead.id} className="flex items-center gap-3 px-5 py-3.5">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
                    style={{ background: "oklch(0.96 0.015 245)" }}>
                    <FileText className="w-3.5 h-3.5" style={{ color: "oklch(0.42 0.18 245)" }} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-slate-800 truncate">
                      {lead.property_location ?? "Loan application"}
                    </p>
                    <p className="text-[10px] text-muted-foreground font-mono">{ref}</p>
                  </div>
                  <LeadStatusBadge status={lead.status} size="sm" />
                </div>
              );
            })}
          </div>
        )}
      </motion.div>
    </div>
  );
}
