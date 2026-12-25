/**
 * Legal / company content placeholders (Privacy Policy, Terms of Service,
 * Cookie Policy, Careers, About Us).
 *
 * Found during the final pre-UAT hardening pass: these all linked to "#".
 * Fabricating legal or corporate copy would be worse than a placeholder — a
 * platform handling loan applications cannot ship invented privacy/terms
 * text. This is a real, reachable page that says so honestly instead of a
 * dead link, so the client sees exactly what still needs to be supplied.
 */
import { useParams, Link } from "react-router-dom";
import { FileText, ArrowLeft } from "lucide-react";
import { BorofirstLogo } from "@/components/BorofirstLogo.tsx";

const PAGES: Record<string, { title: string; description: string }> = {
  "privacy-policy": {
    title: "Privacy Policy",
    description: "How Borofirst collects, uses and protects your personal and financial information.",
  },
  "terms-of-service": {
    title: "Terms of Service",
    description: "The terms governing use of the Borofirst platform.",
  },
  "cookie-policy": {
    title: "Cookie Policy",
    description: "How Borofirst uses cookies and similar technologies.",
  },
  "careers": {
    title: "Careers",
    description: "Open roles at Borofirst.",
  },
  "about-us": {
    title: "About Us",
    description: "Borofirst's story, mission and team.",
  },
};

export default function LegalPage() {
  const { slug } = useParams<{ slug: string }>();
  const page = (slug && PAGES[slug]) || null;

  return (
    <div className="min-h-[100dvh] bg-background">
      <header className="border-b border-border px-6 py-4">
        <Link to="/" className="inline-flex items-center gap-2">
          <BorofirstLogo className="h-7" />
        </Link>
      </header>

      <div className="mx-auto max-w-2xl px-6 py-16 text-center">
        <div className="mx-auto mb-5 flex size-14 items-center justify-center rounded-2xl bg-secondary">
          <FileText className="size-7 text-muted-foreground" aria-hidden="true" />
        </div>
        <h1 className="mb-2 text-2xl font-bold">{page?.title ?? "Page not found"}</h1>
        <p className="mb-8 text-sm leading-relaxed text-muted-foreground">
          {page
            ? `${page.description} This content is being finalized by Borofirst and will be published here before the platform goes live to customers.`
            : "This page doesn't exist."}
        </p>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to home
        </Link>
      </div>
    </div>
  );
}
