/**
 * Settings — the things I can switch: my password and devices, which alerts reach me, and how the portal looks.
 * (Who I am — photo, name, work details — is on My Profile.)
 */
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTheme } from "next-themes";
import { Bell, Eye, EyeOff, Laptop, Loader2, LogOut, Monitor, Moon, Palette, Shield, Sun, UserRound } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { MotionPicker } from "@/components/AppearanceControls.tsx";
import { useNotificationPreferences, useSetNotificationPreference, type NotificationChannel } from "@/data/notification-preferences.ts";
import { changePassword } from "@/services/auth-service.ts";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { cn } from "@/lib/utils.ts";
import { Authenticated, AuthLoading } from "@/providers/auth-gates.tsx";

const TABS = [
  { id: "security", label: "Password & devices", icon: Shield, hint: "Change your password, sign out other devices" },
  { id: "notifications", label: "Alerts", icon: Bell, hint: "Which alerts reach you, and where" },
  { id: "appearance", label: "Appearance", icon: Palette, hint: "Light or dark, and how much movement" },
] as const;
type TabId = (typeof TABS)[number]["id"];

function Panel({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card">
      <header className="border-b border-border px-5 py-4">
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
      </header>
      <div className="space-y-4 p-5">{children}</div>
    </section>
  );
}

