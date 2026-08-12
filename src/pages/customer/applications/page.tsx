/**
 * Customer My Applications — live data from Convex leads.
 */
import { useNavigate } from "react-router-dom";
import { useLeads } from "@/data/leads.ts";
import { Authenticated, Unauthenticated, AuthLoading } from "@/providers/auth-gates.tsx";
import { Layers, Plus, ArrowRight, FileText } from "lucide-react";
import { motion } from "motion/react";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Button } from "@/components/ui/button.tsx";
import { cn } from "@/lib/utils.ts";
import { format } from "date-fns";

// ── Status display config ─────────────────────────────────────────────────────

const STATUS_CONFIG: Record<string, { label: string; color: string; bg: string }> = {
  new_lead:           { label: "New",               color: "oklch(0.42 0.18 245)", bg: "oklch(0.96 0.015 245)" },
  assigned:           { label: "Assigned",          color: "oklch(0.55 0.14 60)",  bg: "oklch(0.97 0.015 60)"  },
  documents_pending:  { label: "Docs Pending",      color: "oklch(0.60 0.15 40)",  bg: "oklch(0.97 0.01 40)"   },
  under_verification: { label: "Under Verification",color: "oklch(0.52 0.12 60)",  bg: "oklch(0.97 0.01 60)"   },
  eligible:           { label: "Eligible",          color: "oklch(0.50 0.14 175)", bg: "oklch(0.97 0.01 155)"  },
  sent_to_bank:       { label: "Sent to Bank",      color: "oklch(0.45 0.14 260)", bg: "oklch(0.96 0.015 245)" },
  approved:           { label: "Approved",          color: "oklch(0.42 0.14 155)", bg: "oklch(0.97 0.01 155)"  },
  rejected:           { label: "Rejected",          color: "oklch(0.50 0.18 20)",  bg: "oklch(0.97 0.01 20)"   },
  disbursed:          { label: "Disbursed",         color: "oklch(0.38 0.14 155)", bg: "oklch(0.96 0.015 155)" },
  cross_sell_active:  { label: "Cross-sell Active", color: "oklch(0.50 0.14 175)", bg: "oklch(0.97 0.01 155)"  },
  closed:             { label: "Closed",            color: "oklch(0.55 0.02 240)", bg: "oklch(0.96 0.005 240)" },
};

// ── Inner component (authenticated) ──────────────────────────────────────────

