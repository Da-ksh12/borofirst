import { motion, AnimatePresence } from "motion/react";
import { useRef, useState } from "react";
import { useInView } from "motion/react";
import { ChevronDown } from "lucide-react";

const FAQS = [
  {
    category: "Loan Process",
    items: [
      {
        q: "How long does it take to get a loan approved?",
        a: "For eligible applicants with complete documentation, approvals typically happen within 24–72 hours. Disbursement follows within 2–5 business days after final approval.",
      },
      {
        q: "What documents are required to apply?",
        a: "You need your Aadhaar card, PAN card, income proof (salary slips / ITR), 6-month bank statement, and address proof. Specific requirements vary by product.",
      },
      {
        q: "Can I apply for multiple loan products simultaneously?",
        a: "Yes. You can apply for multiple products, though each undergoes independent credit assessment. Our advisors will recommend the best combination for your profile.",
      },
    ],
  },
  {
    category: "KYC & Verification",
    items: [
      {
        q: "How is my KYC data protected?",
        a: "All KYC documents are encrypted using 256-bit AES at rest and in transit. Access is role-gated, logged, and only shared with verified banking partners under strict NDA agreements.",
      },
      {
        q: "What is the KYC verification process?",
        a: "You upload your documents digitally. Our system performs automated Aadhaar and PAN validation, then cross-references with banking databases for final verification.",
      },
    ],
  },
  {
    category: "Partner Onboarding",
    items: [
      {
        q: "How do I become a Borofirst partner?",
        a: "Click 'Partner With Us', complete the online registration, submit your KYC and professional documents. Our team reviews and activates your account within 48 hours.",
      },
      {
        q: "What is the minimum business commitment for partners?",
        a: "There is no minimum commitment. You earn commissions based on closed loans — the more you refer, the more you earn. There are no lock-ins or upfront fees.",
      },
    ],
  },
  {
    category: "Payouts & Commission",
    items: [
      {
        q: "When are partner commissions paid?",
        a: "Commissions are calculated upon loan disbursement and paid out in the next monthly payout cycle — typically within 7 business days of month-end.",
      },
      {
        q: "How can I track my earnings and payout status?",
        a: "Your partner dashboard gives real-time visibility into submitted leads, approved loans, pending commissions, and full payout history.",
      },
    ],
  },
];

function FAQItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);

  return (
    <div
      className="border-b border-border last:border-0"
    >
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between py-5 text-left cursor-pointer hover:text-primary transition-colors"
      >
        <span className="text-sm font-semibold text-foreground pr-4">{q}</span>
        <motion.div
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ duration: 0.2 }}
          className="shrink-0"
        >
          <ChevronDown className="w-4 h-4 text-muted-foreground" />
        </motion.div>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: "easeInOut" }}
            className="overflow-hidden"
          >
            <p className="pb-5 text-sm text-muted-foreground leading-relaxed">{a}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}


/**
 * One FAQ category card.
 *
 * Extracted into its own component because `useRef` and `useInView` were being
 * called inside a `.map()` callback. React identifies hooks by call ORDER, so
 * hooks in a loop only appear to work while the array length never changes —
 * add or remove a category and every subsequent render mismatches. Both linted
 * as `react-hooks/rules-of-hooks` errors.
 */
function FAQGroup({
  group,
  index,
}: {
  group: (typeof FAQS)[number];
  index: number;
}) {
  const groupRef = useRef(null);
  const groupInView = useInView(groupRef, { once: true });

  return (
    <motion.div
      ref={groupRef}
      initial={{ opacity: 0, y: 24 }}
      animate={groupInView ? { opacity: 1, y: 0 } : {}}
      transition={{ duration: 0.5, delay: index * 0.1 }}
      className="rounded-2xl p-6"
      style={{
        background: "oklch(1 0 0 / 90%)",
        border: "1px solid oklch(0.89 0.015 230)",
      }}
    >
      <h3
        className="text-xs font-black uppercase tracking-wider mb-2"
        style={{ color: "oklch(0.38 0.12 245)" }}
      >
        {group.category}
      </h3>
      {group.items.map((item) => (
        <FAQItem key={item.q} q={item.q} a={item.a} />
      ))}
    </motion.div>
  );
}

export default function FAQSection() {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, margin: "-80px" });

  return (
    <section id="faq" className="py-24 relative">
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: "radial-gradient(ellipse 50% 50% at 50% 0%, oklch(0.38 0.12 245 / 4%) 0%, transparent 60%)",
        }}
      />
      <div className="max-w-5xl mx-auto px-6 relative z-10">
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
              background: "oklch(0.65 0.14 65 / 10%)",
              color: "oklch(0.50 0.14 65)",
              border: "1px solid oklch(0.65 0.14 65 / 22%)",
            }}
          >
            Frequently Asked Questions
          </span>
          <h2 className="text-3xl sm:text-4xl font-black text-foreground mb-4 text-balance">
            Got{" "}
            <span
              className="text-transparent bg-clip-text"
              style={{ backgroundImage: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.54 0.15 155))" }}
            >
              Questions?
            </span>{" "}
            We've Got Answers.
          </h2>
          <p className="text-muted-foreground text-lg max-w-xl mx-auto">
            Everything you need to know about our loans, processes, and partner programme.
          </p>
        </motion.div>

        <div className="grid md:grid-cols-2 gap-6">
          {FAQS.map((group, i) => (
            <FAQGroup key={group.category} group={group} index={i} />
          ))}
        </div>
      </div>
    </section>
  );
}
