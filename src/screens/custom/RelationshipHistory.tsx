/** One customer's whole relationship on a single timeline. */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Combobox } from "@/components/ui/combobox.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { StatusChip } from "@/components/ui/status-chip.tsx";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";

type Item = { at: string; kind: string; title: string; status?: string; detail?: string };

export default function RelationshipHistory() {
  const [id, setId] = useState("");
  const customers = useQuery({
    queryKey: ["lookup", "history-customers"],
    queryFn: async () => {
      const { data, error } = await (requireSupabase() as any).from("customers").select("id,customer_code,first_name,last_name,phone").is("deleted_at", null).limit(1000);
      if (error) throw toAppError(error);
      return data as any[];
    },
  });
  const history = useQuery({
    queryKey: ["screen", "history", id],
    enabled: !!id,
    queryFn: async (): Promise<Item[]> => {
      const sb = requireSupabase() as any;
      const [apps, leads, acts, tickets, ups] = await Promise.all([
        sb.from("applications").select("application_number,stage,requested_amount,created_at,products(name)").eq("customer_id", id),
        sb.from("leads").select("lead_number,status,created_at").eq("customer_id", id),
        sb.from("activities").select("activity_type,subject,body,occurred_at").eq("customer_id", id),
        sb.from("tickets").select("ticket_number,subject,status,created_at").eq("customer_id", id),
        sb.from("followups").select("followup_type,status,scheduled_at,outcome_notes").eq("customer_id", id),
      ]);
      const items: Item[] = [];
      for (const a of apps.data ?? []) items.push({ at: a.created_at, kind: "Loan application", title: `${a.application_number} · ${a.products?.name ?? ""}`, status: a.stage, detail: a.requested_amount ? `₹${Number(a.requested_amount).toLocaleString("en-IN")}` : undefined });
      for (const l of leads.data ?? []) items.push({ at: l.created_at, kind: "Lead", title: l.lead_number, status: l.status });
      for (const a of acts.data ?? []) items.push({ at: a.occurred_at, kind: String(a.activity_type).replace(/_/g, " "), title: a.subject ?? "Contact", detail: a.body ?? undefined });
      for (const t of tickets.data ?? []) items.push({ at: t.created_at, kind: "Ticket", title: `${t.ticket_number} · ${t.subject}`, status: t.status });
      for (const f of ups.data ?? []) items.push({ at: f.scheduled_at, kind: "Follow-up", title: String(f.followup_type).replace(/_/g, " "), status: f.status, detail: f.outcome_notes ?? undefined });
      return items.sort((a, b) => (a.at < b.at ? 1 : -1));
    },
  });

  return (
    <div className="space-y-4">
      <div className="max-w-md">
        <label className="mb-1.5 block text-xs font-medium">Customer</label>
        <Combobox
          options={(customers.data ?? []).map((c) => ({ value: c.id, label: [c.first_name, c.last_name].filter(Boolean).join(" "), hint: `${c.customer_code} · ${c.phone}` }))}
          value={id} onChange={setId} loading={customers.isLoading} placeholder="Choose a customer" searchPlaceholder="Search by name, code or mobile…" emptyText="No customers yet."
        />
      </div>
      {!id ? <EmptyState variant="first-run" size="sm" title="Choose a customer" description="Their loans, leads, contacts, tickets and follow-ups appear here in date order." />
        : history.isLoading ? <Skeleton className="h-40 w-full" />
        : !history.data?.length ? <EmptyState variant="all-clear" size="sm" title="No history yet" description="Nothing has been recorded for this customer." />
        : (
          <ol className="space-y-2 border-l-2 border-border pl-4">
            {history.data.map((h, i) => (
              <li key={i} className="rounded-lg border border-border bg-card p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium"><span className="mr-2 text-xs uppercase text-muted-foreground">{h.kind}</span>{h.title}</p>
                  <div className="flex items-center gap-2">{h.status && <StatusChip status={h.status} size="sm" />}<span className="text-xs text-muted-foreground">{new Date(h.at).toLocaleDateString("en-IN", { dateStyle: "medium" })}</span></div>
                </div>
                {h.detail && <p className="mt-1 text-sm text-muted-foreground">{h.detail}</p>}
              </li>
            ))}
          </ol>
        )}
    </div>
  );
}
