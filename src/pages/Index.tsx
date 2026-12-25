import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { Authenticated } from "@/providers/auth-gates.tsx";
import LandingNav from "./_components/landing/LandingNav.tsx";
import HeroSection from "./_components/landing/HeroSection.tsx";
import TrustSection from "./_components/landing/TrustSection.tsx";
import ServicesSection from "./_components/landing/ServicesSection.tsx";
import HowItWorksSection from "./_components/landing/HowItWorksSection.tsx";
import PartnerSection from "./_components/landing/PartnerSection.tsx";
import OperationalSection from "./_components/landing/OperationalSection.tsx";
import FAQSection from "./_components/landing/FAQSection.tsx";
import LandingFooter from "./_components/landing/LandingFooter.tsx";

export default function Index() {
  return (
    <div className="min-h-screen bg-background overflow-x-hidden">
      {/* Authenticated users get redirected automatically */}
      <Authenticated>
        <RedirectToDashboard />
      </Authenticated>

      <LandingNav />
      <HeroSection />
      <TrustSection />
      <ServicesSection />
      <HowItWorksSection />
      <OperationalSection />
      <PartnerSection />
      <FAQSection />
      <LandingFooter />
    </div>
  );
}

function RedirectToDashboard() {
  const navigate = useNavigate();
  const ref = useRef(false);
  useEffect(() => {
    if (!ref.current) {
      ref.current = true;
      // A hard navigation here (the previous `window.location.href`) reloads
      // the whole app and aborts any request still in flight from the
      // sign-in that just completed — including the login-attempt audit log.
      navigate("/dashboard", { replace: true });
    }
  }, [navigate]);
  return null;
}
