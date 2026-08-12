import { BadgeCheck, ShieldCheck, AlertCircle, Clock } from "lucide-react";
import { PageHeader, InfoCard } from "@/components/OperationalPage.tsx";
import { motion } from "motion/react";

const KYC_STEPS = [
  { label: "Identity Verification",  desc: "Aadhaar / PAN verification",     icon: BadgeCheck,  status: "pending" as const },
  { label: "Address Verification",   desc: "Proof of address confirmed",       icon: ShieldCheck, status: "pending" as const },
  { label: "Income Verification",    desc: "Salary / income documents",        icon: AlertCircle, status: "pending" as const },
  { label: "Bank Account Linking",   desc: "Bank statement / cancelled cheque", icon: Clock,      status: "pending" as const },
];

const STATUS_CONFIG = {
  verified: { bg: "oklch(0.54 0.15 155 / 12%)", text: "oklch(0.45 0.14 155)", label: "Verified" },
  pending:  { bg: "oklch(0.65 0.18 30 / 10%)",  text: "oklch(0.55 0.16 30)",  label: "Pending"  },
  failed:   { bg: "oklch(0.62 0.20 25 / 10%)",  text: "oklch(0.52 0.18 25)",  label: "Failed"   },
} as const;

export default function CustomerKycPage() {
  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">
      <PageHeader
        title="KYC Status"
        subtitle="Track your Know Your Customer verification progress."
        icon={BadgeCheck}
        iconColor="oklch(0.70 0.12 175)"
      />

      {/* Overall KYC status card */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, delay: 0.08 }}
        className="rounded-2xl p-6"
        style={{
          background: "linear-gradient(135deg, oklch(0.70 0.12 175 / 8%), oklch(0.54 0.15 155 / 6%))",
          border: "1.5px solid oklch(0.70 0.12 175 / 20%)",
        }}
      >
        <div className="flex items-center gap-4">
          <div
            className="w-14 h-14 rounded-2xl flex items-center justify-center"
            style={{ background: "oklch(0.70 0.12 175 / 15%)", border: "2px solid oklch(0.70 0.12 175 / 30%)" }}
          >
            <ShieldCheck className="w-7 h-7" style={{ color: "oklch(0.70 0.12 175)" }} />
          </div>
          <div>
            <p className="text-base font-bold text-foreground">KYC Status: Not Started</p>
            <p className="text-sm text-muted-foreground mt-0.5">Complete your KYC to enable loan disbursement.</p>
          </div>
        </div>
      </motion.div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 space-y-3">
          <p className="text-sm font-semibold text-foreground px-1">Verification Steps</p>
          {KYC_STEPS.map((step, i) => {
            const cfg = STATUS_CONFIG[step.status];
            return (
              <motion.div
                key={step.label}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.3, delay: 0.15 + i * 0.06 }}
                className="flex items-center gap-4 p-4 rounded-2xl"
                style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)" }}
              >
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
                  style={{ background: cfg.bg }}
                >
                  <step.icon className="w-5 h-5" style={{ color: cfg.text }} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-foreground">{step.label}</p>
                  <p className="text-xs text-muted-foreground">{step.desc}</p>
                </div>
                <span
                  className="text-[11px] font-semibold px-2.5 py-1 rounded-lg flex-shrink-0"
                  style={{ background: cfg.bg, color: cfg.text }}
                >
                  {cfg.label}
                </span>
              </motion.div>
            );
          })}
        </div>
        <div className="space-y-4">
          <InfoCard
            title="Why KYC Matters"
            items={[
              { label: "Faster Approval",     value: "✓" },
              { label: "Higher Loan Limit",   value: "✓" },
              { label: "Regulatory Compliant", value: "✓" },
              { label: "Secure Processing",   value: "✓" },
            ]}
            delay={0.30}
          />
          <InfoCard
            title="Documents Required"
            items={[
              { label: "Aadhaar Card",      value: "Required" },
              { label: "PAN Card",          value: "Required" },
              { label: "Address Proof",     value: "Required" },
              { label: "Bank Statement",    value: "Required" },
            ]}
            delay={0.36}
          />
        </div>
      </div>
    </div>
  );
}
