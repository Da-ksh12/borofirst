import { motion } from "motion/react";
import { useRef } from "react";
import { useInView } from "motion/react";
import { TrendingUp, Users, Headphones, Award, ArrowRight, IndianRupee, Zap, ShieldCheck } from "lucide-react";

const BENEFITS = [
  {
    icon: IndianRupee,
    title: "Earn High Commissions",
    desc: "Industry-leading payout structure with transparent, on-time commission disbursements per loan closed.",
    color: "oklch(0.54 0.15 155)",
    bg: "oklch(0.54 0.15 155 / 10%)",
  },
  {
    icon: Zap,
    title: "Fast Lead Processing",
    desc: "Real-time lead submission, live tracking, and automated eligibility checks — zero manual follow-ups.",
    color: "oklch(0.38 0.12 245)",
    bg: "oklch(0.38 0.12 245 / 10%)",
  },
  {
    icon: Headphones,
    title: "Dedicated Partner Support",
    desc: "A relationship manager assigned to your account, with priority escalation and operational support.",
    color: "oklch(0.48 0.16 290)",
    bg: "oklch(0.48 0.16 290 / 10%)",
  },
  {
    icon: ShieldCheck,
    title: "Transparent Dashboard",
    desc: "Full visibility into your submitted leads, approval status, commission ledger, and payout history.",
    color: "oklch(0.55 0.18 30)",
    bg: "oklch(0.55 0.18 30 / 10%)",
  },
  {
    icon: Award,
    title: "Partner Recognition",
    desc: "Tiered partner rewards — Silver, Gold, and Platinum — with exclusive bonuses for top performers.",
    color: "oklch(0.65 0.14 65)",
    bg: "oklch(0.65 0.14 65 / 10%)",
  },
  {
    icon: Users,
    title: "Team Growth Support",
    desc: "Onboard your own sub-partners and DSA network — earn overriding commission on your team's business.",
    color: "oklch(0.70 0.12 175)",
    bg: "oklch(0.70 0.12 175 / 10%)",
  },
];

const PARTNER_TYPES = [
  { label: "Channel Partners", count: "120+", desc: "Direct selling agents" },
  { label: "DSAs", count: "80+", desc: "Digital sales associates" },
  { label: "Financial Advisors", count: "40+", desc: "Independent consultants" },
];

function BenefitCard({ benefit, index }: { benefit: typeof BENEFITS[0]; index: number }) {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true });
  const { icon: Icon, title, desc, color, bg } = benefit;
  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, y: 20 }}
      animate={inView ? { opacity: 1, y: 0 } : {}}
      transition={{ duration: 0.5, delay: index * 0.08, ease: [0.16, 1, 0.3, 1] as const }}
      className="p-5 rounded-2xl group hover:-translate-y-1 transition-all duration-300 hover:shadow-md cursor-default"
      style={{ background: "oklch(1 0 0 / 90%)", border: "1px solid oklch(0.89 0.015 230)" }}
    >
      <div className="w-10 h-10 rounded-xl flex items-center justify-center mb-3" style={{ background: bg }}>
        <Icon className="w-5 h-5" style={{ color }} />
      </div>
      <h4 className="text-sm font-bold text-foreground mb-1">{title}</h4>
      <p className="text-xs text-muted-foreground leading-relaxed">{desc}</p>
    </motion.div>
  );
}

export default function PartnerSection() {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, margin: "-80px" });

  return (
    <section id="partners" className="py-24 relative overflow-hidden" style={{ background: "oklch(0.975 0.005 220)" }}>
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "radial-gradient(ellipse 60% 60% at 100% 0%, oklch(0.54 0.15 155 / 6%) 0%, transparent 70%), radial-gradient(ellipse 50% 50% at 0% 100%, oklch(0.38 0.12 245 / 5%) 0%, transparent 60%)",
        }}
      />
      <div className="max-w-7xl mx-auto px-6 relative z-10">
        <div className="grid lg:grid-cols-2 gap-16 items-center">
          {/* Left */}
          <motion.div
            ref={ref}
            initial={{ opacity: 0, x: -24 }}
            animate={inView ? { opacity: 1, x: 0 } : {}}
            transition={{ duration: 0.65 }}
          >
            <span
              className="inline-flex items-center gap-2 text-xs font-bold px-4 py-2 rounded-full mb-6"
              style={{
                background: "oklch(0.54 0.15 155 / 10%)",
                color: "oklch(0.35 0.14 155)",
                border: "1px solid oklch(0.54 0.15 155 / 25%)",
              }}
            >
              <TrendingUp className="w-3.5 h-3.5" />
              Partner Network
            </span>

            <h2 className="text-3xl sm:text-4xl font-black text-foreground mb-5 text-balance">
              Build a Business with{" "}
              <span
                className="text-transparent bg-clip-text"
                style={{ backgroundImage: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.54 0.15 155))" }}
              >
                Borofirst
              </span>
            </h2>

            <p className="text-lg text-muted-foreground mb-8 leading-relaxed">
              Join 200+ active partners earning consistent income by connecting customers to the right financial products. Be a Channel Partner, DSA, or Financial Advisor — we provide the tools, you bring the clients.
            </p>

            {/* Partner type counts */}
            <div className="flex gap-4 mb-8">
              {PARTNER_TYPES.map((pt) => (
                <div
                  key={pt.label}
                  className="flex-1 rounded-2xl p-4 text-center"
                  style={{
                    background: "oklch(1 0 0 / 90%)",
                    border: "1px solid oklch(0.89 0.015 230)",
                  }}
                >
                  <p
                    className="text-2xl font-black text-transparent bg-clip-text"
                    style={{ backgroundImage: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.54 0.15 155))" }}
                  >
                    {pt.count}
                  </p>
                  <p className="text-xs font-bold text-foreground mt-1">{pt.label}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">{pt.desc}</p>
                </div>
              ))}
            </div>

            <a
              href="/partner/register"
              className="inline-flex items-center gap-2 h-14 px-8 rounded-2xl font-bold text-base cursor-pointer transition-all hover:-translate-y-0.5 hover:shadow-xl"
              style={{
                background: "linear-gradient(135deg, oklch(0.54 0.15 155), oklch(0.42 0.15 160))",
                color: "white",
                boxShadow: "0 8px 32px oklch(0.54 0.15 155 / 30%)",
              }}
            >
              Become a Partner
              <ArrowRight className="w-5 h-5" />
            </a>
          </motion.div>

          {/* Right — Benefits grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {BENEFITS.map((b, i) => (
              <BenefitCard key={b.title} benefit={b} index={i} />
            ))}
          </div>
        </div>

        {/* Partner image */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.65 }}
          className="mt-16 rounded-3xl overflow-hidden relative h-56"
        >
          <img
            src="https://images.unsplash.com/photo-1600880292089-90a7e086ee0c?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=1200&q=80"
            alt="Partner Network"
            className="w-full h-full object-cover"
          />
          <div
            className="absolute inset-0 flex items-center justify-center"
            style={{ background: "oklch(0.18 0.06 245 / 65%)" }}
          >
            <div className="text-center text-white">
              <p className="text-2xl font-black mb-2">Join India's Fastest Growing Loan Partner Network</p>
              <p className="text-white/75 text-sm">Average partner earns ₹80,000+ per month in commissions</p>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
