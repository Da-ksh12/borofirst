/**
 * Invoices Borofirst raises on banks for commission. Everything that moves money
 * (create, approve, payment, credit note, cancel) is a database function, so the
 * books and the invoice can never disagree. See migration 0086.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useQuery } from "@tanstack/react-query";
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";

const db = () => requireSupabase() as any;

export const needsUpdate = (e: any) => !!e && ["PGRST202", "PGRST204", "PGRST205", "42P01", "42883", "42703"].includes(e.code);
export class NeedsUpdateError extends Error {
  readonly needsUpdate = true;
}
const must = <T,>(r: { data: T; error: any }): T => {
  if (r.error) {
    if (needsUpdate(r.error)) throw new NeedsUpdateError("needs-update");
    throw toAppError(r.error);
  }
  return r.data;
};

export type CreditNote = {
  id: string; credit_note_number: string; note_date: string; taxable_amount: number; cgst_amount: number;
  sgst_amount: number; igst_amount: number; total_amount: number; reason: string;
};

export type Invoice = {
  id: string; invoice_number: string; lender_id: string; lender_name: string; lender_legal_name: string | null;
  invoice_date: string; due_date: string | null; period_from: string | null; period_to: string | null;
  taxable_amount: number; cgst_amount: number; sgst_amount: number; igst_amount: number; total_amount: number;
  received_amount: number; status: string; place_of_supply: string | null; notes: string | null;
  bill_to_gstin: string | null; bill_to_address: string | null;
  /** Reference block of the template; empty until the 0090 database update. */
  business_unit?: string | null; payout_cycle?: string | null; settlement_ref?: string | null; batch_ref?: string | null;
  partner_code?: string | null; reverse_charge?: boolean | null;
  credited: number; outstanding: number; overdue: boolean;
};

const SELECT = "*,lenders(name,legal_name),credit_notes(total_amount)";

function shape(r: any): Invoice {
  const credited = (r.credit_notes ?? []).reduce((a: number, c: any) => a + Number(c.total_amount), 0);
  const open = ["raised", "sent", "partially_paid"].includes(r.status);
  const outstanding = open ? Math.max(0, Math.round((Number(r.total_amount) - Number(r.received_amount) - credited) * 100) / 100) : 0;
  return {
    ...r,
    taxable_amount: Number(r.taxable_amount), cgst_amount: Number(r.cgst_amount), sgst_amount: Number(r.sgst_amount),
    igst_amount: Number(r.igst_amount), total_amount: Number(r.total_amount), received_amount: Number(r.received_amount),
    lender_name: r.lenders?.name ?? "—", lender_legal_name: r.lenders?.legal_name ?? null,
    credited, outstanding,
    overdue: outstanding > 0 && !!r.due_date && r.due_date < new Date().toISOString().slice(0, 10),
  };
}

export function useInvoices() {
  return useQuery({
    queryKey: ["invoices", "list"],
    retry: false,
    queryFn: async () => must<any[]>(await db().from("invoices").select(SELECT).is("deleted_at", null).order("created_at", { ascending: false }).limit(1000)).map(shape),
  });
}

export type InvoiceDetail = Invoice & {
  lines: { id: string; description: string; amount: number; hsn_sac_code: string | null; application_id: string | null;
    loan_reference?: string | null; gross_amount?: number | null; adjustment?: number | null }[];
  notesList: CreditNote[];
  payments: { id: string; amount: number; received_on: string; reference: string | null; method: string }[];
  tds: { id: string; amount: number; date: string; narration: string }[];
};