// ── Password & devices ────────────────────────────────────────────────────────
function Security() {
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next.length < 8) { toast.error("Password too short", { description: "Use at least 8 characters." }); return; }
    if (next !== again) { toast.error("The two passwords don't match"); return; }
    setSaving(true);
    try {
      await changePassword(next);
      toast.success("Password updated", { description: "Other devices have been signed out." });
      setNext(""); setAgain("");
    } catch (err) {
      toast.error("Could not update the password", { description: toAppError(err).message });
    } finally {
      setSaving(false);
    }
  };

  const others = async () => {
    setLeaving(true);
    try {
      const { error } = await requireSupabase().auth.signOut({ scope: "others" });
      if (error) throw error;
      toast.success("Signed out of every other device");
    } catch (err) {
      toast.error("Could not sign out other devices", { description: toAppError(err).message });
    } finally {
      setLeaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <Panel title="Change password" subtitle="Choose a password you do not use anywhere else.">
        <form onSubmit={submit} className="grid gap-3 sm:max-w-md">
          <div className="relative">
            <Input type={show ? "text" : "password"} value={next} onChange={(e) => setNext(e.target.value)} placeholder="New password" autoComplete="new-password" className="h-10 pr-10" />
            <button type="button" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow((s) => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground">
              {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
          <Input type={show ? "text" : "password"} value={again} onChange={(e) => setAgain(e.target.value)} placeholder="Type it again" autoComplete="new-password" className="h-10" />
          <div><Button type="submit" disabled={saving || !next} className="gap-1.5">{saving && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Update password</Button></div>
        </form>
      </Panel>

      <Panel title="Signed-in devices" subtitle="Lost a phone, or signed in on a shared computer? End every other session.">
        <Button variant="outline" onClick={() => void others()} disabled={leaving} className="gap-1.5">
          {leaving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <LogOut className="size-4" aria-hidden="true" />} Sign out of all other devices
        </Button>
        <p className="text-xs text-muted-foreground">This browser stays signed in.</p>
      </Panel>

      <Panel title="Need your login ID changed?" subtitle="Your login ID is your e-mail address.">
        <p className="text-sm text-muted-foreground">Your administrator changes login IDs and can reset a forgotten password. Your name, photo and mobile number are on <Link to="/profile" className="font-semibold text-primary hover:underline">My Profile</Link>.</p>
      </Panel>
    </div>
  );
}

// ── Alerts ────────────────────────────────────────────────────────────────────
// Only channels the notification dispatcher actually consults preferences for. In-app alerts are always
// delivered, so they have no switch here: a switch that does nothing would be a lie.
const CHANNELS: { channel: NotificationChannel; label: string; desc: string }[] = [
  { channel: "email", label: "E-mail", desc: "Lead, application and payout updates by e-mail" },
  { channel: "sms", label: "SMS", desc: "Time-sensitive alerts by text message" },
  { channel: "whatsapp", label: "WhatsApp", desc: "Updates on WhatsApp, where enabled" },
];

function Alerts() {
  const { data: enabled, isLoading } = useNotificationPreferences();
  const setPref = useSetNotificationPreference();
  return (
    <Panel title="Where alerts reach you" subtitle="Alerts inside the portal (the bell) always arrive. Choose the extra channels.">
      {isLoading ? CHANNELS.map((c) => <Skeleton key={c.channel} className="h-14 rounded-xl" />) : CHANNELS.map((c) => {
        const on = enabled?.[c.channel] ?? true;
        return (
          <div key={c.channel} className="flex items-center justify-between gap-4 rounded-xl border border-border p-3.5">
            <div>
              <p className="text-sm font-medium">{c.label}</p>
              <p className="text-xs text-muted-foreground">{c.desc}</p>
            </div>
            <Switch checked={on} disabled={setPref.isPending} aria-label={`${c.label} alerts`}
              onCheckedChange={(v) => setPref.mutate({ channel: c.channel, enabled: v }, { onError: (e) => toast.error("Could not update", { description: toAppError(e).message }) })} />
          </div>
        );
      })}
    </Panel>
  );
}

// ── Appearance ────────────────────────────────────────────────────────────────
function Appearance() {
  const { theme, setTheme } = useTheme();
  const current = theme ?? "system";
  const options = [
    { id: "light", label: "Light", icon: Sun },
    { id: "dark", label: "Dark", icon: Moon },
    { id: "system", label: "Same as my device", icon: Laptop },
  ];
  return (
    <div className="space-y-5">
      <Panel title="Theme" subtitle="Remembered on this device.">
        <div className="grid gap-3 sm:grid-cols-3">
          {options.map((o) => (
            <button key={o.id} type="button" onClick={() => setTheme(o.id)} aria-pressed={current === o.id}
              className={cn("flex cursor-pointer flex-col items-center gap-2 rounded-xl border p-4 text-sm font-medium transition-colors",
                current === o.id ? "border-primary bg-primary/10" : "border-border hover:bg-muted/60")}>
              <o.icon className="size-5" aria-hidden="true" />{o.label}
            </button>
          ))}
        </div>
      </Panel>
      <Panel title="Movement" subtitle="Calm screens are easier on the eyes; Off removes animation completely.">
        <div className="flex items-center gap-3"><Monitor className="size-4 text-muted-foreground" aria-hidden="true" /><MotionPicker /></div>
      </Panel>
    </div>
  );
}

export default function SettingsPage() {
  const [sp, setSp] = useSearchParams();
  const tab = (TABS.find((t) => t.id === sp.get("tab"))?.id ?? "security") as TabId;
  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6 lg:p-8">
      <PageHeader title="Settings" subtitle="Your password, alerts and appearance. Your name and work details are on My Profile." icon={UserRound} iconColor="oklch(0.38 0.12 245)" />
      <AuthLoading><Skeleton className="h-64 rounded-2xl" /></AuthLoading>
      <Authenticated>
        <div className="grid gap-5 md:grid-cols-[14rem_1fr]">
          <nav role="tablist" aria-orientation="vertical" className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setSp({ tab: t.id }, { replace: true })}
                className={cn("flex shrink-0 cursor-pointer items-start gap-3 rounded-xl px-3.5 py-3 text-left transition-colors",
                  tab === t.id ? "bg-primary/10 text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground")}>
                <t.icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span><span className="block text-sm font-semibold">{t.label}</span><span className="hidden text-xs font-normal text-muted-foreground md:block">{t.hint}</span></span>
              </button>
            ))}
            <Link to="/profile" className="flex shrink-0 items-start gap-3 rounded-xl px-3.5 py-3 text-muted-foreground hover:bg-muted/60 hover:text-foreground md:mt-3 md:border-t md:border-border">
              <UserRound className="mt-0.5 size-4 shrink-0" aria-hidden="true" /><span className="text-sm font-semibold">My Profile</span>
            </Link>
          </nav>
          <div role="tabpanel" className="min-w-0">
            {tab === "security" && <Security />}
            {tab === "notifications" && <Alerts />}
            {tab === "appearance" && <Appearance />}
          </div>
        </div>
      </Authenticated>
    </div>
  );
}
