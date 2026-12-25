import { motion } from "motion/react";
import { Link } from "react-router-dom";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Authenticated, Unauthenticated } from "@/providers/auth-gates.tsx";
import {
  ArrowRight, Shield, CheckCircle, Lock, TrendingUp,
  FileText, Clock, Star
} from "lucide-react";

const STATS = [
  { value: "₹500Cr+", label: "Loans Disbursed" },
  { value: "50,000+", label: "Happy Customers" },
  { value: "200+", label: "Partner Network" },
  { value: "15+", label: "Banking Partners" },
];

const TRUST_ITEMS = [
  { icon: Shield, text: "Bank-grade Security" },
  { icon: Lock, text: "256-bit SSL" },
  { icon: CheckCircle, text: "RBI Compliant" },
  { icon: Star, text: "4.9/5 Rating" },
];

export default function HeroSection() {
  return (
    <section className="relative overflow-hidden min-h-[92vh] flex flex-col justify-center">
      {/* Background layers */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "radial-gradient(ellipse 80% 60% at 50% -10%, oklch(0.38 0.12 245 / 12%) 0%, transparent 70%), radial-gradient(ellipse 60% 50% at 90% 80%, oklch(0.54 0.15 155 / 8%) 0%, transparent 60%)",
        }}
      />
      {/* Grid pattern */}
      <div
        className="absolute inset-0 pointer-events-none opacity-[0.025]"
        style={{
          backgroundImage:
            "linear-gradient(oklch(0.38 0.12 245) 1px, transparent 1px), linear-gradient(90deg, oklch(0.38 0.12 245) 1px, transparent 1px)",
          backgroundSize: "64px 64px",
        }}
      />

      <div className="max-w-7xl mx-auto px-6 py-16 md:py-24 relative z-10 w-full">
        <div className="grid lg:grid-cols-2 gap-16 items-center">
          {/* Left content */}
          <div>
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.1 }}
            >
              <span
                className="inline-flex items-center gap-2 text-xs font-bold px-4 py-2 rounded-full mb-6"
                style={{
                  background: "oklch(0.54 0.15 155 / 10%)",
                  color: "oklch(0.35 0.14 155)",
                  border: "1px solid oklch(0.54 0.15 155 / 25%)",
                }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full animate-pulse"
                  style={{ background: "oklch(0.54 0.15 155)" }}
                />
                India's Trusted Loan & Insurance Platform
              </span>

              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-black leading-[1.1] tracking-tight text-balance mb-6">
                Your Financial{" "}
                <span
                  className="text-transparent bg-clip-text block"
                  style={{
                    backgroundImage:
                      "linear-gradient(135deg, oklch(0.38 0.12 245) 0%, oklch(0.54 0.15 155) 100%)",
                  }}
                >
                  Freedom Starts
                </span>
                Here.
              </h1>

              <p className="text-lg text-muted-foreground leading-relaxed mb-8 max-w-lg">
                Get home loans, business loans, vehicle finance, and insurance — all under one roof. Fast approvals, secure KYC, and a dedicated partner network working for you.
              </p>

              {/* CTAs */}
              <div className="flex flex-wrap gap-3 mb-10">
                <Unauthenticated>
                  <a
                    href="/onboarding"
                    className="h-14 px-8 rounded-2xl text-base font-bold flex items-center gap-2 cursor-pointer transition-all hover:-translate-y-0.5 hover:shadow-xl"
                    style={{
                      background: "linear-gradient(135deg, oklch(0.38 0.12 245) 0%, oklch(0.28 0.12 250) 100%)",
                      color: "white",
                      boxShadow: "0 8px 32px oklch(0.38 0.12 245 / 35%)",
                    }}
                  >
                    Apply Now
                    <ArrowRight className="w-5 h-5" />
                  </a>
                </Unauthenticated>
                <Authenticated>
                  <Link
                    to="/dashboard"
                    className="h-14 px-8 rounded-2xl text-base font-bold flex items-center gap-2 cursor-pointer transition-all hover:-translate-y-0.5 hover:shadow-xl"
                    style={{
                      background: "linear-gradient(135deg, oklch(0.38 0.12 245) 0%, oklch(0.28 0.12 250) 100%)",
                      color: "white",
                      boxShadow: "0 8px 32px oklch(0.38 0.12 245 / 35%)",
                    }}
                  >
                    Go to Dashboard
                    <ArrowRight className="w-5 h-5" />
                  </Link>
                </Authenticated>
                <a
                  href="#partners"
                  className="h-14 px-8 rounded-2xl text-base font-bold flex items-center gap-2 cursor-pointer transition-all hover:-translate-y-0.5"
                  style={{
                    background: "oklch(1 0 0 / 80%)",
                    backdropFilter: "blur(12px)",
                    border: "1px solid oklch(0.89 0.015 230)",
                    color: "oklch(0.25 0.06 245)",
                    boxShadow: "0 4px 16px oklch(0.38 0.12 245 / 8%)",
                  }}
                >
                  Partner With Us
                </a>
              </div>

              {/* Secondary CTAs */}
              <div className="flex items-center gap-6 text-sm">
                <Unauthenticated>
                  <SignInButton
                    variant="ghost"
                    showIcon={false}
                    signInText="Track Application"
                    aria-label="Track Application"
                    className="flex items-center gap-1.5 text-muted-foreground hover:text-foreground transition-colors cursor-pointer font-medium h-auto p-0"
                  />
                </Unauthenticated>
                <Authenticated>
                  <Link to="/my-applications" className="flex items-center gap-1.5 text-muted-foreground hover:text-foreground transition-colors cursor-pointer font-medium">
                    <FileText className="w-4 h-4" />
                    Track Application
                  </Link>
                </Authenticated>
                <span className="w-1 h-1 rounded-full bg-border" />
                <a href="#services" className="flex items-center gap-1.5 text-muted-foreground hover:text-foreground transition-colors cursor-pointer font-medium">
                  <TrendingUp className="w-4 h-4" />
                  Explore Services
                </a>
              </div>
            </motion.div>

            {/* Trust badges */}
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.5 }}
              className="flex flex-wrap gap-2 mt-10"
            >
              {TRUST_ITEMS.map(({ icon: Icon, text }) => (
                <span
                  key={text}
                  className="flex items-center gap-1.5 text-[11px] font-semibold px-3 py-1.5 rounded-full"
                  style={{
                    background: "oklch(1 0 0 / 90%)",
                    border: "1px solid oklch(0.89 0.015 230)",
                    color: "oklch(0.45 0.08 240)",
                  }}
                >
                  <Icon className="w-3 h-3" style={{ color: "oklch(0.54 0.15 155)" }} />
                  {text}
                </span>
              ))}
            </motion.div>
          </div>

          {/* Right: Visual dashboard card */}
          <motion.div
            initial={{ opacity: 0, x: 32, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            transition={{ duration: 0.7, delay: 0.3, ease: [0.16, 1, 0.3, 1] as const }}
            className="hidden lg:block relative"
          >
            {/* Main image card */}
            <div
              className="rounded-3xl overflow-hidden relative"
              style={{
                boxShadow: "0 32px 80px oklch(0.38 0.12 245 / 18%), 0 8px 24px oklch(0.38 0.12 245 / 10%)",
                border: "1px solid oklch(0.89 0.015 230 / 80%)",
              }}
            >
              <img
                src="https://images.unsplash.com/photo-1551288049-bebda4e38f71?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&w=800&q=80"
                alt="Financial Dashboard"
                className="w-full h-72 object-cover"
              />
              {/* Overlay gradient */}
              <div
                className="absolute inset-0"
                style={{
                  background: "linear-gradient(to bottom, transparent 40%, oklch(0.18 0.06 245 / 80%) 100%)",
                }}
              />
              {/* Overlay text */}
              <div className="absolute bottom-0 left-0 right-0 p-6">
                <p className="text-white text-sm font-semibold mb-1">Borofirst Operations Dashboard</p>
                <p className="text-white/70 text-xs">Real-time loan pipeline & partner analytics</p>
              </div>
            </div>

            {/* Floating stat cards */}
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.7, duration: 0.5 }}
              className="absolute -bottom-6 -left-6 rounded-2xl p-4 shadow-xl"
              style={{
                background: "oklch(1 0 0 / 95%)",
                backdropFilter: "blur(20px)",
                border: "1px solid oklch(0.89 0.015 230)",
                boxShadow: "0 16px 48px oklch(0.38 0.12 245 / 14%)",
              }}
            >
              <div className="flex items-center gap-3">
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center"
                  style={{ background: "oklch(0.54 0.15 155 / 12%)" }}
                >
                  <CheckCircle className="w-5 h-5" style={{ color: "oklch(0.54 0.15 155)" }} />
                </div>
                <div>
                  <p className="text-lg font-black text-foreground leading-none">₹2.4Cr</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">Disbursed Today</p>
                </div>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: -16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.85, duration: 0.5 }}
              className="absolute -top-4 -right-4 rounded-2xl p-4 shadow-xl"
              style={{
                background: "oklch(1 0 0 / 95%)",
                backdropFilter: "blur(20px)",
                border: "1px solid oklch(0.89 0.015 230)",
                boxShadow: "0 16px 48px oklch(0.38 0.12 245 / 14%)",
              }}
            >
              <div className="flex items-center gap-3">
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center"
                  style={{ background: "oklch(0.38 0.12 245 / 10%)" }}
                >
                  <Clock className="w-5 h-5" style={{ color: "oklch(0.38 0.12 245)" }} />
                </div>
                <div>
                  <p className="text-lg font-black text-foreground leading-none">4 hrs</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">Avg Approval Time</p>
                </div>
              </div>
            </motion.div>
          </motion.div>
        </div>

        {/* Stats row */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.65 }}
          className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-20 pt-12 border-t border-border"
        >
          {STATS.map(({ value, label }) => (
            <div key={label} className="text-center">
              <p
                className="text-3xl font-black text-transparent bg-clip-text mb-1"
                style={{
                  backgroundImage: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.54 0.15 155))",
                }}
              >
                {value}
              </p>
              <p className="text-sm text-muted-foreground font-medium">{label}</p>
            </div>
          ))}
        </motion.div>
      </div>
    </section>
  );
}