export function useInvoice(id: string) {
  return useQuery({
    queryKey: ["invoices", id],
    retry: false,
    queryFn: async (): Promise<InvoiceDetail | null> => {
      const row = must<any>(await db().from("invoices").select(SELECT).eq("id", id).maybeSingle());
      if (!row) return null;
      const [lines, notes, allocations, tds] = await Promise.all([
        db().from("invoice_lines").select("*").eq("invoice_id", id).order("created_at"),
        db().from("credit_notes").select("*").eq("invoice_id", id).order("created_at"),
        db().from("receipt_allocations").select("id,allocated_amount,lender_receipts(received_on,receipt_reference,payment_method)").eq("invoice_id", id),
        db().from("journal_entries").select("id,entry_date,narration,journal_lines(amount,entry_type)").eq("source_type", "invoice_tds").eq("source_id", id),
      ]);
      return {
        ...shape(row),
        lines: must<any[]>(lines).map((l) => ({ ...l, amount: Number(l.amount), gross_amount: l.gross_amount == null ? null : Number(l.gross_amount), adjustment: Number(l.adjustment ?? 0) })),
        notesList: must<any[]>(notes).map((n) => ({ ...n, total_amount: Number(n.total_amount), taxable_amount: Number(n.taxable_amount) })),
        payments: must<any[]>(allocations).map((a) => ({
          id: a.id, amount: Number(a.allocated_amount), received_on: a.lender_receipts?.received_on,
          reference: a.lender_receipts?.receipt_reference ?? null, method: a.lender_receipts?.payment_method ?? "",
        })),
        tds: must<any[]>(tds).map((t) => ({
          id: t.id, date: t.entry_date, narration: t.narration,
          amount: (t.journal_lines ?? []).filter((l: any) => l.entry_type === "debit").reduce((a: number, l: any) => a + Number(l.amount), 0),
        })),
      };
    },
  });
}

export type Billable = {
  disbursement_id: string; application_id: string; application_number: string; customer_name: string | null;
  product_name: string | null; disbursed_on: string; amount: number; utr_reference: string | null;
  rate_percent: number | null; fixed_amount: number | null;
};

export function useBillable(lenderId: string, from: string, to: string) {
  return useQuery({
    queryKey: ["invoices", "billable", lenderId, from, to],
    enabled: !!lenderId && !!from,
    retry: false,
    queryFn: async () => must<any[]>(await db().rpc("invoiceable_disbursements", { p_lender_id: lenderId, p_from: from, p_to: to }))
      .map((r) => ({ ...r, amount: Number(r.amount) })) as Billable[],
  });
}

async function call<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  return must<T>(await db().rpc(fn, args));
}

export type NewInvoice = {
  lenderId: string; invoiceDate: string; dueDate: string; from: string; to: string; placeOfSupply: string;
  interstate: boolean; gstRate: number; sac: string; notes: string; billGstin: string; billAddress: string;
  /** Only sent when the database has the 0090 update (see useTemplateReady). */
  refs?: { business_unit: string; payout_cycle: string; settlement_ref: string; batch_ref: string; partner_code: string; reverse_charge: boolean };
  lines: { description: string; amount: number; gross_amount?: number; adjustment?: number; loan_reference?: string; application_id?: string; disbursement_id?: string }[];
};

export const createInvoice = (v: NewInvoice) => call<string>("create_invoice", {
  p_lender_id: v.lenderId, p_invoice_date: v.invoiceDate, p_due_date: v.dueDate || null, p_period_from: v.from, p_period_to: v.to,
  p_place_of_supply: v.placeOfSupply || null, p_interstate: v.interstate, p_gst_rate: v.gstRate, p_sac: v.sac, p_notes: v.notes,
  p_lines: v.lines, p_bill_gstin: v.billGstin || null, p_bill_address: v.billAddress || null,
  ...(v.refs ? { p_refs: v.refs } : {}),
});

/** True once the database has the template columns (release/13-INVOICE-TEMPLATE.sql). */
export function useTemplateReady() {
  return useQuery({
    queryKey: ["invoices", "template-ready"],
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async () => {
      const r = await db().from("invoices").select("reverse_charge").limit(1);
      if (!r.error) return true;
      if (needsUpdate(r.error)) return false;
      throw toAppError(r.error);
    },
  });
}

// ── Invoice series: BFS/2627/0001 ────────────────────────────────────────────

export type InvoiceSeries = { series: string; financial_year: string; next_number: string };

/**
 * The series and the number the next invoice dated `date` would get (the financial year comes from
 * the date). Null until the database has release/13-INVOICE-TEMPLATE.sql, or without permission.
 */
export function useInvoiceSeries(date?: string) {
  return useQuery({
    queryKey: ["invoices", "series", date ?? "today"],
    staleTime: 30_000,
    retry: false,
    queryFn: async (): Promise<InvoiceSeries | null> => {
      const r = await db().rpc("invoice_series_info", date ? { p_date: date } : {});
      return r.error ? null : (r.data as InvoiceSeries);
    },
  });
}
export const setInvoiceSeries = (series: string) => call<InvoiceSeries>("set_invoice_series", { p_series: series });

