/**
 * Branch detail — view, edit and activate/deactivate. Deactivating hides the
 * branch from future assignment pickers without breaking existing employee/
 * partner/lead/application rows that already reference it (soft state, same
 * reasoning as `useSetDepartmentActive`).
 */
import { useEffect, useRef, useState } from "react";
import { useEscapeToClose } from "@/hooks/use-escape.ts";
import { motion, AnimatePresence } from "motion/react";
import {
  X, Building2, MapPin, Phone, Mail, Users, Pencil, Check, UserCog,
} from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Field } from "@/components/ui/form-modal.tsx";
import { validateBranchFields, type BranchFieldErrors } from "@/lib/branch-validation.ts";
import { Switch } from "@/components/ui/switch.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import { Combobox } from "@/components/ui/combobox.tsx";
import { notify } from "@/lib/toast.ts";
import { usePermissions } from "@/hooks/use-iam.ts";
import { useUpdateBranch, useSetBranchActive, useBranchSalesHierarchy, type Branch } from "@/data/branches.ts";
import { useStates } from "@/data/geography.ts";
import { DistrictSelect, CitySelect } from "@/components/PlaceSelect.tsx";
import { useManagers } from "@/data/users.ts";

import DeleteRecordButton from "@/components/DeleteRecordButton.tsx";
type Props = {
  branch: Branch | null;
  onClose: () => void;
};

