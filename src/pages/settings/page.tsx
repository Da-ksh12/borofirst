import { useState } from "react";
import { useIam } from "@/hooks/use-iam.ts";
import { useUpdateProfile } from "@/data/users.ts";
import { toChromeUser } from "@/lib/current-user.ts";
import { Authenticated, AuthLoading } from "@/providers/auth-gates.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { motion } from "motion/react";
import { Settings, User, Bell, Shield, Building2, Save, Camera } from "lucide-react";
import { toast } from "sonner";
import { toAppError } from "@/lib/errors.ts";

// ── Profile form inner (needs auth) ──────────────────────────────────────────

function ProfileForm() {
  // Identity already arrived with the session via get_my_auth_context().
  const { context, isLoading, refresh } = useIam();
  const user = toChromeUser(context);
  const updateProfile = useUpdateProfile();

  const [name, setName] = useState<string>("");
  const [email, setEmail] = useState<string>("");
  const [phone, setPhone] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [initialised, setInitialised] = useState(false);

  // Seed form once user loads
  if (user && !initialised) {
    setName(user.name ?? "");
    setEmail(user.email ?? "");
    setPhone(context?.user.phone ?? "");
    setInitialised(true);
  }

  if (isLoading || !user) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-10 w-full rounded-xl" />
        <Skeleton className="h-10 w-full rounded-xl" />
        <Skeleton className="h-10 w-full rounded-xl" />
      </div>
    );
  }

  const handleSave = async () => {
    setSaving(true);
    try {
      // `email` is intentionally not sent. It is the Supabase Auth identity;
      // changing it requires a verified `auth.updateUser` flow, not a row
      // update, or the account and the profile drift apart.
      await updateProfile.mutateAsync({ full_name: name, phone });
      await refresh();
      toast.success("Profile updated successfully");
    } catch (err) {
      toast.error("Failed to save profile", {
        description: toAppError(err).message,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Avatar section */}
      <div className="flex items-center gap-4 pb-4 border-b" style={{ borderColor: "oklch(0.93 0.01 230)" }}>
        <div className="relative">
          <div
            className="w-16 h-16 rounded-2xl flex items-center justify-center text-white text-2xl font-bold"
            style={{ background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.28 0.12 250))" }}
          >
            {/* Avatars live in the `profile-images` bucket and need a signed
                URL; `users.avatar_path` is a storage path, not a public URL.
                Until that is wired, the initial stands in. */}
            {(user.name ?? "U").charAt(0).toUpperCase()}
          </div>
          <div
            className="absolute -bottom-1 -right-1 w-6 h-6 rounded-lg flex items-center justify-center cursor-pointer"
            style={{ background: "oklch(0.38 0.12 245)", border: "2px solid white" }}
          >
            <Camera className="w-3 h-3 text-white" />
          </div>
        </div>
        <div>
          <p className="text-sm font-semibold text-foreground">{user.name ?? "No name set"}</p>
          <p className="text-xs text-muted-foreground capitalize">{user.role.replace(/_/g, " ")}</p>
          <p className="text-xs text-muted-foreground mt-0.5">{user.email ?? "No email"}</p>
        </div>
      </div>

      {/* Fields */}
      <div className="space-y-4">
        <div>
          <label className="text-xs font-semibold text-foreground/70 uppercase tracking-wide block mb-1.5">
            Full Name
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your full name"
            className="w-full h-10 px-3.5 text-sm rounded-xl border bg-background focus:outline-none focus:ring-2 transition-all"
            style={{ borderColor: "oklch(0.89 0.015 230)", focusRingColor: "oklch(0.38 0.12 245 / 30%)" } as React.CSSProperties}
          />
        </div>
        <div>
          <label className="text-xs font-semibold text-foreground/70 uppercase tracking-wide block mb-1.5">
            Email Address
          </label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="w-full h-10 px-3.5 text-sm rounded-xl border bg-background focus:outline-none focus:ring-2 transition-all"
            style={{ borderColor: "oklch(0.89 0.015 230)" } as React.CSSProperties}
          />
        </div>
        <div>
          <label className="text-xs font-semibold text-foreground/70 uppercase tracking-wide block mb-1.5">
            Phone Number
          </label>
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+91 98765 43210"
            className="w-full h-10 px-3.5 text-sm rounded-xl border bg-background focus:outline-none focus:ring-2 transition-all"
            style={{ borderColor: "oklch(0.89 0.015 230)" } as React.CSSProperties}
          />
        </div>
      </div>

      {/* Save button */}
      <button
        onClick={handleSave}
        disabled={saving}
        className="flex items-center gap-2 text-sm font-semibold px-5 py-2.5 rounded-xl text-white transition-all hover:-translate-y-0.5 disabled:opacity-60 disabled:cursor-not-allowed"
        style={{ background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.28 0.12 250))" }}
      >
        <Save className="w-4 h-4" />
        {saving ? "Saving…" : "Save Changes"}
      </button>
    </div>
  );
}

// ── Settings panel card ───────────────────────────────────────────────────────

type PanelProps = {
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  title: string;
  subtitle: string;
  iconColor: string;
  children: React.ReactNode;
  delay?: number;
};

function SettingsPanel({ icon: Icon, title, subtitle, iconColor, children, delay = 0 }: PanelProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay }}
      className="rounded-2xl overflow-hidden"
      style={{ background: "oklch(1 0 0)", border: "1px solid oklch(0.89 0.015 230)" }}
    >
      <div
        className="flex items-center gap-3 px-5 py-4 border-b"
        style={{ borderColor: "oklch(0.93 0.01 230)" }}
      >
        <div className="w-8 h-8 rounded-xl flex items-center justify-center" style={{ background: `${iconColor}18` }}>
          <Icon className="w-4 h-4" style={{ color: iconColor }} />
        </div>
        <div>
          <p className="text-sm font-semibold text-foreground">{title}</p>
          <p className="text-xs text-muted-foreground">{subtitle}</p>
        </div>
      </div>
      <div className="p-5">{children}</div>
    </motion.div>
  );
}

