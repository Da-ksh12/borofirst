/**
 * Posting a manual adjustment (ledger.create) and reversing an entry (ledger.approve).
 * Both go through database functions that check the tick again and keep the books balanced.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PlusCircle, Undo2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Combobox } from "@/components/ui/combobox.tsx";
import { FormModal, FormFooter, FormError, Field } from "@/components/ui/form-modal.tsx";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { notify } from "@/lib/toast.ts";

export function PostAdjustmentDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const accounts = useQuery({
    queryKey: ["ledger-accounts"],
    enabled: open,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await requireSupabase().from("ledger_accounts").select("code,name").eq("is_active", true).order("code");
      if (error) throw toAppError(error);
      return (data ?? []) as { code: string; name: string }[];
    },
  });
  const [debit, setDebit] = useState("");
  const [credit, setCredit] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const options = (accounts.data ?? []).map((a) => ({ value: a.code, label: `${a.code} — ${a.name}` }));

  const close = () => { setDebit(""); setCredit(""); setAmount(""); setReason(""); setError(null); onClose(); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!debit || !credit || debit === credit) { setError("Pick two different accounts."); return; }
    if (!(Number(amount) > 0)) { setError("Enter an amount above zero."); return; }
    if (!reason.trim()) { setError("Write why this adjustment is needed."); return; }
    setBusy(true);
    try {
      const { error: err } = await requireSupabase().rpc("record_adjustment", { p_debit_account: debit, p_credit_account: credit, p_amount: Number(amount), p_reason: reason.trim() });
      if (err) throw toAppError(err);
      notify.success("Adjustment posted");
      void qc.invalidateQueries();
      close();
    } catch (x) {
      setError(toAppError(x).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormModal open={open} onClose={close} size="md" title="Post an adjustment" subtitle="A balanced entry: the same amount is debited and credited" icon={PlusCircle}>
      <form onSubmit={submit} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {error && <FormError>{error}</FormError>}
        <Field label="Debit account" required><Combobox options={options} value={debit} onChange={setDebit} loading={accounts.isLoading} searchPlaceholder="Search accounts…" emptyText="No accounts." /></Field>
        <Field label="Credit account" required><Combobox options={options} value={credit} onChange={setCredit} loading={accounts.isLoading} searchPlaceholder="Search accounts…" emptyText="No accounts." /></Field>
        <Field label="Amount (₹)" required><Input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-9 text-sm" /></Field>
        <Field label="Reason" required><Textarea value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-20 text-sm" placeholder="Why this adjustment is needed" /></Field>
        <FormFooter>
          <Button type="button" variant="outline" className="flex-1 cursor-pointer" onClick={close} disabled={busy}>Cancel</Button>
          <Button type="submit" className="flex-1 cursor-pointer gap-1.5" disabled={busy}>{busy && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />} Post</Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}

export function ReverseEntryDialog({ entry, onClose }: { entry: { id: string; number: string } | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => { setReason(""); setError(null); onClose(); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!entry) return;
    if (!reason.trim()) { setError("Write why this entry is reversed."); return; }
    setBusy(true);
    try {
      const { error: err } = await requireSupabase().rpc("reverse_journal_entry", { p_entry_id: entry.id, p_reason: reason.trim() });
      if (err) throw toAppError(err);
      notify.success("Entry reversed");
      void qc.invalidateQueries();
      close();
    } catch (x) {
      setError(toAppError(x).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <FormModal open={!!entry} onClose={close} size="sm" title="Reverse this entry" subtitle={entry?.number ?? ""} icon={Undo2}>
      <form onSubmit={submit} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {error && <FormError>{error}</FormError>}
        <p className="text-sm text-muted-foreground">A new entry is posted that exactly cancels this one. The original stays in the books.</p>
        <Field label="Reason" required><Textarea value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-20 text-sm" /></Field>
        <FormFooter>
          <Button type="button" variant="outline" className="flex-1 cursor-pointer" onClick={close} disabled={busy}>Cancel</Button>
          <Button type="submit" className="flex-1 cursor-pointer gap-1.5" disabled={busy}>{busy && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />} Reverse</Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}
