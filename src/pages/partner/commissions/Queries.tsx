/** A partner questions or disputes a commission, and follows the answer. */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { MessageSquareWarning } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { Field, FormError, FormFooter, FormModal } from "@/components/ui/form-modal.tsx";
import { useAuthContext } from "@/hooks/use-iam.ts";
import { useMyCompanyId } from "@/data/org.ts";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { notify } from "@/lib/toast.ts";

export function CommissionQuery() {
  const auth = useAuthContext();
  const company = useMyCompanyId();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!auth?.partnerId) return null;

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (subject.trim().length < 4 || text.trim().length < 10) return setError("Say which file or month, and what looks wrong.");
    setBusy(true);
    try {
      const sb = requireSupabase() as any;
      const num = await sb.rpc("app_next_number", { p_series: "ticket" });
      if (num.error) throw toAppError(num.error);
      const res = await sb.from("tickets").insert({
        company_id: company.data, ticket_number: num.data, ticket_type: "complaint", subject: `Commission: ${subject.trim()}`,
        description: text.trim(), partner_id: auth.partnerId, raised_by_user_id: auth.user.id,
      });
      if (res.error) throw toAppError(res.error);
      notify.success("Sent. You can follow it below.");
      await qc.invalidateQueries({ queryKey: ["my-queries"] });
      setOpen(false);
      setSubject("");
      setText("");
    } catch (err) {
      setError(toAppError(err).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button size="sm" variant="outline" className="gap-1.5 text-xs cursor-pointer" onClick={() => setOpen(true)}><MessageSquareWarning className="size-3.5" /> Question a commission</Button>
      <FormModal open={open} onClose={() => setOpen(false)} busy={busy} title="Question a commission" icon={MessageSquareWarning}>
        <form onSubmit={(e) => void send(e)} noValidate className="space-y-4 px-6 py-5">
          {error && <FormError>{error}</FormError>}
          <Field label="File number or month" required><Input aria-label="File number or month" value={subject} onChange={(e) => setSubject(e.target.value)} className="h-9 text-sm" /></Field>
          <Field label="What looks wrong?" required><Textarea aria-label="What looks wrong?" value={text} onChange={(e) => setText(e.target.value)} className="min-h-24 text-sm" /></Field>
          <FormFooter>
            <Button type="button" variant="outline" className="flex-1 cursor-pointer" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" className="flex-1 cursor-pointer" disabled={busy || !company.data}>{busy ? "Sending…" : "Send"}</Button>
          </FormFooter>
        </form>
      </FormModal>
    </>
  );
}

export function MyQueries() {
  const auth = useAuthContext();
  const q = useQuery({
    queryKey: ["my-queries", auth?.partnerId],
    enabled: !!auth?.partnerId,
    queryFn: async () => {
      const r = await (requireSupabase() as any).from("tickets").select("id,ticket_number,subject,status,resolution_notes,created_at").eq("partner_id", auth!.partnerId).order("created_at", { ascending: false }).limit(20);
      if (r.error) throw toAppError(r.error);
      return r.data as any[];
    },
  });
  if (!q.data?.length) return null;
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h2 className="mb-2 text-sm font-semibold">Your questions</h2>
      <ul className="divide-y divide-border text-sm">
        {q.data.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span><span className="font-mono text-xs text-muted-foreground">{t.ticket_number}</span> {t.subject}{t.resolution_notes && <span className="block text-xs text-muted-foreground">Answer: {t.resolution_notes}</span>}</span>
            <StatusChip status={t.status} size="sm" />
          </li>
        ))}
      </ul>
    </section>
  );
}