// ── Security section ──────────────────────────────────────────────────────────

function SecuritySection() {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between p-3.5 rounded-xl" style={{ background: "oklch(0.985 0.003 230)", border: "1px solid oklch(0.93 0.01 230)" }}>
        <div>
          <p className="text-sm font-medium text-foreground">Password</p>
          <p className="text-xs text-muted-foreground">Managed by Borofirst Auth — secure SSO</p>
        </div>
        <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg" style={{ background: "oklch(0.54 0.15 155 / 12%)", color: "oklch(0.40 0.14 155)" }}>
          SSO Active
        </span>
      </div>
      <div className="flex items-center justify-between p-3.5 rounded-xl" style={{ background: "oklch(0.985 0.003 230)", border: "1px solid oklch(0.93 0.01 230)" }}>
        <div>
          <p className="text-sm font-medium text-foreground">Active Sessions</p>
          <p className="text-xs text-muted-foreground">Current browser session</p>
        </div>
        <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg" style={{ background: "oklch(0.38 0.12 245 / 10%)", color: "oklch(0.38 0.12 245)" }}>
          1 Active
        </span>
      </div>
      <div className="flex items-center justify-between p-3.5 rounded-xl" style={{ background: "oklch(0.985 0.003 230)", border: "1px solid oklch(0.93 0.01 230)" }}>
        <div>
          <p className="text-sm font-medium text-foreground">Two-Factor Authentication</p>
          <p className="text-xs text-muted-foreground">Protect your account with 2FA</p>
        </div>
        <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg" style={{ background: "oklch(0.93 0.01 230)", color: "oklch(0.55 0.04 230)" }}>
          Via SSO
        </span>
      </div>
    </div>
  );
}

// ── Notification preferences ──────────────────────────────────────────────────

const NOTIF_PREFS = [
  { label: "Lead updates", desc: "When a lead status changes" },
  { label: "Document reviewed", desc: "When documents are approved or rejected" },
  { label: "Payout processed", desc: "When a payout is sent to your account" },
  { label: "System alerts", desc: "Platform maintenance and security notices" },
];

