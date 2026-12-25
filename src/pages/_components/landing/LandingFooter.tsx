import { Phone, Mail, MapPin, ArrowRight, Shield, Lock, CheckCircle } from "lucide-react";
import { Link } from "react-router-dom";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Authenticated, Unauthenticated } from "@/providers/auth-gates.tsx";

const QUICK_LINKS = [
  { label: "Home Loan", href: "#services" },
  { label: "Business Loan", href: "#services" },
  { label: "Vehicle Loan", href: "#services" },
  { label: "Education Loan", href: "#services" },
  { label: "Health Insurance", href: "#services" },
  { label: "Life Insurance", href: "#services" },
];

const COMPANY_LINKS = [
  { label: "How It Works", href: "#how-it-works" },
  { label: "Partner Programme", href: "#partners" },
  { label: "FAQ", href: "#faq" },
  { label: "Careers", href: "/legal/careers" },
  { label: "About Us", href: "/legal/about-us" },
];

const LEGAL_LINKS = [
  { label: "Privacy Policy", href: "/legal/privacy-policy" },
  { label: "Terms of Service", href: "/legal/terms-of-service" },
  { label: "Cookie Policy", href: "/legal/cookie-policy" },
  { label: "Grievance Redressal", href: "/legal/grievance" },
];

export default function LandingFooter() {
  const year = new Date().getFullYear();

  return (
    <footer
      className="relative overflow-hidden"
      style={{
        background: "oklch(0.14 0.05 245)",
        borderTop: "1px solid oklch(1 0 0 / 8%)",
      }}
    >
      {/* Gradient overlay */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "radial-gradient(ellipse 60% 60% at 80% 20%, oklch(0.54 0.15 155 / 8%) 0%, transparent 60%)",
        }}
      />

      <div className="max-w-7xl mx-auto px-6 pt-16 pb-8 relative z-10">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-10 mb-12">
          {/* Brand column */}
          <div className="lg:col-span-1">
            <img
              src="https://hercules-cdn.com/file_4fotBdZ27GFpxXC2BCplzFdb"
              alt="Borofirst"
              className="h-8 object-contain mb-4 brightness-0 invert opacity-90"
            />
            <p className="text-sm text-white/55 leading-relaxed mb-6">
              India's trusted loan and insurance platform — empowering customers and partners with digital-first financial solutions.
            </p>
            {/* Trust icons */}
            <div className="flex gap-3">
              {[Shield, Lock, CheckCircle].map((Icon, i) => (
                <div
                  key={i}
                  className="w-9 h-9 rounded-lg flex items-center justify-center"
                  style={{ background: "oklch(1 0 0 / 6%)", border: "1px solid oklch(1 0 0 / 10%)" }}
                >
                  <Icon className="w-4 h-4 text-white/50" />
                </div>
              ))}
            </div>

            {/* Contact */}
            <div className="mt-6 space-y-2.5">
              <a href="tel:+911800000000" className="flex items-center gap-2.5 text-sm text-white/55 hover:text-white transition-colors cursor-pointer">
                <Phone className="w-4 h-4 shrink-0" style={{ color: "oklch(0.54 0.15 155)" }} />
                1800-000-0000 (Toll Free)
              </a>
              <a href="mailto:support@borofirst.in" className="flex items-center gap-2.5 text-sm text-white/55 hover:text-white transition-colors cursor-pointer">
                <Mail className="w-4 h-4 shrink-0" style={{ color: "oklch(0.54 0.15 155)" }} />
                support@borofirst.in
              </a>
              <div className="flex items-start gap-2.5 text-sm text-white/55">
                <MapPin className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "oklch(0.54 0.15 155)" }} />
                323, Sector 12 A, Avas Vikas Colony 282005
              </div>
            </div>
          </div>

          {/* Products */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-widest text-white/40 mb-5">Our Products</h4>
            <ul className="space-y-3">
              {QUICK_LINKS.map((link) => (
                <li key={link.label}>
                  <a
                    href={link.href}
                    className="text-sm text-white/60 hover:text-white transition-colors cursor-pointer flex items-center gap-1.5 group"
                  >
                    <ArrowRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity -ml-4 group-hover:ml-0 duration-200" />
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          {/* Company */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-widest text-white/40 mb-5">Company</h4>
            <ul className="space-y-3">
              {COMPANY_LINKS.map((link) => (
                <li key={link.label}>
                  <a
                    href={link.href}
                    className="text-sm text-white/60 hover:text-white transition-colors cursor-pointer flex items-center gap-1.5 group"
                  >
                    <ArrowRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity -ml-4 group-hover:ml-0 duration-200" />
                    {link.label}
                  </a>
                </li>
              ))}
              <li>
                <Unauthenticated>
                  <SignInButton
                    variant="ghost"
                    showIcon={false}
                    signInText="Track Application"
                    aria-label="Track Application"
                    className="text-sm text-white/60 hover:text-white transition-colors cursor-pointer flex items-center gap-1.5 group h-auto p-0 justify-start"
                  />
                </Unauthenticated>
                <Authenticated>
                  <Link
                    to="/my-applications"
                    className="text-sm text-white/60 hover:text-white transition-colors cursor-pointer flex items-center gap-1.5 group"
                  >
                    <ArrowRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity -ml-4 group-hover:ml-0 duration-200" />
                    Track Application
                  </Link>
                </Authenticated>
              </li>
            </ul>
          </div>

          {/* Newsletter / CTA */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-widest text-white/40 mb-5">Get Started</h4>
            <p className="text-sm text-white/55 mb-5 leading-relaxed">
              Ready to apply for a loan or join as a partner? Start your journey with Borofirst today.
            </p>
            <a
              href="/onboarding"
              className="flex items-center gap-2 h-11 px-5 rounded-xl font-semibold text-sm w-fit cursor-pointer transition-all hover:-translate-y-0.5"
              style={{
                background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.28 0.12 250))",
                color: "white",
                boxShadow: "0 4px 20px oklch(0.38 0.12 245 / 40%)",
              }}
            >
              Apply Now
              <ArrowRight className="w-4 h-4" />
            </a>
            <a
              href="#partners"
              className="flex items-center gap-2 h-11 px-5 rounded-xl font-semibold text-sm w-fit cursor-pointer mt-3 transition-all hover:-translate-y-0.5"
              style={{
                background: "oklch(1 0 0 / 8%)",
                color: "white",
                border: "1px solid oklch(1 0 0 / 15%)",
              }}
            >
              Become a Partner
              <ArrowRight className="w-4 h-4" />
            </a>
          </div>
        </div>

        {/* Divider */}
        <div className="border-t border-white/8 pt-8">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4">
            <p className="text-xs text-white/35">
              © {year} Borofirst Financial Services Pvt. Ltd. All rights reserved. NBFC Registration Pending.
            </p>
            <div className="flex items-center gap-4 flex-wrap justify-center">
              {LEGAL_LINKS.map((l) => (
                <a key={l.label} href={l.href} className="text-xs text-white/35 hover:text-white/70 transition-colors cursor-pointer">
                  {l.label}
                </a>
              ))}
            </div>
          </div>
          <p className="text-[10px] text-white/20 mt-4 leading-relaxed max-w-3xl">
            Loan and insurance products are subject to eligibility and approval. Rates and terms are indicative and may vary. Borofirst acts as a marketplace/facilitator. Please read all terms carefully before applying. Not a licensed bank.
          </p>
        </div>
      </div>
    </footer>
  );
}
