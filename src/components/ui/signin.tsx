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
import { toAppError } from "@/lib/errors.ts";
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
  const [mode, setMode] = useState<"password" | "otp">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "password") {
        await signInWithPassword(email, password);
        onOpenChange(false);
      } else {
        await signInWithOtp(email);
        setSent(true);
      }
    } catch (err) {
      const appError = toAppError(err);
      // Deliberately generic. A message distinguishing "no such account" from
      // "wrong password" is an account-enumeration oracle.
      toast.error("Sign-in failed", {
        description:
          appError.code === "UNAUTHENTICATED"
            ? "Those credentials were not recognised."
            : appError.message,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader className="items-center text-center">
          <BorofirstMark className="mb-1 size-10 text-white" />
          <DialogTitle>Sign in to Borofirst</DialogTitle>
          <DialogDescription>
            {sent
              ? "Check your inbox for the sign-in link."
              : "Use your Borofirst account credentials."}
          </DialogDescription>
        </DialogHeader>

        {sent ? (
          <div className="space-y-3 text-center">
            <p className="text-sm text-muted-foreground">
              We sent a link to{" "}
              <span className="font-medium text-foreground">{email}</span>. It
              expires in one hour.
            </p>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => setSent(false)}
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
                <Label htmlFor="signin-password">Password</Label>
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
              {mode === "password" ? "Sign in" : "Send sign-in link"}
            </Button>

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
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
