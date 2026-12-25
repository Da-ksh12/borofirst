/**
 * The filled-in Loan Application Form, shown again: building what is sent to the
 * database, reading it back from the application, the read-only view, and the
 * printable copy (laid out like the paper form).
 */
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { requireSupabase } from "@/supabase/client.ts";
import { useDocuments } from "@/data/documents.ts";
import ApplicationShare from "./ApplicationShare.tsx";
import { isSupabaseConfigured } from "@/lib/env.ts";
import { toAppError } from "@/lib/errors.ts";
import { CUSTOM_ROWS, LOAN_STEPS, fieldVisible, showValue, type LoanField, type Values } from "./loan-form.ts";

export type FormMeta = {
  product_name: string; lender_name: string; source_name: string; branch_name: string;
  rm_name: string; partner_name: string; priority_label: string; employee_name: string;
};

/** Everything typed on the form, ready to save: empty and hidden answers dropped, Aadhaar cut to its last four digits. */
export function buildFormPayload(v: Values, meta: FormMeta): Record<string, unknown> {
  const hidden = new Set<string>();
  for (const s of LOAN_STEPS) for (const sec of s.sections) for (const f of sec.fields) if (!fieldVisible(f, v)) hidden.add(f.key);
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v)) {
    if (val === undefined || val === "" || val === false || hidden.has(k)) continue;
    out[k] = val;
  }
  const aadhaar = String(v.aadhaar ?? "").replace(/\D/g, "");
  delete out.aadhaar;
  if (aadhaar.length === 12) out.aadhaar_last4 = aadhaar.slice(-4);
  for (const [k, val] of Object.entries(meta)) if (val) out[k] = val;
  out.application_date = new Date().toISOString().slice(0, 10);
  out.received_at = new Date().toISOString();
  out.form_version = "LAF-1";
  return out;
}

export function useApplicationForm(applicationId: string | undefined) {
  return useQuery({
    queryKey: ["application_form", applicationId],
    enabled: isSupabaseConfigured && !!applicationId,
    queryFn: async (): Promise<{ number: string; form: Record<string, unknown> | null }> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (requireSupabase().from("applications") as any)
        .select("application_number, application_form").eq("id", applicationId!).maybeSingle();
      if (error) throw toAppError(error);
      return { number: data?.application_number ?? "", form: (data?.application_form as Record<string, unknown> | null) ?? null };
    },
  });
}

const maskAccount = (s: string) => (s.length > 4 ? "•".repeat(s.length - 4) + s.slice(-4) : s);

