/** Add / edit an employee's salary bank account (Phase 11 → Employee Master → Financial Details → Bank Details). */
import { useEffect, useState } from "react";
import { Landmark } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { FormModal, FormFooter, FormError, Field } from "@/components/ui/form-modal.tsx";
import { notify } from "@/lib/toast.ts";
import { toAppError } from "@/lib/errors.ts";
import { validateBank, type BankForm } from "@/lib/employee-validation.ts";
import { useSaveEmployeeBank, type EmployeeBank } from "@/data/employees.ts";

type Props = { open: boolean; onClose: () => void; employeeId: string; employeeName: string; bank?: EmployeeBank | null };

export default function BankDialog({ open, onClose, employeeId, employeeName, bank }: Props) {
  const save = useSaveEmployeeBank();
  const [f, setF] = useState<BankForm>({ holder: "", bank: "", branch: "", account: "", ifsc: "", type: "savings" });
  const [errors, setErrors] = useState<Partial<Record<keyof BankForm, string>>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrors({}); setError(null);
    setF(bank
      ? { holder: bank.account_holder_name, bank: bank.bank_name, branch: bank.branch_name ?? "", account: bank.account_number, ifsc: bank.ifsc_code, type: bank.account_type }
      : { holder: employeeName, bank: "", branch: "", account: "", ifsc: "", type: "savings" });
  }, [open, bank, employeeName]);

  const set = (patch: Partial<BankForm>) => {
    setF((x) => ({ ...x, ...patch }));
    setErrors((e) => { const n = { ...e }; Object.keys(patch).forEach((k) => delete n[k as keyof BankForm]); return n; });
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const { errors: errs, clean } = validateBank(f);
    setErrors(errs);
    if (Object.keys(errs).length) { setError("Please fix the highlighted fields."); return; }
    try {
      await save.mutateAsync({
        id: bank?.id,
        input: { employee_id: employeeId, account_holder_name: f.holder.trim(), bank_name: f.bank.trim(), branch_name: f.branch.trim() || null, account_number: clean.acct, ifsc_code: clean.ifsc, account_type: f.type },
      });
      notify.success(bank ? "Bank account updated — it needs to be verified again" : "Salary account added");
      onClose();
    } catch (e) {
      setError(toAppError(e).message);
    }
  };

  return (
    <FormModal open={open} onClose={onClose} busy={save.isPending} icon={Landmark}
      title={bank ? "Edit salary account" : "Add salary account"} subtitle={`${employeeName} · where salary and reimbursements are paid`}>
      <form onSubmit={(e) => void submit(e)} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {error && <FormError>{error}</FormError>}
        <Field label="Account holder name" required error={errors.holder} hint="Exactly as printed on the bank passbook or cancelled cheque">
          <Input value={f.holder} onChange={(e) => set({ holder: e.target.value })} autoComplete="off" className="h-9 text-sm" aria-invalid={!!errors.holder} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Bank name" required error={errors.bank}>
            <Input value={f.bank} onChange={(e) => set({ bank: e.target.value })} placeholder="HDFC Bank" autoComplete="off" className="h-9 text-sm" aria-invalid={!!errors.bank} />
          </Field>
          <Field label="Branch">
            <Input value={f.branch} onChange={(e) => set({ branch: e.target.value })} placeholder="Vijay Nagar, Indore" autoComplete="off" className="h-9 text-sm" />
          </Field>
          <Field label="Account number" required error={errors.account}>
            <Input value={f.account} onChange={(e) => set({ account: e.target.value.replace(/[^\d\s]/g, "") })} inputMode="numeric" autoComplete="off" className="h-9 font-mono text-sm" aria-invalid={!!errors.account} />
          </Field>
          <Field label="IFSC code" required error={errors.ifsc}>
            <Input value={f.ifsc} onChange={(e) => set({ ifsc: e.target.value.toUpperCase().slice(0, 11) })} maxLength={11} placeholder="HDFC0001234" autoComplete="off" className="h-9 font-mono text-sm uppercase" aria-invalid={!!errors.ifsc} />
          </Field>
          <Field label="Account type">
            <Select value={f.type} onValueChange={(v) => set({ type: v })}>
              <SelectTrigger className="h-9 w-full text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="savings">Savings</SelectItem><SelectItem value="salary">Salary</SelectItem>
                <SelectItem value="current">Current</SelectItem><SelectItem value="other">Other</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </div>
        <p className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
          Only HR, Payroll and the employee can see these details. Never record PINs, CVV, OTPs or net-banking passwords. After saving, someone must verify the account (for example against a cancelled cheque) before salary is paid to it.
        </p>
        <FormFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending} className="flex-1 cursor-pointer">Cancel</Button>
          <Button type="submit" disabled={save.isPending} className="flex-1 cursor-pointer">{save.isPending ? "Saving…" : bank ? "Save changes" : "Add account"}</Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}
