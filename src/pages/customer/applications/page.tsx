/**
 * Customer — My Applications.
 *
 * Was reading `leads` with an invented status vocabulary (`new_lead`,
 * `under_verification`, `eligible`, `sent_to_bank`, `cross_sell_active` —
 * none of which are real `lead_status` or `application_stage` values) — a
 * Convex-era leftover that was never rewired once `applications` (the real
 * engine's table) existed. A customer's lead only ever gets touched once,
 * at conversion (0063); it never again reflects what actually happens to
 * their file. This reads `applications` directly and subscribes to the
 * same realtime channel every internal application screen uses, so a stage
 * change lands here the moment it happens — not on next page load.
 */
import { useNavigate } from "react-router-dom";
import { useMyApplications } from "@/data/applications.ts";
import { useRealtime } from "@/realtime/hooks.ts";
import { Authenticated, Unauthenticated, AuthLoading } from "@/providers/auth-gates.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { Layers, Plus, ArrowRight, FileText } from "lucide-react";
import { motion } from "motion/react";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Button } from "@/components/ui/button.tsx";
import { format } from "date-fns";

const APPROVED_GROUPS = new Set(["lender", "disbursement", "closure"]);

// ── Inner component (authenticated) ──────────────────────────────────────────

function ApplicationsInner() {
  const navigate = useNavigate();
  useRealtime("applications");
  const { data: apps, isLoading } = useMyApplications();

  const total    = apps?.length ?? 0;
  const active   = apps?.filter(a => a.status_group !== "closure" && a.status_group !== "terminated").length ?? 0;
  const approved = apps?.filter(a => APPROVED_GROUPS.has(a.status_group)).length ?? 0;

  if (isLoading || !apps) {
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
            style={{ background: "linear-gradient(135deg, var(--brand-blue), var(--brand-navy))" }}>
            <Layers className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-black text-foreground">My Applications</h1>
            <p className="text-xs text-muted-foreground">Track all your loan & insurance applications, live</p>
          </div>
        </div>
        <Button
          onClick={() => navigate("/onboarding/customer")}
          className="cursor-pointer text-sm font-semibold"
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
            <p className="text-[11px] font-semibold text-muted-foreground mt-0.5">{s.label}</p>
          </motion.div>
        ))}
      </div>

      {/* Application list */}
      <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, delay: 0.18 }}
        className="rounded-2xl overflow-hidden"
        style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.91 0.01 230)" }}
      >
        <div className="px-5 py-4 border-b border-border flex items-center justify-between">
          <p className="text-sm font-bold text-foreground">All Applications</p>
          <span className="text-xs font-semibold text-muted-foreground bg-secondary px-2 py-0.5 rounded-full">
            {total} total
          </span>
        </div>

        {apps.length === 0 ? (
          <div className="flex flex-col items-center py-16 px-6 text-center">
            <div className="w-14 h-14 rounded-2xl flex items-center justify-center mb-4"
              style={{ background: "oklch(0.96 0.015 245)" }}>
              <Layers className="w-7 h-7" style={{ color: "oklch(0.42 0.18 245)" }} />
            </div>
            <p className="text-sm font-bold text-foreground mb-1">No applications yet</p>
            <p className="text-xs text-muted-foreground mb-5 max-w-[220px]">
              Once a lead you've submitted converts into a real loan file, it will appear here —
              and update live as it moves through review, sanction, and disbursement.
            </p>
            <Button onClick={() => navigate("/onboarding/customer")} className="cursor-pointer">
              <Plus className="w-4 h-4 mr-1.5" /> Apply Now
            </Button>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {apps.map((app, i) => (
              <motion.div key={app.id}
                initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.25, delay: i * 0.04 }}
                className="flex items-center gap-4 px-5 py-4 hover:bg-muted/50 transition-colors"
              >
                <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
                  style={{ background: "oklch(0.96 0.015 245)" }}>
                  <FileText className="w-4.5 h-4.5" style={{ color: "oklch(0.42 0.18 245)" }} />
                </div>

                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-foreground truncate">
                    {app.product_name ?? "Loan application"}
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Ref: <span className="font-mono font-semibold">{app.application_number}</span>
                    {app.requested_amount ? ` · ₹${app.requested_amount.toLocaleString("en-IN")}` : ""}
                    {app.created_at ? ` · ${format(new Date(app.created_at), "dd MMM yyyy")}` : ""}
                  </p>
                </div>

                {app.requested_amount && (
                  <div className="hidden sm:block text-right flex-shrink-0">
                    <p className="text-sm font-bold text-foreground">
                      ₹{(app.disbursed_amount || app.approved_amount || app.requested_amount).toLocaleString("en-IN")}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {app.disbursed_amount ? "Disbursed" : app.approved_amount ? "Approved" : "Requested"}
                    </p>
                  </div>
                )}

                <StatusChip status={app.stage} size="sm" />
                <ArrowRight className="w-3.5 h-3.5 text-muted-foreground/60 flex-shrink-0" />
              </motion.div>
            ))}
          </div>
        )}
      </motion.div>
    </div>
  );
}

// ── Page with auth guard ──────────────────────────────────────────────────────

export default function CustomerApplicationsPage() {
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
