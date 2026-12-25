/**
 * My Profile — who I am in Borofirst: photo, name, contact, where I work, what I can access and how I sign in.
 * Settings (a separate page) holds the things I can switch: password, alerts, appearance.
 */
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Briefcase, Building2, Camera, KeyRound, Loader2, Mail, Pencil, Phone, ShieldCheck, UserRound } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/OperationalPage.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { FormModal, FormFooter, FormError, Field } from "@/components/ui/form-modal.tsx";
import { useIam, usePermissions } from "@/hooks/use-iam.ts";
import PhotoCropDialog from "@/components/ui/photo-cropper.tsx";
import { useEmployeeLabels } from "@/data/employee-labels.ts";
import { useAvatarUrl, useUpdateProfile, useUploadAvatar } from "@/data/users.ts";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { cleanMobile } from "@/lib/phone-guard.ts";

const SCOPE_TEXT: Record<string, string> = {
  self: "Only the records assigned to you",
  team: "Your records and your team's",
  branch: "Everything in your branch",
  department: "Everything in your department",
  company: "Everything in the company",
};

const when = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

function Card({ icon: Icon, title, children, action }: { icon: React.ComponentType<{ className?: string }>; title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card">
      <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
        <h2 className="flex items-center gap-2 text-sm font-semibold"><Icon className="size-4 text-muted-foreground" aria-hidden="true" />{title}</h2>
        {action}
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border/60 py-2 text-sm last:border-0">
      <dt className="shrink-0 text-muted-foreground">{k}</dt>
      <dd className="min-w-0 break-words text-right font-medium">{v || <span className="font-normal text-muted-foreground">—</span>}</dd>
    </div>
  );
}

