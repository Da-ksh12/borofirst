import { motion } from "motion/react";
import { Link } from "react-router-dom";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Authenticated, Unauthenticated } from "@/providers/auth-gates.tsx";
import { ArrowRight, Menu, X } from "lucide-react";
import { useState } from "react";

const NAV_LINKS = [
  { label: "Services", href: "#services" },
  { label: "How It Works", href: "#how-it-works" },
  { label: "Partners", href: "#partners" },
  { label: "FAQ", href: "#faq" },
];

export default function LandingNav() {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <motion.header
      initial={{ opacity: 0, y: -16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      className="sticky top-0 z-50 w-full"
      style={{
        background: "oklch(0.99 0.003 220 / 92%)",
        backdropFilter: "blur(20px)",
        borderBottom: "1px solid oklch(0.89 0.015 230 / 60%)",
        boxShadow: "0 1px 24px oklch(0.38 0.12 245 / 6%)",
      }}
    >
      <div className="max-w-7xl mx-auto px-6 py-3 flex items-center justify-between gap-6">
        {/* Logo */}
        <a href="/" className="shrink-0">
          <img
            src="https://hercules-cdn.com/file_4fotBdZ27GFpxXC2BCplzFdb"
            alt="Borofirst"
            className="h-8 object-contain"
          />
        </a>

        {/* Desktop nav */}
        <nav className="hidden md:flex items-center gap-1">
          {NAV_LINKS.map((link) => (
            <a
              key={link.label}
              href={link.href}
              className="px-4 py-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors rounded-lg hover:bg-muted cursor-pointer"
            >
              {link.label}
            </a>
          ))}
        </nav>

        {/* Right actions */}
        <div className="hidden md:flex items-center gap-3">
          <Unauthenticated>
            <SignInButton
              variant="ghost"
              showIcon={false}
              signInText="Track Application"
              aria-label="Track Application"
              className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer h-auto p-0"
            />
          </Unauthenticated>
          <Authenticated>
            <Link
              to="/my-applications"
              className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              Track Application
            </Link>
          </Authenticated>
          <Unauthenticated>
            <SignInButton
              className="h-9 px-5 text-sm font-semibold rounded-xl cursor-pointer"
              style={{
                background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.28 0.12 250))",
                color: "white",
                border: "none",
              }}
            >
              <span className="flex items-center gap-1.5">
                Sign In
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </SignInButton>
          </Unauthenticated>
          <Authenticated>
            <Link
              to="/dashboard"
              className="h-9 px-5 text-sm font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer"
              style={{
                background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.28 0.12 250))",
                color: "white",
              }}
            >
              Dashboard <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </Authenticated>
        </div>

        {/* Mobile toggle */}
        <button
          onClick={() => setMobileOpen(!mobileOpen)}
          className="md:hidden p-2 rounded-lg hover:bg-muted transition-colors cursor-pointer"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Mobile menu */}
      {mobileOpen && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          className="md:hidden border-t border-border px-6 py-4 space-y-1"
          style={{ background: "oklch(0.99 0.003 220 / 98%)" }}
        >
          {NAV_LINKS.map((link) => (
            <a
              key={link.label}
              href={link.href}
              onClick={() => setMobileOpen(false)}
              className="block px-4 py-2.5 text-sm font-medium text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted transition-colors cursor-pointer"
            >
              {link.label}
            </a>
          ))}
          <div className="pt-3 border-t border-border mt-3">
            <Unauthenticated>
              <SignInButton className="w-full h-11 text-sm font-semibold rounded-xl cursor-pointer">
                Sign In to Portal
              </SignInButton>
            </Unauthenticated>
            <Authenticated>
              <Link to="/dashboard" className="block w-full text-center h-11 leading-[44px] text-sm font-semibold rounded-xl" style={{ background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.28 0.12 250))", color: "white" }}>
                Go to Dashboard
              </Link>
            </Authenticated>
          </div>
        </motion.div>
      )}
    </motion.header>
  );
}
