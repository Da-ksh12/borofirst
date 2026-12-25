/**
 * Public entry point for "Apply Now" — the landing page's primary CTA.
 *
 * Found during the final pre-UAT hardening pass: every "Apply Now" link led
 * an anonymous visitor to a sign-in wall. `leads_insert` (0021) requires
 * `to authenticated` and self-signup was off, so a brand-new prospect had no
 * way to ever reach `/onboarding/customer` — confirmed there was no other
 * lead-creation path anywhere in the schema (0058's own comment). This page
 * is the missing first step: create the account, then hand off to the
 * existing, already-correct wizard.
 *
 * `provision_self_signup_user()` (0070) is what makes the resulting account
 * actually work — without it, signUp() would create an `auth.users` row with
 * no matching `public.users` row, and get_my_auth_context() would never
 * resolve for that person.
 */
import { useState } from "react";
import { Navigate } from "react-router-dom";
import { Loader2, Mail, User, Phone, Lock, ArrowRight, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Authenticated, Unauthenticated, AuthLoading } from "@/providers/auth-gates.tsx";
import { useAuthContext } from "@/hooks/use-iam.ts";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { BorofirstMark } from "@/components/BorofirstLogo.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";

export default function ApplyPage() {
  return (
    <>
      <AuthLoading>
        <CenteredCard>
          <Spinner className="size-8" />
        </CenteredCard>
      </AuthLoading>
      <Unauthenticated>
        <SignupForm />
      </Unauthenticated>
      <Authenticated>
        <RedirectAfterSignIn />
      </Authenticated>
    </>
  );
}

function RedirectAfterSignIn() {
  const context = useAuthContext();
  const roles = context?.roles.map((r) => r.code) ?? [];
  const isCustomer = roles.some((r) => ["customer", "super_admin", "admin"].includes(r));
  return <Navigate to={isCustomer ? "/onboarding/customer" : "/dashboard"} replace />;
}

function CenteredCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background p-6">
      <div className="w-full max-w-sm">{children}</div>
    </div>
  );
}

function SignupForm() {
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (fullName.trim().length < 2) {
      setError("Enter your full name.");
      return;
    }
    if (phone && !/^[6-9]\d{9}$/.test(phone)) {
      setError("Enter a valid 10-digit mobile number.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords don't match.");
      return;
    }

    setBusy(true);
    try {
      const supabase = requireSupabase();
      const { error: signUpError } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          data: { full_name: fullName.trim(), phone: phone || null },
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (signUpError) throw signUpError;
      setSent(true);
    } catch (err) {
      setError(toAppError(err).message);
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <CenteredCard>
        <div className="space-y-4 text-center">
          <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-success-bg">
            <CheckCircle2 className="size-7 text-success" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-semibold">Check your email</h1>
            <p className="text-sm text-muted-foreground">
              We sent a confirmation link to{" "}
              <span className="font-medium text-foreground">{email}</span>.
              Confirm your address to activate your account and start your application.
            </p>
          </div>
          <Button variant="outline" className="w-full" onClick={() => setSent(false)}>
            Use a different email
          </Button>
        </div>
      </CenteredCard>
    );
  }

  return (
    <CenteredCard>
      <div className="mb-6 flex flex-col items-center gap-2 text-center">
        <BorofirstMark className="size-10 text-white" />
        <h1 className="text-lg font-semibold">Create your account</h1>
        <p className="text-sm text-muted-foreground">
          Start your loan or insurance application in a few minutes.
        </p>
      </div>

      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="apply-name">Full Name</Label>
          <div className="relative">
            <User className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input id="apply-name" required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Arjun Sharma" className="pl-9" />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="apply-phone">Mobile Number</Label>
          <div className="relative">
            <Phone className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input id="apply-phone" inputMode="numeric" maxLength={10} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))} placeholder="9876543210" className="pl-9" />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="apply-email">Email</Label>
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input id="apply-email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="pl-9" />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="apply-password">Password</Label>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input id="apply-password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="pl-9" />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="apply-confirm-password">Confirm Password</Label>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input id="apply-confirm-password" type="password" autoComplete="new-password" required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="pl-9" />
          </div>
        </div>

        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <ArrowRight className="size-4" aria-hidden="true" />}
          Create Account
        </Button>

        <p className="text-center text-xs text-muted-foreground">
          Already have an account?{" "}
          <a href="/" className="underline hover:text-foreground">Sign in instead</a>
        </p>
      </form>
    </CenteredCard>
  );
}
