/**
 * Sign-in / sign-out button.
 *
 * Was a Hercules OIDC redirect (`signin()` → external identity provider).
 * Borofirst users are staff, partners and customers provisioned in the `users`
 * table, so authentication is email + password against Supabase Auth, with a
 * magic-link fallback for accounts that have not set one.
 *
 * The dialog lives here rather than on a dedicated /login route so every
 * existing `<SignInButton />` call site keeps working unchanged.
 */
import { forwardRef, useCallback, useState } from "react";
import { type VariantProps } from "class-variance-authority";
import { Loader2, LogIn, LogOut, Mail, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { useSupabaseAuth } from "@/hooks/use-supabase-auth.ts";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { authCallbackUrl } from "@/lib/platform.ts";
import { BorofirstMark } from "@/components/BorofirstLogo.tsx";

export interface SignInButtonProps
  extends Omit<React.ComponentProps<"button">, "onClick">,
    VariantProps<typeof buttonVariants> {
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  showIcon?: boolean;
  signInText?: string;
  signOutText?: string;
  loadingText?: string;
  asChild?: boolean;
}

export const SignInButton = forwardRef<HTMLButtonElement, SignInButtonProps>(
  (
    {
      onClick,
      disabled,
      showIcon = true,
      signInText = "Sign in",
      signOutText = "Sign out",
      loadingText,
      className,
      variant,
      size,
      asChild = false,
      ...props
    },
    ref,
  ) => {
    const { isAuthenticated, isLoading, signOut } = useSupabaseAuth();
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);

    const handleClick = useCallback(
      async (event: React.MouseEvent<HTMLButtonElement>) => {
        onClick?.(event);

        if (!isAuthenticated) {
          setOpen(true);
          return;
        }

        setBusy(true);
        try {
          await signOut();
        } catch (err) {
          toast.error("Could not sign out", {
            description: toAppError(err).message,
          });
        } finally {
          setBusy(false);
        }
      },
      [isAuthenticated, signOut, onClick],
    );

    const pending = isLoading || busy;
    const buttonText = pending
      ? (loadingText ?? (isAuthenticated ? "Signing out…" : "Signing in…"))
      : isAuthenticated
        ? signOutText
        : signInText;

    const icon = pending ? (
      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
    ) : isAuthenticated ? (
      <LogOut className="size-4" aria-hidden="true" />
    ) : (
      <LogIn className="size-4" aria-hidden="true" />
    );

    return (
      <>
        <Button
          ref={ref}
          onClick={handleClick}
          disabled={disabled || pending}
          variant={variant}
          size={size}
          className={className}
          asChild={asChild}
          aria-label={
            isAuthenticated ? "Sign out of your account" : "Sign in to your account"
          }
          {...props}
        >
          {showIcon && icon}
          {buttonText}
        </Button>

        <SignInDialog open={open} onOpenChange={setOpen} />
      </>
    );
  },
);

SignInButton.displayName = "SignInButton";

// ── Dialog ───────────────────────────────────────────────────────────────────

function SignInDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { signInWithPassword, signInWithOtp } = useSupabaseAuth();
  const [mode, setMode] = useState<"password" | "otp" | "forgot">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  // Forgot-password: a typed code, not a clickable link — a single-use link
  // gets silently burned by a mail security scanner pre-fetching it before
  // the real click ever happens (reproduced live: a token used once, used
  // again, fails "invalid or expired"). A code sitting as plain text in the
  // email body isn't fetched by anything, so there is nothing to burn.
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");

  const resetDialogState = () => {
    setMode("password");
    setPassword("");
    setSent(false);
    setResetCode("");
    setNewPassword("");
    setConfirmNewPassword("");
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "password") {
        await signInWithPassword(email, password);
        onOpenChange(false);
      } else if (mode === "forgot") {
        const supabase = requireSupabase();
        // GoTrue's /recover endpoint already returns 200 for both an existing
        // and a nonexistent address (its own anti-enumeration behaviour), so
        // an error here is a real operational failure — SMTP down, rate
        // limited — not an "account doesn't exist" signal, and is safe to
        // show. Claiming "sent" without checking it would be a fake success.
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: authCallbackUrl(),
        });
        if (resetError) throw resetError;
        setSent(true);
      } else {
        await signInWithOtp(email);
        setSent(true);
      }
    } catch (err) {
      const appError = toAppError(err);
      // Deliberately generic. A message distinguishing "no such account" from
      // "wrong password" is an account-enumeration oracle.
      toast.error(mode === "forgot" ? "Could not send reset code" : "Sign-in failed", {
        description:
          appError.code === "UNAUTHENTICATED"
            ? "Those credentials were not recognised."
            : appError.message,
      });
    } finally {
      setBusy(false);
    }
  };

  const submitNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.error("Password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      toast.error("Passwords don't match.");
      return;
    }
    setBusy(true);
    try {
      const supabase = requireSupabase();
      // The code verifies its own possession of the inbox and signs the
      // person in — updateUser() right after uses that session to actually
      // change the password, all without a link ever being clicked.
      const { error: verifyError } = await supabase.auth.verifyOtp({
        email,
        token: resetCode.trim(),
        type: "recovery",
      });
      if (verifyError) throw verifyError;

      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
      if (updateError) throw updateError;

      toast.success("Password updated — you're signed in.");
      onOpenChange(false);
      resetDialogState();
    } catch (err) {
      toast.error("Could not reset password", { description: toAppError(err).message });
    } finally {
      setBusy(false);
    }
  };

  const forgotSentAndAwaitingCode = mode === "forgot" && sent;

  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) resetDialogState(); }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader className="items-center text-center">
          <BorofirstMark className="mb-1 size-10 text-white" />
          <DialogTitle>
            {mode === "forgot" ? "Reset your password" : "Sign in to Borofirst"}
          </DialogTitle>
          <DialogDescription>
            {forgotSentAndAwaitingCode
              ? "Enter the code we emailed you, along with a new password."
              : sent
                ? "Check your inbox for the sign-in link."
                : mode === "forgot"
                  ? "We'll email you a code to set a new password."
                  : "Use your Borofirst account credentials."}
          </DialogDescription>
        </DialogHeader>

        {forgotSentAndAwaitingCode ? (
          <form onSubmit={submitNewPassword} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="reset-code">Verification code</Label>
              <Input
                id="reset-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value)}
                placeholder="e.g. 12345678"
                className="text-center tracking-[0.3em] font-mono"
              />
              <p className="text-xs text-muted-foreground">
                Sent to <span className="font-medium text-foreground">{email}</span>. It expires in an hour.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reset-new-password">New password</Label>
              <Input
                id="reset-new-password"
                type="password"
                autoComplete="new-password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reset-confirm-password">Confirm new password</Label>
              <Input
                id="reset-confirm-password"
                type="password"
                autoComplete="new-password"
                required
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full" disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              Set new password
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full"
              onClick={() => { setSent(false); setResetCode(""); }}
            >
              Use a different email
            </Button>
          </form>
        ) : sent ? (
          <div className="space-y-3 text-center">
            <p className="text-sm text-muted-foreground">
              We sent a link to{" "}
              <span className="font-medium text-foreground">{email}</span>. It
              expires in one hour.
            </p>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => { setSent(false); setMode("password"); }}
            >
              Use a different email
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="signin-email">Email</Label>
              <Input
                id="signin-email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@borofirst.in"
              />
            </div>

            {mode === "password" && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="signin-password">Password</Label>
                  <button
                    type="button"
                    onClick={() => setMode("forgot")}
                    className="text-xs text-muted-foreground hover:text-foreground underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <Input
                  id="signin-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            )}

            <Button type="submit" className="w-full" disabled={busy}>
              {busy && (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              )}
              {mode === "password" ? "Sign in" : mode === "forgot" ? "Send reset code" : "Send sign-in link"}
            </Button>

            {mode === "forgot" ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full"
                onClick={() => setMode("password")}
              >
                <KeyRound className="size-4" aria-hidden="true" />
                Back to sign in
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full"
                onClick={() => setMode(mode === "password" ? "otp" : "password")}
              >
                {mode === "password" ? (
                  <>
                    <Mail className="size-4" aria-hidden="true" />
                    Email me a link instead
                  </>
                ) : (
                  <>
                    <KeyRound className="size-4" aria-hidden="true" />
                    Use a password instead
                  </>
                )}
              </Button>
            )}
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