export default function ProfilePage() {
  const { context, isLoading, refresh } = useIam();
  const avatar = useAvatarUrl(context?.user.avatar_path);
  const upload = useUploadAvatar();
  const pick = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const [cropping, setCropping] = useState<File | null>(null);

  const emp = context?.employee ?? null;
  const perms = usePermissions();
  // The manager may sit at another office, whose record this person cannot open — so read just the label.
  const managerLabel = useEmployeeLabels([emp?.reporting_manager_id]);
  const mgr = emp?.reporting_manager_id ? managerLabel.data?.get(emp.reporting_manager_id) : undefined;
  const partner = useQuery({
    queryKey: ["profile", "partner", context?.user.id],
    enabled: !!context && context.user.principal_type === "partner",
    queryFn: async () => {
      const { data } = await requireSupabase().from("partners").select("partner_code,business_name,tier,status,partner_categories(name)").eq("user_id", context!.user.id).maybeSingle();
      return data as { partner_code: string; business_name: string | null; tier: string; status: string; partner_categories: { name: string } | null } | null;
    },
  });
  const customer = useQuery({
    queryKey: ["profile", "customer", context?.user.id],
    enabled: !!context && context.user.principal_type === "customer",
    queryFn: async () => {
      const { data } = await requireSupabase().from("customers").select("customer_code").eq("user_id", context!.user.id).maybeSingle();
      return data as { customer_code: string } | null;
    },
  });

  if (isLoading || !context) {
    return (
      <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6 lg:p-8">
        <Skeleton className="h-40 rounded-2xl" /><Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }
  const u = context.user;
  const initial = (u.full_name ?? "U").charAt(0).toUpperCase();

  const onPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast.error("Photo too large", { description: "Choose an image under 5 MB." }); return; }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { toast.error("Unsupported format", { description: "Choose a JPEG, PNG or WebP image." }); return; }
    setCropping(file);   // adjust first (move, zoom, rotate …), then upload what was adjusted
  };

  const uploadCropped = async (file: File) => {
    setCropping(null);
    try { await upload.mutateAsync(file); await refresh(); toast.success("Photo updated"); }
    catch (err) { toast.error("Could not update the photo", { description: toAppError(err).message }); }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6 lg:p-8">
      <PageHeader title="My Profile" subtitle="Who you are in Borofirst. Passwords, alerts and appearance are in Settings." icon={UserRound} iconColor="oklch(0.38 0.12 245)" />

      <section className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="h-24" style={{ background: "linear-gradient(120deg, var(--brand-navy), var(--brand-blue))" }} />
        <div className="flex flex-wrap items-end gap-5 px-5 pb-5">
          <div className="relative -mt-12">
            <div className="flex size-24 items-center justify-center overflow-hidden rounded-2xl border-4 border-card bg-primary text-3xl font-bold text-primary-foreground">
              {avatar.data ? <img src={avatar.data} alt="" className="size-full object-cover" /> : initial}
            </div>
            <button type="button" onClick={() => pick.current?.click()} disabled={upload.isPending} aria-label="Change photo"
              className="absolute -bottom-1 -right-1 flex size-8 cursor-pointer items-center justify-center rounded-xl border-2 border-card bg-primary text-primary-foreground disabled:opacity-60">
              {upload.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Camera className="size-3.5" />}
            </button>
            <input ref={pick} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => void onPhoto(e)} />
          </div>
          <div className="min-w-0 flex-1 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold">{u.full_name}</h2>
              <StatusChip status={u.status} size="sm" />
            </div>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {context.roles.length === 0 ? <span className="text-sm text-muted-foreground">No role yet</span> : context.roles.map((r) => (
                <span key={r.code} className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold">{r.name}</span>
              ))}
            </div>
            <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
              {u.email && <span className="inline-flex items-center gap-1.5"><Mail className="size-3.5" aria-hidden="true" />{u.email}</span>}
              {u.phone && <span className="inline-flex items-center gap-1.5"><Phone className="size-3.5" aria-hidden="true" />{u.phone}</span>}
            </p>
          </div>
          <Button variant="outline" className="gap-1.5" onClick={() => setEditing(true)}><Pencil className="size-4" aria-hidden="true" /> Edit profile</Button>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        {emp ? (
          <Card icon={Briefcase} title="Work details">
            <dl>
              <Row k="Employee code" v={<span className="font-mono">{emp.employee_code}</span>} />
              <Row k="Department" v={emp.department_name} />
              <Row k="Designation" v={emp.designation_name} />
              <Row k="Branch / office" v={emp.org_unit_name} />
              <Row k="Reports to" v={
                mgr ? <>{mgr.full_name}{mgr.designation_name && <span className="font-normal text-muted-foreground"> · {mgr.designation_name}</span>}</>
                : emp.reporting_manager_id ? (managerLabel.isLoading ? "…" : null)
                : perms.isSuperAdmin ? "No one — top of the reporting line"
                : "Not set yet — ask your administrator"
              } />
            </dl>
          </Card>
        ) : u.principal_type === "partner" ? (
          <Card icon={Building2} title="Partner details">
            <dl>
              <Row k="Partner ID" v={<span className="font-mono">{partner.data?.partner_code}</span>} />
              <Row k="Business" v={partner.data?.business_name} />
              <Row k="Category" v={partner.data?.partner_categories?.name} />
              <Row k="Tier" v={<span className="capitalize">{partner.data?.tier}</span>} />
              <Row k="Status" v={partner.data ? <StatusChip status={partner.data.status} size="sm" /> : null} />
            </dl>
          </Card>
        ) : (
          <Card icon={Briefcase} title="Customer details">
            <dl><Row k="Customer ID" v={<span className="font-mono">{customer.data?.customer_code}</span>} /></dl>
          </Card>
        )}

        <Card icon={ShieldCheck} title="What I can access">
          <dl>
            <Row k="Roles" v={context.roles.map((r) => r.name).join(", ")} />
            <Row k="Records I can see" v={SCOPE_TEXT[context.scopeLevel] ?? context.scopeLevel} />
            {perms.isSuperAdmin && <Row k="Permissions" v={`${context.permissions.size} in total`} />}
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">Your administrator decides this. If something you need is missing, ask them to change your role.</p>
        </Card>

        <Card icon={KeyRound} title="How I sign in" action={<Link to="/settings?tab=security" className="text-xs font-semibold text-primary hover:underline">Change password</Link>}>
          <dl>
            <Row k="Login ID" v={u.email} />
            <Row k="Last signed in" v={when(u.last_login_at)} />
            <Row k="Account" v={<StatusChip status={u.status} size="sm" />} />
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">To change your login ID, ask your administrator. You can change your own password in Settings.</p>
        </Card>
      </div>

      {cropping && <PhotoCropDialog file={cropping} onCancel={() => setCropping(null)} onDone={(f) => void uploadCropped(f)} />}
      {editing && <EditProfile name={u.full_name} phone={u.phone ?? ""} onClose={() => setEditing(false)} onSaved={() => { void refresh(); }} />}
    </div>
  );
}

function EditProfile({ name, phone, onClose, onSaved }: { name: string; phone: string; onClose: () => void; onSaved: () => void }) {
  const update = useUpdateProfile();
  const [n, setN] = useState(name);
  const [p, setP] = useState(phone);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!n.trim()) { setError("Enter your name."); return; }
    if (p && !/^[6-9]\d{9}$/.test(p)) { setError("A mobile number has 10 digits and starts with 6, 7, 8 or 9."); return; }
    update.mutate({ full_name: n.trim(), phone: p || null }, {
      onSuccess: () => { toast.success("Profile updated"); onSaved(); onClose(); },
      onError: (x) => setError(toAppError(x).message),
    });
  };

  return (
    <FormModal open onClose={onClose} size="sm" title="Edit profile" subtitle="Your name and mobile number" icon={UserRound}>
      <form onSubmit={submit} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {error && <FormError>{error}</FormError>}
        <Field label="Full name" required><Input value={n} onChange={(e) => setN(e.target.value)} className="h-9 text-sm" autoComplete="name" /></Field>
        <Field label="Mobile number" hint="10 digits, no spaces or +91.">
          <Input value={p} onChange={(e) => setP(cleanMobile(e.target.value))} inputMode="tel" placeholder="9876543210" className="h-9 text-sm" autoComplete="tel-national" />
        </Field>
        <FormFooter>
          <Button type="button" variant="outline" className="flex-1 cursor-pointer" onClick={onClose} disabled={update.isPending}>Cancel</Button>
          <Button type="submit" className="flex-1 cursor-pointer gap-1.5" disabled={update.isPending}>{update.isPending && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />} Save</Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}
