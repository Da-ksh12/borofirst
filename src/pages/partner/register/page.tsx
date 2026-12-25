/**
 * Public partner registration — step 1 of the onboarding workflow.
 *
 * Creates the account and records which kind of partner the person wants to
 * become. `signup_kind: partner_applicant` is what makes the database trigger
 * (provision_self_signup_user, migration 0078) give them the applicant role
 * instead of the customer role — so a partner applicant never lands in the
 * customer portal and never gets a customer record.
 *
 * Registration is not an appointment. The page says so, and the person stays
 * an applicant until Head Office approves, the agreement is signed and joining
 * is complete.
 */
import { useState } from "react";
import { Navigate } from "react-router-dom";
import { ArrowRight, CheckCircle2, Handshake, Loader2, Lock, Mail, Phone, User } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { BorofirstMark } from "@/components/BorofirstLogo.tsx";
import { Authenticated, Unauthenticated, AuthLoading } from "@/providers/auth-gates.tsx";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { cn } from "@/lib/utils.ts";
import { BRANCH_TYPES, CHANNEL_TYPES, PARTNER_TYPE_LABEL, useOnboardingReady } from "@/data/onboarding.ts";

export default function PartnerRegisterPage() {
  return (
    <>
      <AuthLoading><Shell><div className="flex justify-center"><Spinner className="size-8" /></div></Shell></AuthLoading>
      <Unauthenticated><RegisterForm /></Unauthenticated>
      <Authenticated><Navigate to="/onboarding/application" replace /></Authenticated>
    </>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background p-4 sm:p-6">
      <div className="w-full max-w-md">{children}</div>
    </div>
  );
}

function RegisterForm() {
  const { state, recheck } = useOnboardingReady();
  if (state === "checking") {
    return <Shell><div className="flex justify-center" role="status" aria-label="Checking availability"><Spinner className="size-8" /></div></Shell>;
  }
  if (state !== "ready") {
    const unknown = state === "unknown";
    return (
      <Shell>
        <div className="space-y-4 text-center">
          <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-muted"><Handshake className="size-7 text-muted-foreground" aria-hidden="true" /></div>
          <h1 className="text-lg font-semibold">{unknown ? "Couldn't check availability" : "Partner registration opens soon"}</h1>
          <p className="text-sm text-muted-foreground">
            {unknown
              ? "We couldn't reach the server. Check your connection and try again."
              : "We're finishing a system upgrade. Please check back shortly, or contact the Borofirst team to be onboarded directly."}
          </p>
          {unknown && <Button className="w-full" onClick={recheck}>Try again</Button>}
          <Button variant="outline" className="w-full" asChild><a href="/">Back to home</a></Button>
        </div>
      </Shell>
    );
  }
  return <RegisterFormInner />;
}

function RegisterFormInner() {
  const [kind, setKind] = useState<"branch_partner" | "channel_partner">("channel_partner");
  const [type, setType] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const types = kind === "branch_partner" ? BRANCH_TYPES : CHANNEL_TYPES;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!type) return setError("Choose the type of partner you want to be.");
    if (fullName.trim().length < 2) return setError("Enter your full name.");
    if (!/^[6-9]\d{9}$/.test(phone)) return setError("Enter a valid 10-digit mobile number.");
    if (password.length < 8) return setError("Password must be at least 8 characters.");
    if (password !== confirm) return setError("Passwords don't match.");
    if (!agree) return setError("Please accept the privacy notice and application terms.");

    setBusy(true);
    try {
      const { error: err } = await requireSupabase().auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          data: {
            full_name: fullName.trim(), phone, signup_kind: "partner_applicant",
            partner_kind: kind, partner_type: type,
          },
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (err) throw err;
      setSent(true);
    } catch (e2) {
      setError(toAppError(e2).message);
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <Shell>
        <div className="space-y-4 text-center">
          <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-success-bg"><CheckCircle2 className="size-7 text-success" aria-hidden="true" /></div>
          <h1 className="text-lg font-semibold">Check your email</h1>
          <p className="text-sm text-muted-foreground">
            We sent a confirmation link to <span className="font-medium text-foreground">{email}</span>. Confirm it, sign in, and you'll land on your
            partner application.
          </p>
          <Button variant="outline" className="w-full" onClick={() => setSent(false)}>Use a different email</Button>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="mb-6 flex flex-col items-center gap-2 text-center">
        <BorofirstMark className="size-10 text-white" />
        <h1 className="text-lg font-semibold">Become a Borofirst partner</h1>
        <p className="text-sm text-muted-foreground">Create your account to start the partner application.</p>
      </div>

      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Partner kind">
          {([["channel_partner", "Channel partner"], ["branch_partner", "Branch team (NSM/RSM/BSM)"]] as const).map(([k, label]) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => { setKind(k); setType(""); }}
              className={cn("rounded-xl border px-3 py-2.5 text-left text-sm transition-colors", kind === k ? "border-primary bg-primary/5 font-medium ring-2 ring-primary/20" : "hover:bg-muted/50")}>
              {label}
            </button>
          ))}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="pr-type"><Handshake className="mr-1 inline size-3.5" aria-hidden="true" />I want to join as</Label>
          <Select value={type} onValueChange={setType}>
            <SelectTrigger id="pr-type"><SelectValue placeholder="Select partner type" /></SelectTrigger>
            <SelectContent>{types.map((t) => <SelectItem key={t} value={t}>{PARTNER_TYPE_LABEL[t]}</SelectItem>)}</SelectContent>
          </Select>
        </div>

        <Field id="pr-name" label="Full name" icon={User}><Input id="pr-name" value={fullName} onChange={(e) => setFullName(e.target.value)} className="pl-9" autoComplete="name" /></Field>
        <Field id="pr-phone" label="Mobile number" icon={Phone}><Input id="pr-phone" inputMode="numeric" maxLength={10} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))} className="pl-9" autoComplete="tel-national" /></Field>
        <Field id="pr-email" label="Email" icon={Mail}><Input id="pr-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="pl-9" autoComplete="username" /></Field>
        <Field id="pr-pass" label="Password" icon={Lock}><Input id="pr-pass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="pl-9" autoComplete="new-password" /></Field>
        <Field id="pr-confirm" label="Confirm password" icon={Lock}><Input id="pr-confirm" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="pl-9" autoComplete="new-password" /></Field>

        <div className="flex items-start gap-2.5">
          <Checkbox id="pr-agree" checked={agree} onCheckedChange={(v) => setAgree(v === true)} className="mt-0.5" />
          <Label htmlFor="pr-agree" className="text-xs font-normal leading-snug text-muted-foreground">
            I accept the privacy notice and application terms. I understand registration doesn't constitute an appointment or guarantee approval.
          </Label>
        </div>

        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <ArrowRight className="size-4" aria-hidden="true" />}
          Create account
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          Already registered? <a href="/" className="underline hover:text-foreground">Sign in</a>
        </p>
      </form>
    </Shell>
  );
}

function Field({ id, label, icon: Icon, children }: { id: string; label: string; icon: typeof User; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative"><Icon className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />{children}</div>
    </div>
  );
}
