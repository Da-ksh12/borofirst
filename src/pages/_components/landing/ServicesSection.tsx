import { motion } from "motion/react";
import { useInView } from "motion/react";
import { useRef } from "react";
import { ArrowRight, Home, Briefcase, Car, GraduationCap, Heart, Shield } from "lucide-react";

const PRODUCTS = [
  {
    icon: Home,
    title: "Home Loan",
    tagline: "Own your dream home",
    desc: "Loans up to ₹5 Crore with competitive rates, fast approvals, and doorstep service.",
    benefits: ["Up to 90% funding", "Rates from 8.5% p.a.", "30-year tenure"],
    accent: "oklch(0.38 0.12 245)",
    bg: "oklch(0.38 0.12 245 / 8%)",
    img: "https://images.unsplash.com/photo-1560518883-ce09059eeffa?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=400&q=80",
  },
  {
    icon: Briefcase,
    title: "Business Loan",
    tagline: "Fuel your growth",
    desc: "Unsecured & secured business loans for MSMEs with minimal documentation.",
    benefits: ["Up to ₹2 Crore", "No collateral options", "48-hr disbursement"],
    accent: "oklch(0.54 0.15 155)",
    bg: "oklch(0.54 0.15 155 / 8%)",
    img: "https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=400&q=80",
  },
  {
    icon: Car,
    title: "Vehicle Loan",
    tagline: "Drive your aspirations",
    desc: "Two-wheeler to commercial vehicles — quick loans with same-day approvals.",
    benefits: ["Up to 100% on-road", "From 9% p.a.", "Flexible tenure"],
    accent: "oklch(0.55 0.18 30)",
    bg: "oklch(0.55 0.18 30 / 8%)",
    img: "https://images.unsplash.com/photo-1503376780353-7e6692767b70?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=400&q=80",
  },
  {
    icon: GraduationCap,
    title: "Education Loan",
    tagline: "Invest in your future",
    desc: "Fund higher education in India and abroad with moratorium periods and tax benefits.",
    benefits: ["Up to ₹50 Lakhs", "Moratorium period", "Tax benefits u/s 80E"],
    accent: "oklch(0.48 0.16 290)",
    bg: "oklch(0.48 0.16 290 / 8%)",
    img: "https://images.unsplash.com/photo-1523050854058-8df90110c9f1?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=400&q=80",
  },
  {
    icon: Heart,
    title: "Health Insurance",
    tagline: "Protect what matters",
    desc: "Comprehensive health covers from top insurers with cashless hospitalisation across India.",
    benefits: ["Cashless at 10,000+ hospitals", "Pre & post hospitalisation", "Family floater plans"],
    accent: "oklch(0.65 0.14 65)",
    bg: "oklch(0.65 0.14 65 / 8%)",
    img: "https://images.unsplash.com/photo-1559757175-0eb30cd8c063?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=400&q=80",
  },
  {
    icon: Shield,
    title: "Life Insurance",
    tagline: "Secure your family's future",
    desc: "Term plans and ULIPs offering high coverage with maximum flexibility and tax savings.",
    benefits: ["Cover up to ₹10 Crore", "Term & ULIP options", "Tax savings u/s 80C"],
    accent: "oklch(0.70 0.12 175)",
    bg: "oklch(0.70 0.12 175 / 8%)",
    img: "https://images.unsplash.com/photo-1568992687947-868a62a9f521?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=400&q=80",
  },
];

function ProductCard({ product, index }: { product: typeof PRODUCTS[0]; index: number }) {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, margin: "-60px" });
  const { icon: Icon, title, tagline, desc, benefits, accent, bg, img } = product;

  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, y: 32 }}
      animate={inView ? { opacity: 1, y: 0 } : {}}
      transition={{ duration: 0.55, delay: (index % 3) * 0.1, ease: [0.16, 1, 0.3, 1] as const }}
      className="group flex flex-col rounded-3xl overflow-hidden cursor-pointer transition-all duration-300 hover:-translate-y-2 hover:shadow-2xl"
      style={{
        background: "oklch(1 0 0)",
        border: "1px solid oklch(0.89 0.015 230)",
        boxShadow: "0 4px 24px oklch(0.38 0.12 245 / 6%)",
      }}
    >
      {/* Image */}
      <div className="relative overflow-hidden h-44">
        <img
          src={img}
          alt={title}
          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
        />
        <div className="absolute inset-0" style={{ background: "linear-gradient(to bottom, transparent 40%, oklch(0.1 0.05 245 / 60%) 100%)" }} />
        <div
          className="absolute top-4 right-4 w-10 h-10 rounded-xl flex items-center justify-center"
          style={{ background: bg, backdropFilter: "blur(8px)" }}
        >
          <Icon className="w-5 h-5" style={{ color: accent }} />
        </div>
      </div>

      {/* Content */}
      <div className="flex flex-col flex-1 p-6">
        <div className="mb-3">
          <p className="text-[11px] font-bold uppercase tracking-wider mb-1" style={{ color: accent }}>{tagline}</p>
          <h3 className="text-xl font-black text-foreground">{title}</h3>
        </div>
        <p className="text-sm text-muted-foreground leading-relaxed mb-4 flex-1">{desc}</p>

        {/* Benefits */}
        <ul className="space-y-1.5 mb-6">
          {benefits.map((b) => (
            <li key={b} className="flex items-center gap-2 text-sm text-foreground">
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ background: accent }}
              />
              {b}
            </li>
          ))}
        </ul>

        <a
          href="/onboarding"
          className="flex items-center justify-between px-5 py-3 rounded-xl font-semibold text-sm transition-all duration-200 cursor-pointer"
          style={{
            background: bg,
            color: accent,
            border: `1px solid ${accent}30`,
          }}
        >
          Apply Now
          <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
        </a>
      </div>
    </motion.div>
  );
}

export default function ServicesSection() {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, margin: "-80px" });

  return (
    <section id="services" className="py-24 relative" style={{ background: "oklch(0.975 0.005 220)" }}>
      <div className="max-w-7xl mx-auto px-6">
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
              background: "oklch(0.54 0.15 155 / 10%)",
              color: "oklch(0.35 0.14 155)",
              border: "1px solid oklch(0.54 0.15 155 / 25%)",
            }}
          >
            Our Products & Services
          </span>
          <h2 className="text-3xl sm:text-4xl font-black text-foreground mb-4 text-balance">
            Every Financial Need,{" "}
            <span
              className="text-transparent bg-clip-text"
              style={{ backgroundImage: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.54 0.15 155))" }}
            >
              One Platform
            </span>
          </h2>
          <p className="text-muted-foreground text-lg max-w-2xl mx-auto leading-relaxed">
            From home loans to life insurance — get expert guidance and competitive offers, all in one place.
          </p>
        </motion.div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {PRODUCTS.map((p, i) => (
            <ProductCard key={p.title} product={p} index={i} />
          ))}
        </div>
      </div>
    </section>
  );
}