// ── GST: states and the tax split ────────────────────────────────────────────

/** GST state codes — the first two digits of any GSTIN. */
const GST_NAMES = ["", "Jammu and Kashmir", "Himachal Pradesh", "Punjab", "Chandigarh", "Uttarakhand", "Haryana", "Delhi", "Rajasthan", "Uttar Pradesh", "Bihar", "Sikkim", "Arunachal Pradesh", "Nagaland", "Manipur", "Mizoram", "Tripura", "Meghalaya", "Assam", "West Bengal", "Jharkhand", "Odisha", "Chhattisgarh", "Madhya Pradesh", "Gujarat", "", "Dadra and Nagar Haveli and Daman and Diu", "Maharashtra", "", "Karnataka", "Goa", "Lakshadweep", "Kerala", "Tamil Nadu", "Puducherry", "Andaman and Nicobar Islands", "Telangana", "Andhra Pradesh", "Ladakh"];
export const GST_STATES = GST_NAMES.map((name, i) => ({ code: String(i).padStart(2, "0"), name })).filter((s) => s.name).sort((a, b) => a.name.localeCompare(b.name));
export const placeLabel = (code: string) => { const n = GST_NAMES[Number(code)]; return n ? `${n} (${code})` : ""; };
/** The two digits in "Madhya Pradesh (23)", or the start of a GSTIN. */
export const stateCodeOf = (text: string | null | undefined) => (text ? (/\((\d{2})\)\s*$/.exec(text)?.[1] ?? (/^\d{2}[A-Z]/i.test(text) ? text.slice(0, 2) : "")) : "");

export type Tax = { rate: number; interstate: boolean; taxable: number; cgst: number; sgst: number; igst: number; total: number; totalTax: number };
const r2 = (n: number) => Math.round(n * 100) / 100;
/** Same arithmetic as create_invoice: IGST once, or half the rate as CGST and again as SGST. */
export function computeTax(taxable: number, rate: number, interstate: boolean): Tax {
  const igst = interstate ? r2((taxable * rate) / 100) : 0;
  const cgst = interstate ? 0 : r2((taxable * rate) / 200);
  const totalTax = r2(igst + cgst * 2);
  return { rate, interstate, taxable, cgst, sgst: cgst, igst, totalTax, total: r2(taxable + totalTax) };
}
export const raiseInvoice = (id: string) => call<string>("raise_invoice", { p_invoice_id: id });
export const recordPayment = (v: { id: string; amount: number; tds: number; on: string; reference: string; method: string }) =>
  call("record_invoice_payment", { p_invoice_id: v.id, p_amount: v.amount, p_tds: v.tds, p_received_on: v.on, p_reference: v.reference, p_method: v.method });
export const issueCreditNote = (id: string, taxable: number, reason: string, date: string) =>
  call<string>("issue_credit_note", { p_invoice_id: id, p_taxable: taxable, p_reason: reason, p_date: date });
export const cancelInvoice = (id: string, reason: string) => call("cancel_invoice", { p_invoice_id: id, p_reason: reason });

// ── Billing details and defaults ─────────────────────────────────────────────

export type BillingSettings = {
  companyId: string; legalName: string; gstin: string; pan: string; address: string; email: string; phone: string;
  gstRate: number; sac: string; dueDays: number; footer: string; signatory: string;
  bank: { id: string | null; accountName: string; bankName: string; branch: string; number: string; ifsc: string };
};

/** Where the client's invoice template (Borofirst invoice.pdf) gave a value and the company record is still blank. */
export const BILLING_DEFAULTS = {
  gstRate: 18, sac: "9962", dueDays: 30, footer: "", signatory: "Authorised Signatory",
};
const TEMPLATE_COMPANY = {
  gstin: "09AAMCB7207K1ZB", pan: "AAMCB7207K", email: "borofirstservice@gmail.com", address: "SFS, Prop. No. 323, Sector 12A",
  bank: { accountName: "Borofirst Services Private Limited", bankName: "Canara Bank", number: "120035157278", ifsc: "CNRB0018610" },
};

