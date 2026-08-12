import { PhoneCall, Mail, MessageSquare, HelpCircle, ChevronDown } from "lucide-react";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { motion } from "motion/react";
import { useState } from "react";

const FAQ_ITEMS = [
  { q: "How long does loan approval take?",    a: "Typically 3–7 business days after all documents are submitted and verified." },
  { q: "What documents are required?",         a: "Aadhaar, PAN, last 3 months salary slips, last 6 months bank statement, and address proof." },
  { q: "How do I track my application?",       a: "Visit My Applications to see real-time status updates for all your applications." },
  { q: "Can I apply for multiple products?",   a: "Yes, you can submit separate applications for different loan or insurance products." },
  { q: "How is my credit score used?",         a: "Your credit score is one of several factors used to determine eligibility and loan terms." },
];

export default function CustomerSupportPage() {
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1000px] mx-auto">
      <PageHeader
        title="Support"
        subtitle="Get help with your applications, documents, or account."
        icon={PhoneCall}
        iconColor="oklch(0.70 0.12 175)"
      />

      {/* Contact channels */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          { icon: PhoneCall,    label: "Call Us",        value: "Available Mon–Sat", sub: "9 AM – 6 PM",     color: "oklch(0.54 0.15 155)" },
          { icon: Mail,         label: "Email Support",  value: "support@borofirst", sub: "Reply in 24hrs",   color: "oklch(0.38 0.12 245)" },
          { icon: MessageSquare,label: "Live Chat",      value: "Chat with us",      sub: "Avg. wait < 5 min", color: "oklch(0.70 0.12 175)" },
        ].map((ch, i) => (
          <motion.div
            key={ch.label}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.05 + i * 0.07 }}
            className="rounded-2xl p-5 text-center hover:shadow-md transition-all cursor-pointer"
            style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)" }}
          >
            <div
              className="w-11 h-11 rounded-2xl flex items-center justify-center mx-auto mb-3"
              style={{ background: `${ch.color}15` }}
            >
              <ch.icon className="w-5 h-5" style={{ color: ch.color }} />
            </div>
            <p className="text-sm font-semibold text-foreground">{ch.label}</p>
            <p className="text-xs text-muted-foreground mt-1">{ch.value}</p>
            <p className="text-[10px] text-muted-foreground/70 mt-0.5">{ch.sub}</p>
          </motion.div>
        ))}
      </div>

      {/* FAQ */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, delay: 0.25 }}
        className="rounded-2xl overflow-hidden"
        style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)" }}
      >
        <div className="flex items-center gap-2.5 px-5 py-4 border-b" style={{ borderColor: "oklch(0.93 0.01 230)" }}>
          <HelpCircle className="w-4 h-4" style={{ color: "oklch(0.38 0.12 245)" }} />
          <p className="text-sm font-semibold text-foreground">Frequently Asked Questions</p>
        </div>
        <div className="divide-y" style={{ borderColor: "oklch(0.93 0.01 230)" }}>
          {FAQ_ITEMS.map((item, i) => (
            <div key={i}>
              <button
                className="w-full flex items-center justify-between px-5 py-4 text-left hover:bg-secondary/50 transition-colors cursor-pointer"
                onClick={() => setOpenFaq(openFaq === i ? null : i)}
              >
                <span className="text-sm font-medium text-foreground">{item.q}</span>
                <ChevronDown
                  className="w-4 h-4 text-muted-foreground flex-shrink-0 ml-4 transition-transform duration-200"
                  style={{ transform: openFaq === i ? "rotate(180deg)" : "rotate(0deg)" }}
                />
              </button>
              {openFaq === i && (
                <div className="px-5 pb-4">
                  <p className="text-sm text-muted-foreground">{item.a}</p>
                </div>
              )}
            </div>
          ))}
        </div>
      </motion.div>
    </div>
  );
}
