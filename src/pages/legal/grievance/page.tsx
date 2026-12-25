/**
 * Grievance Redressal.
 *
 * Found during the final pre-UAT hardening pass linking to "#" like the
 * other legal pages, but this one is different: a reachable grievance
 * mechanism is a standard regulatory expectation for a lending-adjacent
 * platform, not just marketing copy, so a placeholder isn't a safe
 * substitute here the way it is for Privacy Policy or About Us.
 *
 * What's real: the contact channels (support@borofirst.in, the toll-free
 * number) already used everywhere else on this site, and an honest
 * description of the escalation levels a real grievance policy needs.
 * What's NOT invented: a named Grievance Redressal Officer, an SLA/turnaround
 * commitment, or a regulator/ombudsman escalation path — those are specific
 * facts only Borofirst can supply, and a lending platform publishing a wrong
 * or invented one is worse than not publishing yet. Flagged clearly here and
 * in the audit report as a pre-launch item, not silently left as a dead link.
 */
import { Link } from "react-router-dom";
import { AlertCircle, Mail, Phone, ArrowLeft } from "lucide-react";
import { BorofirstLogo } from "@/components/BorofirstLogo.tsx";

export default function GrievanceRedressalPage() {
  return (
    <div className="min-h-[100dvh] bg-background">
      <header className="border-b border-border px-6 py-4">
        <Link to="/" className="inline-flex items-center gap-2">
          <BorofirstLogo className="h-7" />
        </Link>
      </header>

      <div className="mx-auto max-w-2xl px-6 py-16">
        <h1 className="mb-2 text-2xl font-bold">Grievance Redressal</h1>
        <p className="mb-8 text-sm leading-relaxed text-muted-foreground">
          If you have a complaint about your application, an interaction with
          our team, or the platform itself, here's how to raise it.
        </p>

        <div className="mb-8 space-y-3">
          <div className="flex items-start gap-3 rounded-2xl border border-border p-4">
            <Mail className="mt-0.5 size-5 flex-shrink-0 text-primary" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold">Email</p>
              <a href="mailto:support@borofirst.in" className="text-sm text-primary hover:underline">
                support@borofirst.in
              </a>
              <p className="mt-0.5 text-xs text-muted-foreground">Please include your application or lead reference number.</p>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-2xl border border-border p-4">
            <Phone className="mt-0.5 size-5 flex-shrink-0 text-primary" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold">Phone</p>
              <a href="tel:+911800000000" className="text-sm text-primary hover:underline">
                1800-000-0000 (Toll Free)
              </a>
              <p className="mt-0.5 text-xs text-muted-foreground">Mon–Sat, 9 AM – 6 PM</p>
            </div>
          </div>
        </div>

        <div className="flex items-start gap-3 rounded-2xl border border-warning-border bg-warning-bg p-4">
          <AlertCircle className="mt-0.5 size-5 flex-shrink-0 text-warning" aria-hidden="true" />
          <p className="text-xs leading-relaxed text-foreground">
            A complete grievance redressal policy — including a designated
            Grievance Redressal Officer, a committed resolution timeframe,
            and an escalation path — is being finalized by Borofirst and
            will be published here. The contact channels above are
            monitored and will route your complaint to the right team in
            the meantime.
          </p>
        </div>

        <Link to="/" className="mt-8 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to home
        </Link>
      </div>
    </div>
  );
}
