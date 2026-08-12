import { motion } from "motion/react";
import { useRef } from "react";
import { useInView } from "motion/react";
import { Activity, Users, TrendingUp, CheckCircle, Clock, Bell } from "lucide-react";

// Mini dashboard mockup cards
const PIPELINE_ITEMS = [
  { ref: "BF-2601", name: "Rahul Sharma", product: "Home Loan", amount: "₹45L", status: "Approved", statusColor: "oklch(0.54 0.15 155)" },
  { ref: "BF-2602", name: "Priya Nair", product: "Business Loan", amount: "₹12L", status: "In Review", statusColor: "oklch(0.55 0.18 30)" },
  { ref: "BF-2603", name: "Arun Kumar", product: "Vehicle Loan", amount: "₹8L", status: "Processing", statusColor: "oklch(0.38 0.12 245)" },
  { ref: "BF-2604", name: "Sunita Devi", product: "Health Insurance", amount: "₹5L", status: "KYC Pending", statusColor: "oklch(0.48 0.16 290)" },
];

const METRICS = [
  { icon: TrendingUp, label: "This Month", value: "₹4.2Cr", sub: "Disbursements", color: "oklch(0.54 0.15 155)" },
  { icon: Users, label: "Active Leads", value: "127", sub: "In Pipeline", color: "oklch(0.38 0.12 245)" },
  { icon: CheckCircle, label: "Approved", value: "89%", sub: "Approval Rate", color: "oklch(0.54 0.15 155)" },
  { icon: Clock, label: "Avg. TAT", value: "31hrs", sub: "Turnaround Time", color: "oklch(0.55 0.18 30)" },
];

export default function OperationalPreviewSection() {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, margin: "-80px" });

  return (
    <section className="py-24 relative overflow-hidden" style={{ background: "oklch(0.975 0.005 220)" }}>
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: "radial-gradient(ellipse 70% 50% at 50% 50%, oklch(0.38 0.12 245 / 4%) 0%, transparent 70%)",
        }}
      />
      <div className="max-w-7xl mx-auto px-6 relative z-10">
        <motion.div
          ref={ref}
          initial={{ opacity: 0, y: 20 }}
          animate={inView ? { opacity: 1, y: 0 } : {}}
          transition={{ duration: 0.6 }}
          className="text-center mb-14"
        >
          <span
            className="inline-flex items-center gap-2 text-xs font-bold px-4 py-2 rounded-full mb-5"
            style={{
              background: "oklch(0.38 0.12 245 / 8%)",
              color: "oklch(0.38 0.12 245)",
              border: "1px solid oklch(0.38 0.12 245 / 20%)",
            }}
          >
            <Activity className="w-3.5 h-3.5" />
            Live Operations Platform
          </span>
          <h2 className="text-3xl sm:text-4xl font-black text-foreground mb-4 text-balance">
            A Real Fintech{" "}
            <span
              className="text-transparent bg-clip-text"
              style={{ backgroundImage: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.54 0.15 155))" }}
            >
              Operating System
            </span>
          </h2>
          <p className="text-muted-foreground text-lg max-w-2xl mx-auto">
            From lead intake to final disbursement — every step managed, tracked, and optimised in one platform.
          </p>
        </motion.div>

        {/* Dashboard mockup */}
        <motion.div
          initial={{ opacity: 0, y: 32 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-60px" }}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] as const }}
          className="rounded-3xl overflow-hidden"
          style={{
            background: "oklch(0.18 0.06 245)",
            border: "1px solid oklch(1 0 0 / 10%)",
            boxShadow: "0 32px 80px oklch(0.38 0.12 245 / 20%), 0 8px 24px oklch(0.18 0.06 245 / 30%)",
          }}
        >
          {/* Dashboard top bar */}
          <div
            className="flex items-center justify-between px-6 py-4 border-b"
            style={{ borderColor: "oklch(1 0 0 / 8%)" }}
          >
            <div className="flex items-center gap-3">
              <div className="flex gap-1.5">
                <div className="w-3 h-3 rounded-full" style={{ background: "oklch(0.65 0.25 30)" }} />
                <div className="w-3 h-3 rounded-full" style={{ background: "oklch(0.75 0.20 70)" }} />
                <div className="w-3 h-3 rounded-full" style={{ background: "oklch(0.70 0.20 145)" }} />
              </div>
              <span className="text-white/40 text-xs ml-2">Borofirst Operations — Manager Dashboard</span>
            </div>
            <div className="flex items-center gap-3">
              <span
                className="flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full"
                style={{ background: "oklch(0.54 0.15 155 / 15%)", color: "oklch(0.54 0.15 155)" }}
              >
                <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: "oklch(0.54 0.15 155)" }} />
                Live
              </span>
              <Bell className="w-4 h-4 text-white/40" />
            </div>
          </div>

          <div className="p-6">
            {/* Metric cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
              {METRICS.map(({ icon: Icon, label, value, sub, color }) => (
                <div
                  key={label}
                  className="rounded-xl p-4"
                  style={{ background: "oklch(1 0 0 / 5%)", border: "1px solid oklch(1 0 0 / 8%)" }}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] text-white/40 font-medium">{label}</span>
                    <Icon className="w-3.5 h-3.5" style={{ color, opacity: 0.8 }} />
                  </div>
                  <p className="text-xl font-black text-white">{value}</p>
                  <p className="text-[11px] text-white/40 mt-0.5">{sub}</p>
                </div>
              ))}
            </div>

            {/* Pipeline table */}
            <div
              className="rounded-xl overflow-hidden"
              style={{ border: "1px solid oklch(1 0 0 / 8%)" }}
            >
              <div
                className="flex items-center justify-between px-4 py-3 border-b"
                style={{ borderColor: "oklch(1 0 0 / 8%)", background: "oklch(1 0 0 / 4%)" }}
              >
                <span className="text-xs font-bold text-white/60">Recent Applications</span>
                <span className="text-[11px] text-white/35">View All →</span>
              </div>
              <div className="divide-y" style={{ borderColor: "oklch(1 0 0 / 6%)" }}>
                {PIPELINE_ITEMS.map((item) => (
                  <div key={item.ref} className="flex items-center justify-between px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-[10px] font-bold text-white"
                        style={{ background: "oklch(0.38 0.12 245 / 25%)" }}
                      >
                        {item.name.charAt(0)}
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-white/80">{item.name}</p>
                        <p className="text-[10px] text-white/35">{item.ref} · {item.product}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="text-xs font-bold text-white/70 hidden sm:block">{item.amount}</span>
                      <span
                        className="text-[10px] font-bold px-2.5 py-1 rounded-full"
                        style={{
                          background: `${item.statusColor}20`,
                          color: item.statusColor,
                          border: `1px solid ${item.statusColor}30`,
                        }}
                      >
                        {item.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
