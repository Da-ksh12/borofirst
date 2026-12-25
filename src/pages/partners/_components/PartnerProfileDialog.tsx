/**
 * A partner's full profile, as a pop-up: who they are, where they stand, every detail (editable), the
 * documents on their application (view, replace, delete), the commission agreed with them (changed one term
 * at a time) and their login. The administrator approves, suspends or reactivates from here too.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { SECTIONS, fieldApplies, fieldHasValue } from "@/pages/onboarding/application/fields.ts";
import { FieldValue } from "@/pages/onboarding/application/_components/shared.tsx";
import { Ban, Check, KeyRound, Loader2, Mail, Phone, Save, ShieldCheck, Workflow } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { Combobox } from "@/components/ui/combobox.tsx";
import { Field } from "@/components/ui/form-modal.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { CitySelect, DistrictSelect } from "@/components/PlaceSelect.tsx";
import CredentialsDialog from "@/components/CredentialsDialog.tsx";
import DeleteRecordButton from "@/components/DeleteRecordButton.tsx";
import { usePermissions } from "@/hooks/use-iam.ts";
import { toAppError } from "@/lib/errors.ts";
import { useStates } from "@/data/geography.ts";
import { useManagers } from "@/data/users.ts";
import { usePartnerCategories, usePartnerPickerOptions, useUpdatePartnerStatus } from "@/data/partners.ts";
import { PARTNER_TYPE_LABEL } from "@/data/onboarding.ts";
import { usePartnerApplication, usePartnerFull, useUpdatePartnerFields, type PartnerFull, type PartnerPatch } from "@/data/partner-admin.ts";
import AppDetailSheet from "@/pages/team/partner-onboarding/_components/AppDetailSheet.tsx";
import PartnerDocsTab from "./PartnerDocsTab.tsx";
import PartnerCommissionTab from "./PartnerCommissionTab.tsx";

const TIERS = ["bronze", "silver", "gold", "platinum", "diamond"];
const BRANCH_TEAM = new Set(["BRANCH_NSM", "BRANCH_ZSM", "BRANCH_RSM", "BRANCH_BSM"]);
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—");

/** The partner form filled in by staff when the partner was created (partners.application_form, 0101). */
function PartnerFormTab({ partnerId }: { partnerId: string }) {
  const q = useQuery({
    queryKey: ["partner-form", partnerId],
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (requireSupabase().from("partners") as any).select("application_form").eq("id", partnerId).maybeSingle();
      if (error) throw new Error(error.message);
      return (data?.application_form as Record<string, unknown> | null) ?? null;
    },
  });
  if (q.isLoading) return <Skeleton className="h-24 w-full" />;
  if (q.error) return <p className="text-sm text-danger">Could not load the form.</p>;
  const form = q.data;
  if (!form) return <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">No application form was filled in for this partner. Partners made with the Create Partner page, or who applied themselves, carry one.</p>;
  const extra = [["Category", form.category], ["Branch", form.branch_name], ["Relationship Manager", form.rm_name]].filter(([, v]) => v);
  return (
    <div className="space-y-5" data-testid="partner-form-tab">
      {extra.length > 0 && (
        <dl className="grid gap-3 rounded-xl border p-4 sm:grid-cols-3">
          {extra.map(([k, v]) => <div key={String(k)} className="min-w-0"><dt className="text-xs text-muted-foreground">{String(k)}</dt><dd className="mt-0.5 break-words text-sm font-medium">{String(v)}</dd></div>)}
        </dl>
      )}
      {SECTIONS.map((s) => {
        const rows = s.fields.filter((f) => f.type !== "checkbox" && fieldApplies(f, "channel", "other") && fieldHasValue(f, form));
        if (!rows.length) return null;
        return (
          <section key={s.id}>
            <h3 className="mb-2 text-sm font-semibold">{s.title.replace(/^\d+\.\s*/, "")}</h3>
            <dl className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2">{rows.map((f) => <FieldValue key={f.key} field={f} values={form} />)}</dl>
          </section>
        );
      })}
    </div>
  );
}