function ApplicationsInner() {
  const navigate = useNavigate();
  const { data: leads } = useLeads();

  // Stats
  const total    = leads?.length ?? 0;
  const active   = leads?.filter(l => !["approved","disbursed","rejected","closed"].includes(l.status ?? "")).length ?? 0;
  const approved = leads?.filter(l => l.status === "approved" || l.status === "disbursed").length ?? 0;

  if (!leads) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 space-y-4 max-w-4xl mx-auto">
        <Skeleton className="h-10 w-48" />
        <div className="grid grid-cols-3 gap-3">
          {[1,2,3].map(i => <Skeleton key={i} className="h-20 rounded-2xl" />)}
        </div>
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-4xl mx-auto">
      {/* Header */}
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}
        className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center"
            style={{ background: "linear-gradient(135deg, oklch(0.42 0.18 245), oklch(0.38 0.16 260))" }}>
            <Layers className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-black text-slate-800">My Applications</h1>
            <p className="text-xs text-slate-500">Track all your loan & insurance applications</p>
          </div>
        </div>
        <Button
          onClick={() => navigate("/onboarding/customer")}
          className="cursor-pointer text-sm font-semibold"
          style={{ background: "linear-gradient(135deg, oklch(0.42 0.18 245), oklch(0.38 0.16 260))" }}
        >
          <Plus className="w-4 h-4 mr-1.5" /> New Application
        </Button>
      </motion.div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "Total Applied", value: total,    color: "oklch(0.42 0.18 245)" },
          { label: "In Progress",   value: active,   color: "oklch(0.60 0.15 40)"  },
          { label: "Approved",      value: approved, color: "oklch(0.42 0.14 155)" },
        ].map((s, i) => (
          <motion.div key={s.label}
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.05 + i * 0.05 }}
            className="rounded-2xl p-4 text-center"
            style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.91 0.01 230)" }}
          >
            <p className="text-2xl font-black" style={{ color: s.color }}>{s.value}</p>
            <p className="text-[11px] font-semibold text-slate-500 mt-0.5">{s.label}</p>
          </motion.div>
        ))}
      </div>

      {/* Application list */}
      <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, delay: 0.18 }}
        className="rounded-2xl overflow-hidden"
        style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.91 0.01 230)" }}
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <p className="text-sm font-bold text-slate-800">All Applications</p>
          <span className="text-xs font-semibold text-muted-foreground bg-secondary px-2 py-0.5 rounded-full">
            {total} total
          </span>
        </div>

        {leads.length === 0 ? (
          <div className="flex flex-col items-center py-16 px-6 text-center">
            <div className="w-14 h-14 rounded-2xl flex items-center justify-center mb-4"
              style={{ background: "oklch(0.96 0.015 245)" }}>
              <Layers className="w-7 h-7" style={{ color: "oklch(0.42 0.18 245)" }} />
            </div>
            <p className="text-sm font-bold text-slate-800 mb-1">No applications yet</p>
            <p className="text-xs text-slate-500 mb-5 max-w-[220px]">
              Submit your first loan or insurance application to get started.
            </p>
            <Button onClick={() => navigate("/onboarding/customer")} className="cursor-pointer"
              style={{ background: "linear-gradient(135deg, oklch(0.42 0.18 245), oklch(0.38 0.16 260))" }}>
              <Plus className="w-4 h-4 mr-1.5" /> Apply Now
            </Button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {leads.map((lead, i) => {
              const cfg = STATUS_CONFIG[lead.status ?? "new_lead"] ?? STATUS_CONFIG["new_lead"];
              // `lead_number` is allocated by the database, so it IS the reference —
              // the Convex version had to scrape it out of a notes field.
              const ref = lead.lead_number;

              return (
                <motion.div key={lead.id}
                  initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.25, delay: i * 0.04 }}
                  className="flex items-center gap-4 px-5 py-4 hover:bg-slate-50/60 transition-colors"
                >
                  {/* Product icon */}
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
                    style={{ background: "oklch(0.96 0.015 245)" }}>
                    <FileText className="w-4.5 h-4.5" style={{ color: "oklch(0.42 0.18 245)" }} />
                  </div>

                  {/* Details */}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-slate-800 truncate">
                      {lead.property_location ?? "Loan application"}
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Ref: <span className="font-mono font-semibold">{ref}</span>
                      {lead.requested_amount ? ` · ₹${lead.requested_amount.toLocaleString("en-IN")}` : ""}
                      {lead.created_at ? ` · ${format(new Date(lead.created_at), "dd MMM yyyy")}` : ""}
                    </p>
                  </div>

                  {/* Loan amount (md+) */}
                  {lead.requested_amount && (
                    <div className="hidden sm:block text-right flex-shrink-0">
                      <p className="text-sm font-bold text-slate-700">₹{lead.requested_amount.toLocaleString("en-IN")}</p>
                      <p className="text-[10px] text-muted-foreground">Loan amount</p>
                    </div>
                  )}

                  {/* Status badge */}
                  <div
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg flex-shrink-0"
                    style={{ background: cfg.bg }}
                  >
                    <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: cfg.color }} />
                    <span className="text-[11px] font-semibold whitespace-nowrap" style={{ color: cfg.color }}>
                      {cfg.label}
                    </span>
                  </div>

                  <ArrowRight className="w-3.5 h-3.5 text-slate-300 flex-shrink-0" />
                </motion.div>
              );
            })}
          </div>
        )}
      </motion.div>
    </div>
  );
}

// ── Page with auth guard ──────────────────────────────────────────────────────

export default function CustomerApplicationsPage() {
  const navigate = useNavigate();
  return (
    <>
      <AuthLoading>
        <div className="p-8 space-y-4 max-w-4xl mx-auto">
          {[1,2,3].map(i => <Skeleton key={i} className="h-20 rounded-2xl" />)}
        </div>
      </AuthLoading>
      <Unauthenticated>
        <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
          <p className="text-sm text-muted-foreground">Please sign in to view your applications.</p>
        </div>
      </Unauthenticated>
      <Authenticated>
        <ApplicationsInner />
      </Authenticated>
    </>
  );
}