export default function BranchDetailDrawer({ branch, onClose }: Props) {
  useEscapeToClose(Boolean(branch), onClose);
  const perms = usePermissions();
  const canWrite = perms.isSuperAdmin || perms.can("settings", "configure") || perms.can("org_units", "edit");
  const canDelete = perms.allow("org_units.delete", false) && perms.wired;
  const update = useUpdateBranch();
  const setActive = useSetBranchActive();

  const [editing, setEditing] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<BranchFieldErrors>({});
  const [form, setForm] = useState({
    name: "", address: "", phone: "", email: "", pincode: "",
    stateId: "", districtId: "", cityId: "", headEmployeeId: "",
  });

  const states = useStates();
  const { data: managers } = useManagers();
  const hierarchy = useBranchSalesHierarchy(branch?.head_employee_id);

  // Reload the form from the branch when a different branch is opened — but never
  // while the person is typing: a background refresh used to wipe their edits.
  const editingRef = useRef(false);
  editingRef.current = editing;
  const lastId = useRef<string | null>(null);
  useEffect(() => {
    if (!branch) { lastId.current = null; return; }
    const sameBranch = lastId.current === branch.id;
    lastId.current = branch.id;
    if (!(sameBranch && editingRef.current)) {
      setFieldErrors({});
      setForm({
        name: branch.name,
        address: branch.address ?? "",
        phone: branch.phone ?? "",
        email: branch.email ?? "",
        pincode: branch.pincode ?? "",
        stateId: branch.state_id ?? "",
        districtId: branch.district_id ?? "",
        cityId: branch.city_id ?? "",
        headEmployeeId: branch.head_employee_id ?? "",
      });
      if (!sameBranch) setEditing(false);
    }
  }, [branch]);

  const handleSave = async () => {
    if (!branch) return;
    const { clean, errors } = validateBranchFields({ ...form, code: branch.code, parentId: branch.parent_id ?? "x" }, { requireParent: false });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    try {
      await update.mutateAsync({
        id: branch.id,
        patch: {
          name: clean.name,
          address: clean.address,
          phone: clean.phone,
          email: clean.email,
          pincode: clean.pincode,
          state_id: form.stateId || null,
          district_id: form.districtId || null,
          city_id: form.cityId || null,
          head_employee_id: form.headEmployeeId || null,
        },
      });
      notify.success("Branch updated");
      setEditing(false);
    } catch (err) {
      notify.error(err, "Could not update branch");
    }
  };

  return (
    <AnimatePresence>
      {branch && (
        <>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-40 bg-black/25 backdrop-blur-sm" onClick={onClose} />
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] as const }}
            className="fixed inset-0 z-50 m-auto flex h-fit max-h-[92vh] w-[94vw] max-w-2xl flex-col overflow-hidden rounded-2xl bg-card shadow-2xl"
          >
            <div className="flex-shrink-0 px-5 py-4 border-b border-border" style={{ background: "linear-gradient(135deg, color-mix(in oklch, var(--brand-blue) 9%, var(--card)), var(--card))" }}>
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl flex items-center justify-center text-white flex-shrink-0" style={{ background: "linear-gradient(135deg, var(--brand-blue), var(--brand-navy))" }}>
                    <Building2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-foreground">{branch.name}</h2>
                    <p className="text-xs text-muted-foreground font-mono">{branch.code}</p>
                  </div>
                </div>
                <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-muted cursor-pointer transition-colors">
                  <X className="w-4 h-4 text-muted-foreground" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              <Section title="Organisation" icon={Building2}>
                <InfoRow icon={Building2} label="Reports to" value={branch.parent_name ?? "—"} />
                <InfoRow icon={UserCog} label="Head" value={branch.head_employee_name ?? "Not assigned"} />
                <InfoRow icon={Users} label="Employees" value={String(branch.employee_count)} />
              </Section>

              {canDelete && (
                branch.employee_count > 0 ? (
                  <p className="text-xs text-muted-foreground">This branch still has employees. Move them first (Team Allocation) to delete it.</p>
                ) : (
                  <DeleteRecordButton table="org_units" id={branch.id} what="this branch" patch={{ is_active: false }} onDone={onClose} />
                )
              )}

              <Section title="Sales Hierarchy" icon={UserCog}>
                {!branch.head_employee_id ? (
                  <p className="text-xs text-muted-foreground">
                    Assign a branch head above to resolve who this branch reports to.
                  </p>
                ) : hierarchy.isLoading ? (
                  <p className="text-xs text-muted-foreground">Resolving…</p>
                ) : (
                  <>
                    {(["bsm", "rsm", "zsm", "nsm"] as const).map((level) =>
                      hierarchy.data?.[level] ? (
                        <InfoRow
                          key={level}
                          icon={UserCog}
                          label={level.toUpperCase()}
                          value={hierarchy.data[level]!.name}
                        />
                      ) : null,
                    )}
                    {hierarchy.data && Object.keys(hierarchy.data).length === 0 && (
                      <p className="text-xs text-muted-foreground">
                        No BSM/RSM/ZSM/NSM found above the branch head — check their reporting
                        manager under Users.
                      </p>
                    )}
                  </>
                )}
              </Section>

              {editing ? (
                <Section title="Edit branch" icon={Pencil}>
                  <div className="space-y-3">
                    <Field label="Name" required error={fieldErrors.name}>
                      <Input value={form.name} onChange={(e) => { setForm({ ...form, name: e.target.value }); setFieldErrors((x) => ({ ...x, name: undefined })); }} className="h-9 text-sm" aria-invalid={!!fieldErrors.name} />
                    </Field>
                    <Field label="Branch head">
                      <Combobox
                        options={(managers ?? []).map((m) => ({
                          value: m.id, label: m.name, hint: m.department ?? undefined,
                        }))}
                        value={form.headEmployeeId}
                        onChange={(v) => setForm({ ...form, headEmployeeId: v })}
                        placeholder="No head assigned yet"
                        searchPlaceholder="Search employees…"
                      />
                    </Field>
                    <Field label="Address">
                      <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="h-9 text-sm" />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="State">
                        <Select
                          value={form.stateId}
                          onValueChange={(v) => setForm({ ...form, stateId: v, districtId: "", cityId: "" })}
                        >
                          <SelectTrigger className="h-9 w-full text-sm"><SelectValue placeholder={states.isLoading ? "Loading…" : "Select state"} /></SelectTrigger>
                          <SelectContent className="max-h-64">
                            {(states.data ?? []).map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </Field>
                      <Field label="PIN code" error={fieldErrors.pincode}>
                        <Input value={form.pincode} onChange={(e) => { setForm({ ...form, pincode: e.target.value.replace(/\D/g, "").slice(0, 6) }); setFieldErrors((x) => ({ ...x, pincode: undefined })); }} inputMode="numeric" className="h-9 font-mono text-sm" maxLength={6} aria-invalid={!!fieldErrors.pincode} />
                      </Field>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="District">
                        <DistrictSelect stateId={form.stateId} value={form.districtId} onChange={(v) => setForm((x) => ({ ...x, districtId: v, cityId: "" }))} />
                      </Field>
                      <Field label="City">
                        <CitySelect stateId={form.stateId} districtId={form.districtId} value={form.cityId} onChange={(v) => setForm((x) => ({ ...x, cityId: v }))} />
                      </Field>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Phone" error={fieldErrors.phone}>
                        <Input data-phone-free value={form.phone} onChange={(e) => { setForm({ ...form, phone: e.target.value }); setFieldErrors((x) => ({ ...x, phone: undefined })); }} inputMode="tel" className="h-9 text-sm" aria-invalid={!!fieldErrors.phone} />
                      </Field>
                      <Field label="Email" error={fieldErrors.email}>
                        <Input type="email" value={form.email} onChange={(e) => { setForm({ ...form, email: e.target.value }); setFieldErrors((x) => ({ ...x, email: undefined })); }} className="h-9 text-sm" aria-invalid={!!fieldErrors.email} />
                      </Field>
                    </div>
                    <div className="flex gap-2 pt-1">
                      <Button variant="outline" size="sm" className="flex-1 cursor-pointer" onClick={() => { setEditing(false); setFieldErrors({}); }}>Cancel</Button>
                      <Button size="sm" className="flex-1 gap-1.5 cursor-pointer" onClick={() => void handleSave()} disabled={update.isPending}>
                        <Check className="w-3.5 h-3.5" /> {update.isPending ? "Saving…" : "Save"}
                      </Button>
                    </div>
                  </div>
                </Section>
              ) : (
                <Section title="Contact" icon={MapPin}>
                  <InfoRow
                    icon={MapPin}
                    label="Address"
                    value={[branch.address, branch.city_name, branch.district_name, branch.state_name, branch.pincode].filter(Boolean).join(", ") || "Not set"}
                  />
                  <InfoRow icon={Phone} label="Phone" value={branch.phone ?? "Not set"} />
                  <InfoRow icon={Mail} label="Email" value={branch.email ?? "Not set"} />
                  {canWrite && (
                    <Button size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer mt-1" onClick={() => setEditing(true)}>
                      <Pencil className="w-3.5 h-3.5" /> Edit details
                    </Button>
                  )}
                </Section>
              )}

              {canWrite && (
                <Section title="Status" icon={Check}>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium text-foreground">{branch.is_active ? "Active" : "Inactive"}</p>
                      <p className="text-xs text-muted-foreground">
                        {branch.is_active
                          ? "Selectable for new employees, partners and leads."
                          : "Hidden from new assignment pickers."}
                      </p>
                    </div>
                    <Switch
                      checked={branch.is_active}
                      disabled={setActive.isPending}
                      onCheckedChange={(v) =>
                        setActive.mutate(
                          { id: branch.id, isActive: v },
                          {
                            onSuccess: () => notify.success(v ? "Branch activated" : "Branch deactivated"),
                            onError: (e) => notify.error(e, "Could not update branch"),
                          },
                        )
                      }
                    />
                  </div>
                </Section>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

function Section({ title, icon: Icon, children }: { title: string; icon: React.ElementType; children: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-2.5">
        <Icon className="w-3.5 h-3.5 text-muted-foreground" />
        <p className="text-xs font-bold text-muted-foreground uppercase tracking-wide">{title}</p>
      </div>
      <div className="bg-muted/50 rounded-xl p-3 space-y-2">{children}</div>
    </div>
  );
}

function InfoRow({ icon: Icon, label, value }: { icon: React.ElementType; label: string; value: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <Icon className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
      <span className="text-xs text-muted-foreground w-20 flex-shrink-0">{label}</span>
      <span className="text-xs font-medium text-foreground truncate">{value}</span>
    </div>
  );
}