export default function PartnerProfileDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = usePartnerFull(id);
  return (
    <Sheet open={!!id} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="center" className="sm:max-w-4xl">
        {!q.data ? (
          <div className="space-y-3 p-6" aria-busy="true">
            <SheetHeader className="p-0"><SheetTitle>Partner</SheetTitle><SheetDescription>{q.error ? toAppError(q.error).message : "Loading…"}</SheetDescription></SheetHeader>
            <Skeleton className="h-8 w-60" /><Skeleton className="h-40 w-full" />
          </div>
        ) : (
          <Profile p={q.data} onClose={onClose} />
        )}
      </SheetContent>
    </Sheet>
  );
}

function Profile({ p, onClose }: { p: PartnerFull; onClose: () => void }) {
  const perms = usePermissions();
  const app = usePartnerApplication(p.id, p.user_id);
  const [creds, setCreds] = useState(false);
  const [openApp, setOpenApp] = useState(false);
  const status = useUpdatePartnerStatus();

  const canEdit = perms.can("partners", "edit");
  const canApprove = perms.can("partners", "approve");
  const canLogin = perms.can("partners", "edit") || perms.can("users", "edit");
  const canMoney = perms.can("financials", "view");
  const canDocs = perms.canAny(["partners.edit", "onboarding.view", "onboarding.edit", "onboarding.assign", "onboarding.approve"]);
  const canDelete = perms.allow("partners.delete", false) && perms.wired;

  const set = (next: string, reason?: string) =>
    status.mutate({ id: p.id, status: next, reason }, {
      onSuccess: () => toast.success(`Partner ${next}`),
      onError: (e) => toast.error("Could not update", { description: toAppError(e).message }),
    });
  const canActivate = p.status !== "active" && p.status !== "blacklisted" && p.status !== "expired";
  const approveLabel = ["prospect", "registered", "kyc_pending", "agreement_pending"].includes(p.status) ? "Approve partner" : "Reactivate";

  return (
    <div className="flex min-h-0 flex-col">
      <SheetHeader className="space-y-2 border-b p-5 pr-12">
        <div className="flex flex-wrap items-center gap-2">
          <SheetTitle className="text-lg">{p.business_name || p.full_name}</SheetTitle>
          <StatusChip status={p.status} size="sm" />
          <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold capitalize">{p.tier}</span>
        </div>
        <SheetDescription>
          <span className="font-mono">{p.partner_code}</span> · {p.partner_categories?.name ?? "No category"}
          {p.business_name && <> · {p.full_name}</>}
        </SheetDescription>
        <div className="flex flex-wrap gap-2 pt-1">
          {canApprove && canActivate && <Button size="sm" className="gap-1.5" disabled={status.isPending} onClick={() => set("active")}><Check className="size-4" aria-hidden="true" /> {approveLabel}</Button>}
          {canApprove && p.status === "active" && (
            <Button size="sm" variant="outline" className="gap-1.5 text-danger" disabled={status.isPending}
              onClick={() => { const r = window.prompt("Why is this partner being suspended? (optional)") ; if (r !== null) set("suspended", r); }}>
              <Ban className="size-4" aria-hidden="true" /> Suspend
            </Button>
          )}
          {app.data && perms.canAny(["onboarding.view", "onboarding.approve", "onboarding.edit", "onboarding.assign"]) && (
            <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setOpenApp(true)}><Workflow className="size-4" aria-hidden="true" /> Open the application (approval steps)</Button>
          )}
          {canLogin && p.login && <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setCreds(true)}><KeyRound className="size-4" aria-hidden="true" /> Login ID &amp; password</Button>}
          {canDelete && <DeleteRecordButton table="partners" id={p.id} what="this partner" label="Delete partner" onDone={onClose} />}
        </div>
      </SheetHeader>

      <div className="p-5">
        <Tabs defaultValue="overview">
          <TabsList className="flex w-full flex-wrap justify-start sm:w-fit">
            <TabsTrigger value="overview">Profile</TabsTrigger>
            <TabsTrigger value="form">Application form</TabsTrigger>
            {canEdit && <TabsTrigger value="edit">Edit details</TabsTrigger>}
            {canDocs && <TabsTrigger value="docs">Documents</TabsTrigger>}
            {canMoney && <TabsTrigger value="money">Commission</TabsTrigger>}
          </TabsList>

          <TabsContent value="form" className="mt-4"><PartnerFormTab partnerId={p.id} /></TabsContent>
          <TabsContent value="overview" className="mt-4 space-y-4"><Overview p={p} app={app.data ?? null} /></TabsContent>
          {canEdit && <TabsContent value="edit" className="mt-4"><EditForm p={p} /></TabsContent>}
          {canDocs && <TabsContent value="docs" className="mt-4"><PartnerDocsTab app={app.data ?? null} loading={app.isLoading} canEdit={perms.canAny(["partners.edit", "onboarding.edit", "onboarding.assign"])} /></TabsContent>}
          {canMoney && <TabsContent value="money" className="mt-4"><PartnerCommissionTab partnerId={p.id} partnerName={p.business_name || p.full_name} /></TabsContent>}
        </Tabs>
      </div>

      {creds && p.login && <CredentialsDialog open onClose={() => setCreds(false)} userId={p.login.id} name={p.full_name} currentEmail={p.login.email ?? p.email} />}
      {openApp && app.data && <AppDetailSheet id={app.data.id} onClose={() => setOpenApp(false)} />}
    </div>
  );
}