function NotificationPrefs() {
  const [enabled, setEnabled] = useState<Record<string, boolean>>({
    "Lead updates": true,
    "Document reviewed": true,
    "Payout processed": true,
    "System alerts": false,
  });

  return (
    <div className="space-y-3">
      {NOTIF_PREFS.map((pref) => (
        <div key={pref.label} className="flex items-center justify-between p-3.5 rounded-xl" style={{ background: "oklch(0.985 0.003 230)", border: "1px solid oklch(0.93 0.01 230)" }}>
          <div>
            <p className="text-sm font-medium text-foreground">{pref.label}</p>
            <p className="text-xs text-muted-foreground">{pref.desc}</p>
          </div>
          <button
            onClick={() => setEnabled((prev) => ({ ...prev, [pref.label]: !prev[pref.label] }))}
            className="relative w-9 h-5 rounded-full transition-all flex-shrink-0"
            style={{ background: enabled[pref.label] ? "oklch(0.54 0.15 155)" : "oklch(0.83 0.02 230)" }}
          >
            <span
              className="absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all"
              style={{ left: enabled[pref.label] ? "calc(100% - 18px)" : "2px" }}
            />
          </button>
        </div>
      ))}
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function SettingsPage() {
  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[900px] mx-auto">
      <PageHeader
        title="Settings"
        subtitle="Manage your profile, security, and notification preferences."
        icon={Settings}
        iconColor="oklch(0.38 0.12 245)"
      />

      <AuthLoading>
        <div className="space-y-4">
          <Skeleton className="h-48 rounded-2xl" />
          <Skeleton className="h-32 rounded-2xl" />
        </div>
      </AuthLoading>

      <Authenticated>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="space-y-5">
            <SettingsPanel icon={User} title="Profile Information" subtitle="Update your name and contact details" iconColor="oklch(0.38 0.12 245)" delay={0.08}>
              <ProfileForm />
            </SettingsPanel>
          </div>
          <div className="space-y-5">
            <SettingsPanel icon={Shield} title="Security" subtitle="Session and authentication settings" iconColor="oklch(0.54 0.15 155)" delay={0.12}>
              <SecuritySection />
            </SettingsPanel>
            <SettingsPanel icon={Bell} title="Notifications" subtitle="Choose what alerts you receive" iconColor="oklch(0.55 0.18 30)" delay={0.16}>
              <NotificationPrefs />
            </SettingsPanel>
            <SettingsPanel icon={Building2} title="Organization" subtitle="Your role and department" iconColor="oklch(0.48 0.16 290)" delay={0.20}>
              <OrgSection />
            </SettingsPanel>
          </div>
        </div>
      </Authenticated>
    </div>
  );
}

function OrgSection() {
  const { context } = useIam();
  const user = toChromeUser(context);
  if (!user) return <Skeleton className="h-16 w-full rounded-xl" />;
  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center py-2 border-b" style={{ borderColor: "oklch(0.93 0.01 230)" }}>
        <span className="text-xs text-muted-foreground">Role</span>
        <span className="text-sm font-semibold text-foreground capitalize">{user.role.replace(/_/g, " ")}</span>
      </div>
      <div className="flex justify-between items-center py-2 border-b" style={{ borderColor: "oklch(0.93 0.01 230)" }}>
        <span className="text-xs text-muted-foreground">Department</span>
        <span className="text-sm font-semibold text-foreground">{user.department ?? "—"}</span>
      </div>
      <div className="flex justify-between items-center py-2">
        <span className="text-xs text-muted-foreground">Account Status</span>
        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-lg capitalize"
          style={{
            background: context?.user.status === "active" ? "oklch(0.54 0.15 155 / 12%)" : "oklch(0.93 0.01 230)",
            color: context?.user.status === "active" ? "oklch(0.40 0.14 155)" : "oklch(0.55 0.04 230)",
          }}>
          {context?.user.status ?? "active"}
        </span>
      </div>
    </div>
  );
}
