/**
 * Change someone's login ID (their e-mail) and/or give them a new password.
 *
 * For an administrator. The person is signed out everywhere and, by default, must choose their own password
 * the next time they sign in. The new details are shown once on screen so they can be passed on.
 */
import { useState } from "react";
import { Check, Copy, Dices, Eye, EyeOff, KeyRound, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { FormModal, FormFooter, FormError, Field } from "@/components/ui/form-modal.tsx";
import { useSetCredentials } from "@/data/partner-admin.ts";
import { generateStrongPassword } from "@/lib/password.ts";
import { toAppError } from "@/lib/errors.ts";

type Props = { open: boolean; onClose: () => void; userId: string; name: string; currentEmail: string | null };

export default function CredentialsDialog({ open, onClose, userId, name, currentEmail }: Props) {
  const save = useSetCredentials();
  const [email, setEmail] = useState(currentEmail ?? "");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [force, setForce] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ email: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const close = () => { setPassword(""); setError(null); setDone(null); setShow(false); setCopied(false); onClose(); };
  const emailChanged = email.trim().toLowerCase() !== (currentEmail ?? "").toLowerCase();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!emailChanged && !password) { setError("Change the login ID, set a new password, or both."); return; }
    if (emailChanged && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) { setError("The login ID must be an e-mail address."); return; }
    if (password && password.length < 8) { setError("The password needs at least 8 characters."); return; }
    save.mutate({ userId, email: emailChanged ? email.trim() : undefined, password: password || undefined, forceChange: force }, {
      onSuccess: () => setDone({ email: email.trim().toLowerCase(), password }),
      onError: (x) => setError(toAppError(x).message),
    });
  };

  const copy = async () => {
    if (!done) return;
    try { await navigator.clipboard.writeText(`Login ID: ${done.email}${done.password ? `\nPassword: ${done.password}` : ""}`); setCopied(true); } catch { /* the details are on screen */ }
  };

  return (
    <FormModal open={open} onClose={close} size="md" title="Login ID and password" subtitle={name} icon={KeyRound}>
      {done ? (
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <p className="rounded-lg border border-border bg-muted/40 p-3 text-sm">
            Saved. {done.password ? "They have been signed out everywhere. " : ""}Share the details below with {name.split(" ")[0] || "them"} safely; the password is not shown again.
          </p>
          <dl className="space-y-1 rounded-lg border border-border p-3 font-mono text-sm">
            <div><dt className="inline text-muted-foreground">Login ID: </dt><dd className="inline">{done.email}</dd></div>
            {done.password && <div><dt className="inline text-muted-foreground">Password: </dt><dd className="inline">{done.password}</dd></div>}
          </dl>
          {done.password && force && <p className="text-xs text-muted-foreground">They will be asked to choose their own password when they sign in.</p>}
          <FormFooter>
            <Button type="button" variant="outline" className="flex-1 cursor-pointer gap-1.5" onClick={() => void copy()}>
              {copied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />} {copied ? "Copied" : "Copy"}
            </Button>
            <Button type="button" className="flex-1 cursor-pointer" onClick={close}>Done</Button>
          </FormFooter>
        </div>
      ) : (
        <form onSubmit={submit} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {error && <FormError>{error}</FormError>}
          <Field label="Login ID (e-mail)">
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" className="h-9 text-sm" />
          </Field>
          <Field label="New password" hint="Leave empty to keep the current password.">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Input type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" className="h-9 pr-9 text-sm" placeholder="At least 8 characters" />
                <button type="button" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow((s) => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground">
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              <Button type="button" variant="outline" size="sm" className="h-9 cursor-pointer gap-1.5" onClick={() => { setPassword(generateStrongPassword()); setShow(true); }}>
                <Dices className="size-3.5" aria-hidden="true" /> Generate
              </Button>
            </div>
          </Field>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />
            Ask them to choose their own password when they next sign in
          </label>
          <p className="text-xs text-muted-foreground">Changing the password signs them out of every device. Only you will see the new password.</p>
          <FormFooter>
            <Button type="button" variant="outline" className="flex-1 cursor-pointer" onClick={close} disabled={save.isPending}>Cancel</Button>
            <Button type="submit" className="flex-1 cursor-pointer gap-1.5" disabled={save.isPending}>
              {save.isPending && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />} Save
            </Button>
          </FormFooter>
        </form>
      )}
    </FormModal>
  );
}