function KV({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{k}</dt>
      <dd className="mt-0.5 break-words text-sm">{v || <span className="text-muted-foreground">—</span>}</dd>
    </div>
  );
}

function Overview({ p, app }: { p: PartnerFull; app: ReturnType<typeof usePartnerApplication>["data"] | null }) {
  const states = useStates();
  const stateName = states.data?.find((s) => s.id === p.state_id)?.name;
  return (
    <>
      <dl className="grid gap-4 rounded-xl border p-4 sm:grid-cols-3">
        <KV k="Contact person" v={p.full_name} />
        <KV k="Mobile" v={p.phone ? <a className="inline-flex items-center gap-1 hover:underline" href={`tel:${p.phone}`}><Phone className="size-3" aria-hidden="true" />{p.phone}</a> : null} />
        <KV k="Alternate mobile" v={p.alternate_phone} />
        <KV k="E-mail" v={p.email ? <a className="inline-flex items-center gap-1 hover:underline" href={`mailto:${p.email}`}><Mail className="size-3" aria-hidden="true" />{p.email}</a> : null} />
        <KV k="PAN" v={p.pan} />
        <KV k="GSTIN" v={p.gstin} />
        <div className="sm:col-span-3"><KV k="Address" v={[p.address_line1, p.address_line2, stateName, p.pincode].filter(Boolean).join(", ")} /></div>
      </dl>
      <dl className="grid gap-4 rounded-xl border p-4 sm:grid-cols-3">
        <KV k="Relationship manager" v={p.rm_name} />
        <KV k="Parent partner" v={p.parent ? `${p.parent.full_name} (${p.parent.partner_code})` : null} />
        <KV k="Onboarded" v={day(p.onboarded_on)} />
        <KV k="Active since" v={day(p.activated_on)} />
        {p.suspended_on && <KV k="Suspended on" v={`${day(p.suspended_on)}${p.suspension_reason ? ` — ${p.suspension_reason}` : ""}`} />}
        <KV k="Business size" v={[p.employee_count ? `${p.employee_count} staff` : "", p.business_vintage_months ? `${Math.floor(p.business_vintage_months / 12)} yrs in business` : "", p.annual_business_volume ? `₹${Number(p.annual_business_volume).toLocaleString("en-IN")} a year` : ""].filter(Boolean).join(" · ")} />
        <KV k="Login" v={p.login ? <span className="inline-flex items-center gap-1"><ShieldCheck className="size-3" aria-hidden="true" />{p.login.email ?? "—"} · {p.login.status.replace(/_/g, " ")}{p.login.last_login_at ? ` · last in ${day(p.login.last_login_at)}` : " · never signed in"}</span> : "No login yet"} />
      </dl>
      <div className="rounded-xl border p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Application</p>
        {app ? (
          <p className="mt-1 text-sm">
            <span className="font-mono">{app.registration_id}</span> · {PARTNER_TYPE_LABEL[app.partner_type] ?? app.partner_type} · stage <b>{app.stage.replace(/_/g, " ")}</b> · decision <b>{app.decision}</b>
            {app.fee_applicable && <> · fee {app.fee_status.replace(/_/g, " ")}</>}
          </p>
        ) : <p className="mt-1 text-sm text-muted-foreground">No application on file (added directly by an administrator).</p>}
        <p className="mt-2 text-xs text-muted-foreground">New applications are approved step by step: verification, review, Head Office decision, agreement, joining, activation. Use “Open the application” above.</p>
      </div>
    </>
  );
}

