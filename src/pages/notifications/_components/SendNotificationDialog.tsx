/**
 * Send a message to colleagues (the notifications.create tick). Goes through the database function
 * `send_notification`, which checks the tick again and only reaches active staff.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Send, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { FormModal, FormFooter, FormError, Field } from "@/components/ui/form-modal.tsx";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";
import { notify } from "@/lib/toast.ts";

type Person = { id: string; full_name: string };

export default function SendNotificationDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [everyone, setEveryone] = useState(true);
  const [chosen, setChosen] = useState<string[]>([]);
  const [find, setFind] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const people = useQuery({
    queryKey: ["staff-for-notice"],
    enabled: open && !everyone,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<Person[]> => {
      const { data, error } = await requireSupabase().from("users").select("id,full_name")
        .eq("principal_type", "employee").eq("status", "active").is("deleted_at", null).order("full_name").limit(500);
      if (error) throw toAppError(error);
      return (data ?? []) as Person[];
    },
  });
  const shown = useMemo(() => (people.data ?? []).filter((p) => p.full_name.toLowerCase().includes(find.trim().toLowerCase())).slice(0, 60), [people.data, find]);

  const reset = () => { setEveryone(true); setChosen([]); setFind(""); setTitle(""); setBody(""); setError(null); };
  const close = () => { reset(); onClose(); };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!title.trim() || !body.trim()) { setError("Write a title and a message."); return; }
    if (!everyone && chosen.length === 0) { setError("Choose at least one person."); return; }
    setBusy(true);
    try {
      const { data, error: err } = await requireSupabase().rpc("send_notification", {
        p_user_ids: everyone ? [] : chosen, p_title: title.trim(), p_body: body.trim(), p_priority: "medium", p_everyone: everyone,
      });
      if (err) throw toAppError(err);
      notify.success("Message sent", `${Number(data ?? 0)} ${Number(data ?? 0) === 1 ? "person" : "people"} will see it in their Notifications.`);
      close();
    } catch (x) {
      setError(toAppError(x).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormModal open={open} onClose={close} size="md" title="Send a message" subtitle="Appears in the Notifications of the people you choose" icon={Send}>
      <form onSubmit={send} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {error && <FormError>{error}</FormError>}
        <Field label="To" required>
          <div className="flex gap-2 text-sm">
            <button type="button" onClick={() => setEveryone(true)} className={`flex-1 cursor-pointer rounded-lg border px-3 py-2 ${everyone ? "border-primary bg-primary/10 font-semibold" : "border-border"}`}>Everyone (all active staff)</button>
            <button type="button" onClick={() => setEveryone(false)} className={`flex-1 cursor-pointer rounded-lg border px-3 py-2 ${!everyone ? "border-primary bg-primary/10 font-semibold" : "border-border"}`}>Chosen people</button>
          </div>
        </Field>
        {!everyone && (
          <div className="space-y-2">
            <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a person…" className="h-9 text-sm" />
            <div className="max-h-40 space-y-0.5 overflow-y-auto rounded-lg border border-border p-1">
              {people.isLoading ? <p className="p-2 text-xs text-muted-foreground">Loading…</p> : shown.length === 0 ? <p className="p-2 text-xs text-muted-foreground">Nobody found.</p> : shown.map((p) => (
                <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-muted/60">
                  <input type="checkbox" checked={chosen.includes(p.id)} onChange={() => setChosen((c) => (c.includes(p.id) ? c.filter((x) => x !== p.id) : [...c, p.id]))} />
                  {p.full_name}
                </label>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{chosen.length} chosen</p>
          </div>
        )}
        <Field label="Title" required>
          <Input value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} className="h-9 text-sm" placeholder="Holiday on Monday" />
        </Field>
        <Field label="Message" required>
          <Textarea value={body} maxLength={2000} onChange={(e) => setBody(e.target.value)} className="min-h-24 text-sm" placeholder="What people need to know" />
        </Field>
        <FormFooter>
          <Button type="button" variant="outline" className="flex-1 cursor-pointer" onClick={close} disabled={busy}>Cancel</Button>
          <Button type="submit" className="flex-1 cursor-pointer gap-1.5" disabled={busy}>
            {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Send className="size-3.5" aria-hidden="true" />} Send
          </Button>
        </FormFooter>
      </form>
    </FormModal>
  );
}