export function useBillingSettings() {
  return useQuery({
    queryKey: ["invoices", "settings"],
    queryFn: async (): Promise<BillingSettings> => {
      const company = must<any[]>(await db().from("companies").select("id,legal_name,gstin,pan,registered_address,contact_email,contact_phone").is("deleted_at", null).order("created_at").limit(1))[0];
      // Both are optional: without access (or before they exist) the defaults apply.
      const saved = (await db().from("settings").select("value").eq("category", "invoice").eq("key", "defaults").eq("company_id", company.id).maybeSingle()).data?.value ?? {};
      const bank = (await db().from("company_bank_accounts").select("id,account_name,bank_name,branch_name,account_number,ifsc_code").eq("company_id", company.id).eq("is_primary", true).is("deleted_at", null).maybeSingle()).data;
      return {
        companyId: company.id, legalName: company.legal_name ?? "", gstin: company.gstin || TEMPLATE_COMPANY.gstin, pan: company.pan || TEMPLATE_COMPANY.pan,
        address: company.registered_address || TEMPLATE_COMPANY.address, email: company.contact_email || TEMPLATE_COMPANY.email, phone: company.contact_phone ?? "",
        ...BILLING_DEFAULTS, ...saved,
        bank: bank
          ? { id: bank.id, accountName: bank.account_name ?? "", bankName: bank.bank_name ?? "", branch: bank.branch_name ?? "", number: bank.account_number ?? "", ifsc: bank.ifsc_code ?? "" }
          : { id: null, accountName: TEMPLATE_COMPANY.bank.accountName, bankName: TEMPLATE_COMPANY.bank.bankName, branch: "", number: TEMPLATE_COMPANY.bank.number, ifsc: TEMPLATE_COMPANY.bank.ifsc },
      };
    },
  });
}

export async function saveBillingSettings(s: BillingSettings, userId: string) {
  const updated = must<any[]>(await db().from("companies").update({
    legal_name: s.legalName.trim(), gstin: s.gstin.trim().toUpperCase() || null, pan: s.pan.trim().toUpperCase() || null,
    registered_address: s.address.trim() || null, contact_email: s.email.trim() || null, contact_phone: s.phone.trim() || null, updated_by: userId,
  }).eq("id", s.companyId).select("id"));
  if (!updated.length) throw new Error("Only an administrator can change the billing details.");

  const value = { gstRate: s.gstRate, sac: s.sac.trim(), dueDays: s.dueDays, footer: s.footer.trim(), signatory: s.signatory.trim() };
  const existing = must<any>(await db().from("settings").select("id").eq("category", "invoice").eq("key", "defaults").eq("company_id", s.companyId).maybeSingle());
  must(existing
    ? await db().from("settings").update({ value, updated_by: userId }).eq("id", existing.id)
    : await db().from("settings").insert({ company_id: s.companyId, category: "invoice", key: "defaults", value, data_type: "json", created_by: userId }));

  const b = s.bank;
  if (b.number.trim()) {
    const row = { account_name: b.accountName.trim(), bank_name: b.bankName.trim(), branch_name: b.branch.trim() || null, account_number: b.number.trim(), ifsc_code: b.ifsc.trim().toUpperCase() };
    must(b.id
      ? await db().from("company_bank_accounts").update(row).eq("id", b.id)
      : await db().from("company_bank_accounts").insert({ ...row, company_id: s.companyId, is_primary: true }));
  }
}

// ── Amount in words (Indian system) ──────────────────────────────────────────

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const two = (n: number): string => (n < 20 ? ONES[n]! : `${TENS[Math.floor(n / 10)]}${n % 10 ? " " + ONES[n % 10] : ""}`);
const words = (n: number): string => {
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7);
  const lakh = Math.floor((n % 1e7) / 1e5);
  const thousand = Math.floor((n % 1e5) / 1e3);
  const hundred = Math.floor((n % 1e3) / 100);
  const rest = n % 100;
  if (crore) parts.push(`${words(crore)} Crore`);
  if (lakh) parts.push(`${two(lakh)} Lakh`);
  if (thousand) parts.push(`${two(thousand)} Thousand`);
  if (hundred) parts.push(`${ONES[hundred]} Hundred`);
  if (rest) parts.push(two(rest));
  return parts.join(" ");
};
export function amountInWords(value: number): string {
  const paise = Math.round(value * 100);
  const rupees = Math.floor(paise / 100);
  const p = paise % 100;
  return `Rupees ${words(rupees) || "Zero"}${p ? ` and ${two(p)} Paise` : ""} Only`;
}

export const inr = (n: number) => `₹${Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const day = (d: string | null | undefined) => (d ? new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—");
