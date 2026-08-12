import { motion } from "motion/react";
import { useInView } from "motion/react";
import { useRef } from "react";
import {
  ShieldCheck, Zap, Users, Building2, ScanLine, Globe,
  Lock, BarChart3
} from "lucide-react";

const FEATURES = [
  {
    icon: ShieldCheck,
    title: "Secure KYC Architecture",
    desc: "End-to-end encrypted Aadhaar & PAN verification with multi-bank KYC compliance built-in.",
    color: "oklch(0.38 0.12 245)",
    bg: "oklch(0.38 0.12 245 / 10%)",
  },
  {
    icon: Zap,
    title: "Real-time Processing",
    desc: "Instant lead routing, automated eligibility checks, and live status updates across all channels.",
    color: "oklch(0.54 0.15 155)",
    bg: "oklch(0.54 0.15 155 / 10%)",
  },
  {
    icon: Users,
    title: "Role-Based Operations",
    desc: "9 specialised access tiers — from Super Admin to Customer — each with tailored workflows.",
    color: "oklch(0.48 0.16 290)",
    bg: "oklch(0.48 0.16 290 / 10%)",
  },
  {
    icon: Building2,
    title: "Multi-Bank Support",
    desc: "Integrated with 15+ banking partners for seamless loan origination and disbursement.",
    color: "oklch(0.55 0.18 30)",
    bg: "oklch(0.55 0.18 30 / 10%)",
  },
  {
    icon: ScanLine,
    title: "Smart Onboarding",
    desc: "Digital onboarding with auto-fill, document uploads, and real-time validation — zero paperwork.",
    color: "oklch(0.45 0.14 260)",
    bg: "oklch(0.45 0.14 260 / 10%)",
  },
  {
    icon: Globe,
    title: "Pan-India Network",
    desc: "Operating across 200+ cities with local channel partners and DSAs driving last-mile delivery.",
    color: "oklch(0.60 0.10 220)",
    bg: "oklch(0.60 0.10 220 / 10%)",
  },
  {
    icon: Lock,
    title: "Enterprise Security",
    desc: "ISO-aligned data handling, role-gated access controls, and complete audit trail logging.",
    color: "oklch(0.65 0.14 65)",
    bg: "oklch(0.65 0.14 65 / 10%)",
  },
  {
    icon: BarChart3,
    title: "Analytics & Insights",
    desc: "Live dashboards for pipeline health, team performance, commission tracking, and disbursement metrics.",
    color: "oklch(0.70 0.12 175)",
    bg: "oklch(0.70 0.12 175 / 10%)",
  },
];

function FeatureCard({ feature, index }: { feature: typeof FEATURES[0]; index: number }) {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, margin: "-60px" });
  const { icon: Icon, title, desc, color, bg } = feature;

  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, y: 28 }}
      animate={inView ? { opacity: 1, y: 0 } : {}}
      transition={{ duration: 0.5, delay: index * 0.07, ease: [0.16, 1, 0.3, 1] as const }}
      className="group p-6 rounded-2xl cursor-default transition-all duration-300 hover:-translate-y-1 hover:shadow-lg"
      style={{
        background: "oklch(1 0 0 / 90%)",
        border: "1px solid oklch(0.89 0.015 230)",
        backdropFilter: "blur(8px)",
      }}
    >
      <div
        className="w-12 h-12 rounded-xl flex items-center justify-center mb-4 group-hover:scale-105 transition-transform duration-300"
        style={{ background: bg }}
      >
        <Icon className="w-6 h-6" style={{ color }} />
      </div>
      <h3 className="text-base font-bold text-foreground mb-2">{title}</h3>
      <p className="text-sm text-muted-foreground leading-relaxed">{desc}</p>
    </motion.div>
  );
}

export default function TrustSection() {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, margin: "-80px" });

  return (
    <section className="py-24 relative overflow-hidden">
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: "radial-gradient(ellipse 60% 50% at 10% 50%, oklch(0.38 0.12 245 / 4%) 0%, transparent 60%)",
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
            Enterprise Infrastructure
          </span>
          <h2 className="text-3xl sm:text-4xl font-black text-foreground mb-4 text-balance">
            Built for Trust, Designed for{" "}
            <span
              className="text-transparent bg-clip-text"
              style={{ backgroundImage: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.54 0.15 155))" }}
            >
              Scale
            </span>
          </h2>
          <p className="text-muted-foreground text-lg max-w-2xl mx-auto leading-relaxed">
            Every component of Borofirst is engineered for compliance, security, and high-throughput financial operations.
          </p>
        </motion.div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {FEATURES.map((f, i) => (
            <FeatureCard key={f.title} feature={f} index={i} />
          ))}
        </div>
      </div>
    </section>
  );
}
