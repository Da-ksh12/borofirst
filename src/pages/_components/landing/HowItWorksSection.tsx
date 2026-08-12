import { motion } from "motion/react";
import { useInView } from "motion/react";
import { useRef } from "react";
import { ClipboardList, ScanLine, Calculator, Landmark, CheckCircle2 } from "lucide-react";

const STEPS = [
  {
    number: "01",
    icon: ClipboardList,
    title: "Apply Online",
    desc: "Fill out a simple digital form — personal details, loan type, and desired amount. No paperwork, no branch visits.",
    color: "oklch(0.38 0.12 245)",
    bg: "oklch(0.38 0.12 245 / 10%)",
  },
  {
    number: "02",
    icon: ScanLine,
    title: "Document Verification",
    desc: "Upload Aadhaar, PAN, income proof digitally. Our secure KYC engine verifies them in minutes.",
    color: "oklch(0.54 0.15 155)",
    bg: "oklch(0.54 0.15 155 / 10%)",
  },
  {
    number: "03",
    icon: Calculator,
    title: "Eligibility Processing",
    desc: "Our system evaluates your profile against 15+ banking criteria, finding the best matching offer for you.",
    color: "oklch(0.48 0.16 290)",
    bg: "oklch(0.48 0.16 290 / 10%)",
  },
  {
    number: "04",
    icon: Landmark,
    title: "Bank Approval",
    desc: "Your application is forwarded to the best-fit banking partner. Live status updates keep you informed throughout.",
    color: "oklch(0.55 0.18 30)",
    bg: "oklch(0.55 0.18 30 / 10%)",
  },
  {
    number: "05",
    icon: CheckCircle2,
    title: "Disbursement",
    desc: "Funds credited directly to your account — or policy activated instantly for insurance products.",
    color: "oklch(0.54 0.15 155)",
    bg: "oklch(0.54 0.15 155 / 10%)",
  },
];

function StepCard({ step, index, isLast }: { step: typeof STEPS[0]; index: number; isLast: boolean }) {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, margin: "-40px" });
  const { icon: Icon, title, desc, color, number } = step;
  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, y: 28 }}
      animate={inView ? { opacity: 1, y: 0 } : {}}
      transition={{ duration: 0.5, delay: index * 0.1, ease: [0.16, 1, 0.3, 1] as const }}
      className="flex flex-col items-center text-center relative"
    >
      <div
        className="relative w-14 h-14 rounded-2xl flex items-center justify-center mb-5 z-10 shadow-lg"
        style={{ background: "oklch(1 0 0)", border: `2px solid ${color}40`, boxShadow: `0 8px 24px ${color}25` }}
      >
        <Icon className="w-7 h-7" style={{ color }} />
        <span
          className="absolute -top-2 -right-2 w-5 h-5 rounded-full text-[9px] font-black flex items-center justify-center text-white"
          style={{ background: color }}
        >
          {number}
        </span>
      </div>
      <h3 className="text-base font-bold text-foreground mb-2">{title}</h3>
      <p className="text-sm text-muted-foreground leading-relaxed">{desc}</p>
      {!isLast && <div className="lg:hidden mt-4 mb-2 text-muted-foreground/40 text-xl">↓</div>}
    </motion.div>
  );
}

export default function HowItWorksSection() {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, margin: "-80px" });

  return (
    <section id="how-it-works" className="py-24 relative overflow-hidden">
      {/* Decorative bg */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "radial-gradient(ellipse 70% 60% at 50% 100%, oklch(0.38 0.12 245 / 5%) 0%, transparent 70%)",
        }}
      />

      <div className="max-w-7xl mx-auto px-6 relative z-10">
        <motion.div
          ref={ref}
          initial={{ opacity: 0, y: 20 }}
          animate={inView ? { opacity: 1, y: 0 } : {}}
          transition={{ duration: 0.6 }}
          className="text-center mb-16"
        >
          <span
            className="inline-flex items-center gap-2 text-xs font-bold px-4 py-2 rounded-full mb-5"
            style={{
              background: "oklch(0.48 0.16 290 / 10%)",
              color: "oklch(0.40 0.14 290)",
              border: "1px solid oklch(0.48 0.16 290 / 22%)",
            }}
          >
            Simple & Transparent Process
          </span>
          <h2 className="text-3xl sm:text-4xl font-black text-foreground mb-4 text-balance">
            From Application to{" "}
            <span
              className="text-transparent bg-clip-text"
              style={{ backgroundImage: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.54 0.15 155))" }}
            >
              Disbursement
            </span>{" "}
            in 5 Steps
          </h2>
          <p className="text-muted-foreground text-lg max-w-2xl mx-auto">
            Our streamlined workflow gets you funded faster than any traditional process.
          </p>
        </motion.div>

        {/* Steps — Timeline layout */}
        <div className="relative">
          {/* Connector line (desktop) */}
          <div
            className="absolute top-16 left-0 right-0 h-0.5 hidden lg:block mx-[10%]"
            style={{
              background: "linear-gradient(90deg, oklch(0.38 0.12 245 / 30%), oklch(0.54 0.15 155 / 30%))",
            }}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-6">
            {STEPS.map((step, i) => (
              <StepCard key={step.title} step={step} index={i} isLast={i === STEPS.length - 1} />
            ))}
          </div>
        </div>

        {/* Bottom CTA */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5, delay: 0.4 }}
          className="text-center mt-14"
        >
          <a
            href="/onboarding"
            className="inline-flex items-center gap-2 h-14 px-10 rounded-2xl font-bold text-base cursor-pointer transition-all hover:-translate-y-0.5 hover:shadow-xl"
            style={{
              background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.28 0.12 250))",
              color: "white",
              boxShadow: "0 8px 32px oklch(0.38 0.12 245 / 30%)",
            }}
          >
            Start Your Application
            <CheckCircle2 className="w-5 h-5" />
          </a>
        </motion.div>
      </div>
    </section>
  );
}
