/**
 * KYC Status (customer-facing).
 *
 * Rebuilt from a fully static "Not Started" shell to the caller's real
 * `customer_kyc` row — RLS already lets a customer read their own
 * (`customer_id = auth_customer_id()`), never queried from any client before
 * this. See docs/RUNTIME_APPLICATION_AUDIT.md RC-4.
 */
import { BadgeCheck, ShieldCheck, FileText, User, Landmark } from "lucide-react";
import { motion } from "motion/react";
import { PageHeader, InfoCard } from "@/components/OperationalPage.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useAuthContext } from "@/hooks/use-iam.ts";
import { useMyKyc } from "@/data/kyc.ts";

const STATUS_CONFIG: Record<string, { bg: string; text: string; label: string }> = {
  verified:   { bg: "oklch(0.54 0.15 155 / 12%)", text: "oklch(0.45 0.14 155)", label: "Verified" },
  approved:   { bg: "oklch(0.54 0.15 155 / 12%)", text: "oklch(0.45 0.14 155)", label: "Verified" },
  pending:    { bg: "oklch(0.65 0.18 30 / 10%)",  text: "oklch(0.55 0.16 30)",  label: "Pending" },
  not_started:{ bg: "oklch(0.65 0.18 30 / 10%)",  text: "oklch(0.55 0.16 30)",  label: "Not Started" },
  in_progress:{ bg: "oklch(0.42 0.18 245 / 10%)", text: "oklch(0.38 0.12 245)", label: "In Progress" },
  submitted:  { bg: "oklch(0.42 0.18 245 / 10%)", text: "oklch(0.38 0.12 245)", label: "Submitted" },
  under_review:{ bg: "oklch(0.42 0.18 245 / 10%)",text: "oklch(0.38 0.12 245)", label: "Under Review" },
  failed:     { bg: "oklch(0.62 0.20 25 / 10%)",  text: "oklch(0.52 0.18 25)",  label: "Failed" },
  rejected:   { bg: "oklch(0.62 0.20 25 / 10%)",  text: "oklch(0.52 0.18 25)",  label: "Rejected" },
  expired:    { bg: "oklch(0.62 0.20 25 / 10%)",  text: "oklch(0.52 0.18 25)",  label: "Expired" },
  not_applicable: { bg: "oklch(0.60 0.04 240 / 10%)", text: "oklch(0.45 0.04 240)", label: "N/A" },
};

function cfg(status: string | undefined | null) {
  return STATUS_CONFIG[status ?? "not_started"] ?? STATUS_CONFIG.not_started;
}

export default function CustomerKycPage() {
  const auth = useAuthContext();
  const kyc = useMyKyc(auth?.customerId);

  const overall = cfg(kyc.data?.status);
  const steps = kyc.data
    ? [
        { label: "Identity Verification", desc: "Aadhaar / PAN verification", icon: BadgeCheck, status: kyc.data.aadhaar_status === "verified" && kyc.data.pan_status === "verified" ? "approved" : kyc.data.aadhaar_status },
        { label: "Address Verification", desc: "Proof of address confirmed", icon: ShieldCheck, status: kyc.data.address_status },
        { label: "Photo / Liveness", desc: "Photo and face match verification", icon: User, status: kyc.data.photo_status },
        { label: "Overall Review", desc: "Final approval by the KYC team", icon: Landmark, status: kyc.data.status },
      ]
    : [];

  return (
    <div className="content-container space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="KYC Status"
        subtitle="Track your Know Your Customer verification progress."
        icon={BadgeCheck}
        iconColor="oklch(0.70 0.12 175)"
      />

      {kyc.isLoading ? (
        <Skeleton className="h-24 w-full rounded-2xl" />
      ) : (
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
              <p className="text-base font-bold text-foreground">KYC Status: {overall.label}</p>
              <p className="text-sm text-muted-foreground mt-0.5">
                {kyc.data ? "Complete every step to enable loan disbursement." : "Your KYC has not started yet — it begins once your first application is submitted."}
              </p>
            </div>
          </div>
        </motion.div>
      )}

      {kyc.data && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className="xl:col-span-2 space-y-3">
            <p className="text-sm font-semibold text-foreground px-1">Verification Steps</p>
            {steps.map((step, i) => {
              const c = cfg(step.status);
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
                    style={{ background: c.bg }}
                  >
                    <step.icon className="w-5 h-5" style={{ color: c.text }} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-foreground">{step.label}</p>
                    <p className="text-xs text-muted-foreground">{step.desc}</p>
                  </div>
                  <span
                    className="text-[11px] font-semibold px-2.5 py-1 rounded-lg flex-shrink-0"
                    style={{ background: c.bg, color: c.text }}
                  >
                    {c.label}
                  </span>
                </motion.div>
              );
            })}
          </div>
          <div className="space-y-4">
            <InfoCard
              title="Why KYC Matters"
              items={[
                { label: "Faster Approval", value: "✓" },
                { label: "Higher Loan Limit", value: "✓" },
                { label: "Regulatory Compliant", value: "✓" },
                { label: "Secure Processing", value: "✓" },
              ]}
              delay={0.30}
            />
            <InfoCard
              title="Documents Required"
              items={[
                { label: "Aadhaar Card", value: "Required" },
                { label: "PAN Card", value: "Required" },
                { label: "Address Proof", value: "Required" },
                { label: "Bank Statement", value: "Required" },
              ]}
              delay={0.36}
            />
          </div>
        </div>
      )}

      {!kyc.isLoading && !kyc.data && (
        <div className="flex flex-col items-center py-12 text-center rounded-2xl" style={{ border: "1px dashed oklch(0.89 0.015 230)" }}>
          <FileText className="w-8 h-8 text-muted-foreground mb-3" />
          <p className="text-sm font-semibold text-foreground">No KYC record yet</p>
          <p className="text-xs text-muted-foreground mt-1 max-w-xs">
            Submit a loan application to begin your KYC verification.
          </p>
        </div>
      )}
    </div>
  );
}
