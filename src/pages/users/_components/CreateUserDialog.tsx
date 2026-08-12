import { useState } from "react";
import { useCreateUser, useManagers } from "@/data/users.ts";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import { toast } from "sonner";
import { toAppError } from "@/lib/errors.ts";
import { UserPlus, Loader2 } from "lucide-react";

const INTERNAL_ROLES = [
  { value: "admin",     label: "Admin",     desc: "User & operations management" },
  { value: "manager",   label: "Manager",   desc: "Team leads & pipeline oversight" },
  { value: "employee",  label: "Employee",  desc: "Assigned lead processing" },
  { value: "finance",   label: "Finance",   desc: "Revenue, payouts & commissions" },
  { value: "accounts",  label: "Accounts",  desc: "Ledger & reconciliation" },
  { value: "bank",      label: "Bank",      desc: "Banking processes & KYC" },
] as const;

type InternalRole = typeof INTERNAL_ROLES[number]["value"];

const DEPARTMENTS = [
  "Operations", "Finance", "Sales", "Technology", "Compliance",
  "Human Resources", "Risk & Audit", "Banking", "Customer Experience",
];

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
};

export default function CreateUserDialog({ open, onClose, onCreated }: Props) {
  const { data: managers } = useManagers();
  const createUser = useCreateUser();

  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    role: "" as InternalRole | "",
    department: "",
    managerId: "",
  });
  const [loading, setLoading] = useState(false);

  function reset() {
    setForm({ name: "", email: "", phone: "", role: "", department: "", managerId: "" });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name || !form.email || !form.role) {
      toast.error("Name, email, and role are required.");
      return;
    }

    setLoading(true);
    try {
      // Creating an Auth identity needs the service-role key, which must
      // never reach the browser — so this goes through the
      // `admin-create-user` Edge Function, which authorises the caller first.
      await createUser.mutateAsync({
        full_name: form.name,
        email: form.email,
        phone: form.phone || undefined,
        principal_type: "employee",
        role_codes: [form.role as string],
        department_code: form.department || undefined,
        reporting_manager_id: form.managerId || undefined,
      });
      toast.success(`Account provisioned for ${form.name}. They can now sign in using ${form.email}.`);
      reset();
      onCreated();
      onClose();
    } catch (err) {
      toast.error("Failed to create user", {
        description: toAppError(err).message,
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) { reset(); onClose(); } }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-3 mb-1">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center"
              style={{ background: "oklch(0.38 0.12 245 / 10%)" }}
            >
              <UserPlus className="w-5 h-5" style={{ color: "oklch(0.38 0.12 245)" }} />
            </div>
            <div>
              <DialogTitle>Create Internal User</DialogTitle>
              <DialogDescription>
                Provision an account for internal operational staff.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 mt-2">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Full Name *</Label>
              <Input
                placeholder="John Smith"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Phone</Label>
              <Input
                placeholder="+91 98000 00000"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Work Email *</Label>
            <Input
              type="email"
              placeholder="john.smith@borofirst.in"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
            <p className="text-[11px] text-muted-foreground">
              The user must sign in with exactly this email address.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Role *</Label>
              <Select value={form.role} onValueChange={(v) => setForm({ ...form, role: v as InternalRole })}>
                <SelectTrigger>
                  <SelectValue placeholder="Select role" />
                </SelectTrigger>
                <SelectContent>
                  {INTERNAL_ROLES.map((r) => (
                    <SelectItem key={r.value} value={r.value}>
                      <div>
                        <span className="font-medium">{r.label}</span>
                        <span className="text-muted-foreground text-xs ml-2">{r.desc}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Department</Label>
              <Select value={form.department} onValueChange={(v) => setForm({ ...form, department: v })}>
                <SelectTrigger>
                  <SelectValue placeholder="Select dept." />
                </SelectTrigger>
                <SelectContent>
                  {DEPARTMENTS.map((d) => (
                    <SelectItem key={d} value={d}>{d}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {(form.role === "employee" || form.role === "finance" || form.role === "accounts" || form.role === "bank") && (
            <div className="space-y-1.5">
              <Label>Reporting Manager</Label>
              <Select
                value={form.managerId}
                onValueChange={(v) => setForm({ ...form, managerId: v === "none" ? "" : v })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Assign a manager" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No manager assigned</SelectItem>
                  {managers?.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name}
                      {m.department ? ` — ${m.department}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Info box */}
          <div
            className="rounded-xl p-4 text-sm"
            style={{
              background: "oklch(0.38 0.12 245 / 6%)",
              border: "1px solid oklch(0.38 0.12 245 / 15%)",
            }}
          >
            <p className="font-semibold text-foreground mb-1">How it works</p>
            <p className="text-muted-foreground text-xs leading-relaxed">
              The account is provisioned immediately as <strong>Pending</strong>. When this person signs in for the first time using the email above, their account is automatically activated with the assigned role and access level.
            </p>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button
              type="submit"
              disabled={loading}
              className="gap-2 cursor-pointer"
              style={{
                background: "linear-gradient(135deg, oklch(0.38 0.12 245), oklch(0.28 0.12 250))",
                color: "white",
                border: "none",
              }}
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
              {loading ? "Creating…" : "Create User"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