function EditForm({ p }: { p: PartnerFull }) {
  const save = useUpdatePartnerFields();
  const states = useStates();
  const cats = usePartnerCategories();
  const partners = usePartnerPickerOptions();
  const managers = useManagers();
  const [f, setF] = useState({
    full_name: p.full_name ?? "", business_name: p.business_name ?? "", phone: p.phone ?? "", alternate_phone: p.alternate_phone ?? "",
    email: p.email ?? "", pan: p.pan ?? "", gstin: p.gstin ?? "", address_line1: p.address_line1 ?? "", address_line2: p.address_line2 ?? "",
    pincode: p.pincode ?? "", state_id: p.state_id ?? "", district_id: p.district_id ?? "", city_id: p.city_id ?? "",
    tier: p.tier, category_id: p.category_id ?? "", relationship_manager_id: p.relationship_manager_id ?? "", parent_partner_id: p.parent_partner_id ?? "",
    business_vintage_months: p.business_vintage_months != null ? String(p.business_vintage_months) : "",
    employee_count: p.employee_count != null ? String(p.employee_count) : "",
    annual_business_volume: p.annual_business_volume != null ? String(p.annual_business_volume) : "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const u = (k: keyof typeof f, v: string) => { setF((x) => ({ ...x, [k]: v })); setErrors((e) => ({ ...e, [k]: "" })); };
  const catOptions = useMemo(() => (cats.data ?? []).filter((c) => !BRANCH_TEAM.has(c.code)).map((c) => ({ value: c.id, label: c.name })), [cats.data]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const er: Record<string, string> = {};
    if (!f.full_name.trim()) er.full_name = "Enter the name";
    if (!/^[6-9]\d{9}$/.test(f.phone)) er.phone = "Enter a 10-digit mobile number starting 6–9";
    if (f.alternate_phone && !/^[6-9]\d{9}$/.test(f.alternate_phone)) er.alternate_phone = "Enter a 10-digit mobile number starting 6–9";
    if (f.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) er.email = "Enter a valid e-mail";
    if (f.pan && !/^[A-Za-z]{5}\d{4}[A-Za-z]$/.test(f.pan.trim())) er.pan = "PAN looks like ABCDE1234F";
    if (f.gstin && !/^\d{2}[A-Za-z]{5}\d{4}[A-Za-z][0-9A-Za-z]{3}$/.test(f.gstin.trim())) er.gstin = "GSTIN has 15 characters, like 23ABCDE1234F1Z5";
    if (f.pincode && !/^\d{6}$/.test(f.pincode)) er.pincode = "PIN code has 6 digits";
    setErrors(er);
    if (Object.keys(er).length) return;
    const n = (s: string) => (s.trim() === "" ? null : Number(s));
    const patch: PartnerPatch = {
      full_name: f.full_name.trim(), business_name: f.business_name.trim() || null, phone: f.phone, alternate_phone: f.alternate_phone || null,
      email: f.email.trim() || null, pan: f.pan.trim().toUpperCase() || null, gstin: f.gstin.trim().toUpperCase() || null,
      address_line1: f.address_line1.trim() || null, address_line2: f.address_line2.trim() || null, pincode: f.pincode || null,
      state_id: f.state_id || null, district_id: f.district_id || null, city_id: f.city_id || null, tier: f.tier,
      category_id: f.category_id || null, relationship_manager_id: f.relationship_manager_id || null, parent_partner_id: f.parent_partner_id || null,
      business_vintage_months: n(f.business_vintage_months), employee_count: n(f.employee_count), annual_business_volume: n(f.annual_business_volume),
    };
    save.mutate({ id: p.id, patch }, {
      onSuccess: () => toast.success("Partner details saved"),
      onError: (x) => toast.error("Could not save", { description: toAppError(x).message }),
    });
  };

  const text = (k: keyof typeof f, label: string, extra: { required?: boolean; mode?: "tel" | "numeric"; max?: number; upper?: boolean } = {}) => (
    <Field label={label} required={extra.required} error={errors[k]}>
      <Input value={f[k]} onChange={(e) => u(k, extra.upper ? e.target.value.toUpperCase() : extra.mode === "numeric" ? e.target.value.replace(/\D/g, "") : e.target.value)} inputMode={extra.mode} maxLength={extra.max} className="h-9 text-sm" aria-invalid={!!errors[k]} />
    </Field>
  );

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        {text("full_name", "Contact person", { required: true })}
        {text("business_name", "Business / firm name")}
        <Field label="Category"><Combobox options={catOptions} value={f.category_id} onChange={(v) => u("category_id", v)} loading={cats.isLoading} searchPlaceholder="Search categories…" emptyText="None." /></Field>
        <Field label="Tier">
          <Select value={f.tier} onValueChange={(v) => u("tier", v)}><SelectTrigger className="h-9 text-sm" aria-label="Tier"><SelectValue /></SelectTrigger>
            <SelectContent>{TIERS.map((t) => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}</SelectContent></Select>
        </Field>
        <Field label="Relationship manager"><Combobox options={(managers.data ?? []).map((m) => ({ value: m.id, label: m.name }))} value={f.relationship_manager_id} onChange={(v) => u("relationship_manager_id", v)} loading={managers.isLoading} searchPlaceholder="Search staff…" emptyText="None." /></Field>
        <Field label="Parent partner (Master DSA)"><Combobox options={(partners.data ?? []).filter((x) => x.id !== p.id).map((x) => ({ value: x.id, label: `${x.full_name} (${x.partner_code})` }))} value={f.parent_partner_id} onChange={(v) => u("parent_partner_id", v)} loading={partners.isLoading} searchPlaceholder="Search partners…" emptyText="None." /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {text("phone", "Mobile number", { required: true, mode: "tel" })}
        {text("alternate_phone", "Alternate mobile", { mode: "tel" })}
        {text("email", "E-mail")}
        {text("pan", "PAN", { upper: true, max: 10 })}
        {text("gstin", "GSTIN", { upper: true, max: 15 })}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {text("address_line1", "Address line 1")}
        {text("address_line2", "Address line 2")}
        <Field label="State"><Combobox options={(states.data ?? []).map((s) => ({ value: s.id, label: s.name }))} value={f.state_id} onChange={(v) => setF((x) => ({ ...x, state_id: v, district_id: "", city_id: "" }))} loading={states.isLoading} searchPlaceholder="Search states…" emptyText="None." /></Field>
        <Field label="District"><DistrictSelect stateId={f.state_id} value={f.district_id} onChange={(v) => setF((x) => ({ ...x, district_id: v, city_id: "" }))} /></Field>
        <Field label="City"><CitySelect stateId={f.state_id} districtId={f.district_id} value={f.city_id} onChange={(v) => u("city_id", v)} /></Field>
        {text("pincode", "PIN code", { mode: "numeric", max: 6 })}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {text("business_vintage_months", "Months in business", { mode: "numeric" })}
        {text("employee_count", "Number of staff", { mode: "numeric" })}
        {text("annual_business_volume", "Yearly business (₹)", { mode: "numeric" })}
      </div>
      <Button type="submit" disabled={save.isPending} className="gap-1.5">
        {save.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Save className="size-4" aria-hidden="true" />} Save changes
      </Button>
    </form>
  );
}
