import { useEffect, useState } from "react";
import { CheckCircle2, Copy, Dices, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Combobox, type ComboboxOption } from "@/components/ui/combobox.tsx";
import { useDepartments, useDesignations, useOrgUnits } from "@/data/org.ts";
import { useCreateUser } from "@/data/users.ts";
import { generateStrongPassword } from "@/lib/password.ts";
import { toAppError } from "@/lib/errors.ts";
import {
  ROLE_LABEL, ROLE_TO_PORTAL, useCompleteActivation, useEmployeeForUser, usePrepareActivation,
  type ActivationPrep, type Candidate,
} from "@/data/hr-recruitment.ts";

/**
 * Activation = reserve the Employee ID (database re-checks the whole gate) →
 * create the portal login with the right role and branch (the existing
 * admin-create-user function, because minting an auth identity needs the
 * service key) → link the login back to the candidate. Each step can be retried
 * on its own, so a failure half-way never loses the reserved Employee ID.
 */
export default function ActivationDialog({ c, onClose }: { c: Candidate; onClose: () => void }) {
  const prepare = usePrepareActivation();
  const createUser = useCreateUser();
  const complete = useCompleteActivation();
  const departments = useDepartments();
  const designations = useDesignations();
  const orgUnits = useOrgUnits();

  const [prep, setPrep] = useState<ActivationPrep | null>(null);
  const [email, setEmail] = useState(c.email ?? "");
  const [password, setPassword] = useState("");
  const [dept, setDept] = useState("");
  const [desig, setDesig] = useState("");
  const [loginCreated, setLoginCreated] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const mgr = useEmployeeForUser(prep?.reporting_manager_user_id);

  useEffect(() => {
    prepare.mutate({ id: c.id }, {
      onSuccess: (p) => { setPrep(p); setEmail((e) => e || p.email || ""); },
      onError: (e) => toast.error("Cannot start activation", { description: toAppError(e).message }),
    });
  }, [c.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const unit = orgUnits.data?.find((u) => u.id === prep?.org_unit_id);
  const roleCode = prep ? ROLE_TO_PORTAL[prep.role_type] : "";
  const deptOpts: ComboboxOption[] = (departments.data ?? []).map((d) => ({ value: d.code, label: d.name }));
  const deptRow = departments.data?.find((d) => d.code === dept);
  const desigOpts: ComboboxOption[] = (designations.data ?? []).filter((d) => !deptRow || d.department_id === deptRow.id).map((d) => ({ value: d.code, label: d.name }));

  const link = () =>
    complete.mutate({ id: c.id, email: email.trim().toLowerCase() }, {
      onSuccess: (code) => { setDone(code); toast.success(`${c.full_name} is active — ${code}`); },
      onError: (e) => toast.error("Could not link the login", { description: toAppError(e).message }),
    });

  const createAndLink = () => {
    if (!prep || !unit) return;
    createUser.mutate({
      email: email.trim().toLowerCase(), fullName: prep.full_name, phone: prep.phone, password,
      roleCode, departmentCode: dept, designationCode: desig, orgUnitCode: unit.code, employeeCode: prep.employee_code,
      reportingManagerEmployeeId: mgr.data ?? undefined,
    }, {
      onSuccess: () => { setLoginCreated(true); link(); },
      onError: (e) => toast.error("Could not create the login", { description: toAppError(e).message }),
    });
  };

  const valid = !!prep && !!unit && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && password.length >= 8 && !!dept && !!desig;
  const busy = createUser.isPending || complete.isPending;

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{done ? "Employee activated" : `Activate ${c.full_name}`}</DialogTitle>
          <DialogDescription>{done ? "The login is live." : "Creates the portal login and links it to the Employee ID."}</DialogDescription>
        </DialogHeader>

        {done ? (
          <div className="space-y-4 text-center">
            <CheckCircle2 className="mx-auto size-12 text-success" aria-hidden="true" />
            <p className="text-sm">Employee ID</p>
            <p className="rounded-xl bg-muted px-4 py-2 font-mono text-2xl font-bold">{done}</p>
            <div className="rounded-xl border p-3 text-left text-sm">
              <p><span className="text-muted-foreground">Login:</span> {email}</p>
              <p className="flex items-center gap-2"><span className="text-muted-foreground">Temporary password:</span> <span className="font-mono">{password || "—"}</span>
                {password && <Button type="button" size="icon" variant="ghost" aria-label="Copy password" onClick={() => { void navigator.clipboard.writeText(password); setCopied(true); }}>{copied ? <CheckCircle2 className="size-4 text-success" /> : <Copy className="size-4" />}</Button>}</p>
              <p className="mt-2 text-xs text-muted-foreground">Share this securely. They must change it on first sign-in.</p>
            </div>
            <Button className="w-full" onClick={onClose}>Done</Button>
          </div>
        ) : !prep ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            {prepare.isError ? <>Activation can't start — see the message above.</> : <><Loader2 className="size-4 animate-spin" aria-hidden="true" /> Checking approvals and reserving the Employee ID…</>}
          </div>
        ) : (
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-3 rounded-xl bg-muted/50 p-3 text-sm">
              <div><dt className="text-xs text-muted-foreground">Employee ID (reserved)</dt><dd className="font-mono font-semibold">{prep.employee_code}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Portal role</dt><dd>{ROLE_LABEL[prep.role_type]}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Branch</dt><dd>{unit?.name ?? "—"}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Reporting manager</dt><dd>{mgr.data ? "Linked" : "Not set"}</dd></div>
            </dl>
            <div className="space-y-1.5"><Label htmlFor="ac-email">Login email</Label><Input id="ac-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
            <div className="space-y-1.5">
              <Label htmlFor="ac-pw">Temporary password</Label>
              <div className="flex gap-2">
                <Input id="ac-pw" value={password} onChange={(e) => setPassword(e.target.value)} className="font-mono" autoComplete="off" />
                <Button type="button" variant="outline" onClick={() => setPassword(generateStrongPassword())}><Dices className="size-4" aria-hidden="true" /> Generate</Button>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5"><Label>Department</Label><Combobox options={deptOpts} value={dept} onChange={(v) => { setDept(v); setDesig(""); }} placeholder="Select department" /></div>
              <div className="space-y-1.5"><Label>Designation</Label><Combobox options={desigOpts} value={desig} onChange={setDesig} placeholder="Select designation" /></div>
            </div>
            {loginCreated && <p className="text-xs text-warning-fg">The login was created but not linked yet — press “Link existing login”.</p>}
            <DialogFooter className="gap-2 sm:gap-2">
              {loginCreated
                ? <Button disabled={busy} onClick={link}>{busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Link existing login</Button>
                : <Button disabled={!valid || busy} onClick={createAndLink}>{busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Create login & activate</Button>}
            </DialogFooter>
            <p className="text-xs text-muted-foreground">Creating a login needs the “create users” permission. If you don't have it, the Employee ID stays reserved and an Admin can finish activation.</p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