/** Text for one field of a saved form (Aadhaar and account numbers are masked). */
function valueOf(f: LoanField, form: Record<string, unknown>): string {
  if (f.key === "aadhaar") return form.aadhaar_last4 ? `•••• •••• ${form.aadhaar_last4}` : "";
  const t = showValue(f, form[f.key]);
  return f.key === "bank_account_no" ? maskAccount(t) : t;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The Loan Application Form as one self-contained web page, laid out like the paper form. `autoPrint` opens the print dialog on load. */
export function loanFormHtml(form: Record<string, unknown>, applicationNumber: string, autoPrint: boolean): string {
  const v = form as Values;
  const mark = (on: boolean) => (on ? "☑" : "☐");
  const cell = (f: LoanField): string => {
    if (f.type === "choice") return (f.options ?? []).map((o) => `${mark(form[f.key] === o)} ${esc(o)}`).join(" &nbsp; ");
    if (f.type === "multi") {
      const picked = String(form[f.key] ?? "").split("|");
      return (f.options ?? []).map((o) => `${mark(picked.includes(o))} ${esc(o)}`).join(" &nbsp; ");
    }
    if (f.type === "checkbox") return `${mark(form[f.key] === true)} Confirmed`;
    const t = valueOf(f, form);
    return t ? esc(t) : "&nbsp;";
  };
  const sections = LOAN_STEPS.flatMap((s) => s.sections.map((sec) => ({ step: s.id, sec })));
  const body = sections.map(({ sec }) => {
    const rows = sec.fields.filter((f) => fieldVisible(f, v)).map((f) => `<tr><th>${esc(f.label)}</th><td>${cell(f)}</td></tr>`).join("");
    return `<h2>${esc(sec.title)}</h2>${sec.note ? `<p class="note">${esc(sec.note)}</p>` : ""}<table><thead><tr><th class="g">DETAIL</th><th class="b">APPLICANT</th></tr></thead><tbody>${rows}</tbody></table>`;
  }).join("");
  const custom = (key: string) => esc(String(form[key] ?? "")) || "&nbsp;";
  const received = form.received_at ? new Date(String(form.received_at)).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "";
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Loan Application Form ${esc(applicationNumber)}</title><style>
    *{box-sizing:border-box} body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:24px;font-size:12px}
    .brand{color:#0a2472;font-weight:700;font-size:22px} .tag{color:#1b6b0e;font-size:11px}
    h1{text-align:center;color:#0a2472;font-size:22px;margin:8px 0 2px} .sub{text-align:center;color:#1b6b0e;margin:0 0 10px}
    h2{background:#0a2472;color:#fff;font-size:13px;margin:16px 0 0;padding:6px 10px}
    table{width:100%;border-collapse:collapse} th,td{border:1px solid #b9c7da;padding:5px 8px;text-align:left;vertical-align:top}
    thead th.g{background:#1b6b0e;color:#fff;width:32%} thead th.b{background:#0a2472;color:#fff}
    tbody th{background:#e9f0fa;color:#0a2472;width:32%;font-weight:700} .head th{width:22%}
    .note{font-size:10.5px;line-height:1.5;margin:6px 0} .foot{text-align:center;color:#667;font-size:10px;margin-top:16px}
    @media print{body{margin:10mm} h2{break-after:avoid} table{break-inside:auto} tr{break-inside:avoid}}
  </style></head><body>
    <div class="brand">BOROFIRST</div><div class="tag">Financial Freedom Starts Here</div>
    <h1>LOAN APPLICATION FORM</h1><p class="sub">Applicant &amp; Co-Applicant Details</p>
    <table class="head"><tr><th>Application / Lead No.</th><td colspan="3">${esc(applicationNumber) || "&nbsp;"}</td></tr>
    <tr><th>Application Date</th><td>${esc(showValue({ key: "d", label: "", type: "date" }, form.application_date)) || "&nbsp;"}</td><th>Branch / Location</th><td>${custom("branch_name")}</td></tr>
    <tr><th>Loan Product</th><td colspan="3">${custom("product_name")}</td></tr>
    <tr><th>Sourcing Partner / DSA</th><td colspan="3">${custom("partner_name")}</td></tr></table>
    ${body}
    <h2>For BOROFIRST / sourcing partner use only</h2>
    <table><tbody>
      <tr><th>Sourcing partner / employee</th><td>Name: ${custom("employee_name")}</td></tr>
      <tr><th>Branch / location</th><td>${custom("branch_name")}</td></tr>
      <tr><th>Source</th><td>${custom("source_name")}</td></tr>
      <tr><th>Application received</th><td>${esc(received) || "&nbsp;"}</td></tr>
      <tr><th>Lender / bank submitted to</th><td>${custom("lender_name")}</td></tr>
      <tr><th>Submission date / reference</th><td>&nbsp;</td></tr>
    </tbody></table>
    <p class="foot">BOROFIRST | FINANCIAL FREEDOM STARTS HERE | Loan Application Form | Bank account and Aadhaar numbers are shown masked.</p>
    ${autoPrint ? "<script>window.onload=function(){setTimeout(function(){window.print()},300)}</script>" : ""}
  </body></html>`;
  return html;
}

/** Opens a printable copy of the form and starts the print dialog. */
export function printLoanForm(form: Record<string, unknown>, applicationNumber: string): void {
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.open();
  w.document.write(loanFormHtml(form, applicationNumber, true));
  w.document.close();
}

/** The saved form on an application, read-only, with a Print button. */
export function ApplicationFormDialog({ applicationId, open, onClose }: { applicationId: string; open: boolean; onClose: () => void }) {
  const q = useApplicationForm(open ? applicationId : undefined);
  const docs = useDocuments(open ? applicationId : undefined);
  const form = q.data?.form;
  /** Fetch the application's documents from storage when the ZIP is asked for. */
  const loadFiles = async () => {
    const out: Array<{ name: string; blob: Blob }> = [];
    for (const d of docs.data ?? []) {
      const { data, error } = await requireSupabase().storage.from(d.bucket).download(d.object_path);
      if (error || !data) throw new Error(`Could not read ${d.file_name}: ${error?.message ?? "empty file"}`);
      out.push({ name: `${d.document_type ?? d.title} - ${d.file_name}`, blob: data });
    }
    return out;
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Loan Application Form</DialogTitle>
          <DialogDescription>{q.data?.number}</DialogDescription>
        </DialogHeader>
        {q.isLoading ? (
          <div className="space-y-3"><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" /></div>
        ) : q.error ? (
          <p className="text-sm text-danger">Could not load the form: {toAppError(q.error).message}</p>
        ) : !form ? (
          <p className="text-sm text-muted-foreground">No detailed form was filled in for this application. Applications created from the New Application screen carry the form.</p>
        ) : (
          <div className="space-y-5">
            <div className="flex justify-end">
              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => printLoanForm(form, q.data?.number ?? "")}>
                <Printer className="size-4" aria-hidden="true" /> Print
              </Button>
            </div>
            <ApplicationShare applicationNumber={q.data?.number ?? ""} form={form} loadFiles={loadFiles} />
            <dl className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2">
              {CUSTOM_ROWS.map((r) => (form[r.key] ? <Item key={r.key} k={r.label} v={String(form[r.key])} /> : null))}
            </dl>
            {LOAN_STEPS.flatMap((s) => s.sections).map((sec) => {
              const rows = sec.fields.filter((f) => f.type !== "checkbox" && fieldVisible(f, form as Values) && valueOf(f, form));
              if (!rows.length) return null;
              return (
                <section key={sec.title}>
                  <h3 className="mb-2 text-sm font-semibold">{sec.title}</h3>
                  <dl className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2">{rows.map((f) => <Item key={f.key} k={f.label} v={valueOf(f, form)} />)}</dl>
                </section>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Item({ k, v }: { k: string; v: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{k}</dt>
      <dd className="mt-0.5 break-words text-sm font-medium">{v}</dd>
    </div>
  );
}
