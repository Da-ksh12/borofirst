/**
 * Field rules for the bank / lender master. They mirror the database's own CHECK
 * constraints (`lender_products_*`, `lenders_empanelment_consistency`,
 * `lender_contacts_escalation_level_check`, `lender_coverage_scope`) so a mistake
 * is explained next to the field instead of coming back as a database error.
 */
export const isEmail = (v: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.trim());

/** Mobile (10 digits, 6–9 first) or a landline with STD code; ignores spaces, dashes, brackets, +91 and a leading 0. */
export function phoneProblem(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  if (!/^[+()\d\s-]+$/.test(v)) return "Use digits only (spaces, dashes and +91 are fine)";
  const digits = v.replace(/\D/g, "");
  const national = digits.startsWith("91") && digits.length >= 12 ? digits.slice(2) : digits.replace(/^0/, "");
  if (national.length < 8 || national.length > 11) return "Enter a valid phone number (mobile, or landline with STD code)";
  if (national.length === 10 && !/^[6-9]/.test(national)) return "Mobile numbers start with 6, 7, 8 or 9";
  return null;
}

/** Adds https:// when someone types "www.hdfc.com"; returns null for blank, undefined when it cannot be a URL. */
export function normaliseUrl(raw: string): string | null | undefined {
  const v = raw.trim();
  if (!v) return null;
  const withScheme = /^https?:\/\//i.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(withScheme);
    return u.hostname.includes(".") ? u.toString().replace(/\/$/, "") : undefined;
  } catch {
    return undefined;
  }
}

/** Empty → null; otherwise a finite number, or NaN when it is not one (callers treat NaN as an error). */
export function num(raw: string): number | null {
  const v = raw.trim();
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

export type Errors<K extends string> = Partial<Record<K, string>>;

export type LenderForm = {
  code: string; name: string; legalName: string; type: string; website: string; portal: string;
  empanelled: boolean; empanelledOn: string; agreementTill: string; payoutDays: string;
};

export function validateLender(f: LenderForm) {
  const e: Errors<keyof LenderForm> = {};
  const code = f.code.trim().toUpperCase();
  if (!code) e.code = "Enter a lender code, like HDFC or SBI-HL";
  else if (!/^[A-Z0-9][A-Z0-9_-]{1,19}$/.test(code)) e.code = "Use 2–20 letters, numbers, - or _ (no spaces)";
  if (f.name.trim().length < 2) e.name = "Enter the lender's name";
  const site = normaliseUrl(f.website);
  if (site === undefined) e.website = "Enter a valid website, like www.hdfc.com";
  const portal = normaliseUrl(f.portal);
  if (portal === undefined) e.portal = "Enter a valid portal address";
  if (f.empanelled && !f.empanelledOn) e.empanelledOn = "Give the date the lender was empanelled";
  if (f.empanelledOn && f.agreementTill && f.agreementTill < f.empanelledOn) e.agreementTill = "The agreement can't end before it starts";
  const days = num(f.payoutDays);
  if (Number.isNaN(days) || (days !== null && (!Number.isInteger(days) || days < 1 || days > 365))) {
    e.payoutDays = "Enter whole days between 1 and 365";
  }
  return {
    errors: e,
    clean: {
      code,
      name: f.name.trim(),
      legal_name: f.legalName.trim() || null,
      website: site ?? null,
      login_portal_url: portal ?? null,
      default_payout_cycle_days: days === null || Number.isNaN(days) ? null : days,
    },
  };
}

export type ContactForm = {
  lenderId: string; role: string; name: string; designation: string; phone: string; email: string;
  stateId: string; cityId: string; escalation: string; primary: boolean;
};

export function validateContact(f: ContactForm) {
  const e: Errors<keyof ContactForm> = {};
  if (!f.lenderId) e.lenderId = "Pick the bank or lender";
  if (!f.role) e.role = "Pick this person's role";
  if (f.name.trim().length < 2) e.name = "Enter the person's name";
  if (!f.phone.trim() && !f.email.trim()) e.phone = "Give a phone number or an email so the team can reach them";
  const pp = phoneProblem(f.phone);
  if (pp) e.phone = pp;
  if (f.email.trim() && !isEmail(f.email)) e.email = "Enter a valid email, like name@bank.com";
  return { errors: e };
}

export type PolicyForm = Record<
  | "productId" | "minAmount" | "maxAmount" | "minTenure" | "maxTenure" | "ltv" | "foir" | "cibil" | "minAge" | "maxAge"
  | "vintage" | "income" | "roiMin" | "roiMax" | "feePct" | "feeMin" | "feeMax" | "legal" | "technical" | "tatSanction" | "tatDisb"
  | "from" | "to",
  string
>;

export function validatePolicy(f: PolicyForm) {
  const e: Errors<keyof PolicyForm> = {};
  const get = (k: keyof PolicyForm) => num(f[k]);
  const bad = (k: keyof PolicyForm, label: string, lo: number, hi?: number, whole = false) => {
    const v = get(k);
    if (v === null) return;
    if (Number.isNaN(v)) { e[k] = `${label} must be a number`; return; }
    if (v < lo) { e[k] = `${label} can't be below ${lo.toLocaleString("en-IN")}`; return; }
    if (hi !== undefined && v > hi) { e[k] = `${label} can't be above ${hi.toLocaleString("en-IN")}`; return; }
    if (whole && !Number.isInteger(v)) e[k] = `${label} must be a whole number`;
  };
  if (!f.productId) e.productId = "Pick the product this policy is for";
  bad("minAmount", "Minimum amount", 0); bad("maxAmount", "Maximum amount", 0);
  bad("minTenure", "Minimum tenure", 1, 600, true); bad("maxTenure", "Maximum tenure", 1, 600, true);
  bad("ltv", "LTV", 0, 100); bad("foir", "FOIR", 0, 100); bad("cibil", "CIBIL score", 300, 900, true);
  bad("minAge", "Minimum age", 18, 100, true); bad("maxAge", "Maximum age", 18, 100, true);
  bad("vintage", "Business vintage", 0, 1200, true); bad("income", "Minimum income", 0);
  bad("roiMin", "Minimum rate", 0, 60); bad("roiMax", "Maximum rate", 0, 60);
  bad("feePct", "Processing fee", 0, 100); bad("feeMin", "Minimum fee", 0); bad("feeMax", "Maximum fee", 0);
  bad("legal", "Legal charges", 0); bad("technical", "Technical charges", 0);
  bad("tatSanction", "Login-to-sanction TAT", 0, 365, true); bad("tatDisb", "Sanction-to-disbursement TAT", 0, 365, true);
  const pair = (a: keyof PolicyForm, b: keyof PolicyForm, msg: string) => {
    const x = get(a), y = get(b);
    if (x !== null && y !== null && !Number.isNaN(x) && !Number.isNaN(y) && y < x && !e[b]) e[b] = msg;
  };
  pair("minAmount", "maxAmount", "Maximum amount can't be less than the minimum");
  pair("minTenure", "maxTenure", "Maximum tenure can't be shorter than the minimum");
  pair("minAge", "maxAge", "Maximum age can't be below the minimum age");
  pair("roiMin", "roiMax", "Maximum rate can't be below the minimum rate");
  pair("feeMin", "feeMax", "Maximum fee can't be below the minimum fee");
  if (!f.from) e.from = "Give the date this policy starts";
  if (f.from && f.to && f.to < f.from) e.to = "The end date can't be before the start date";
  return { errors: e };
}

// ── Slabs (FOIR / LTV / payout) and additional income — migration 0095 ───────

import type { ExtraIncome, Slab } from "@/data/lenders.ts";

export type SlabKind = "foir" | "ltv" | "payout";
/** What someone types into one slab row. `key` only keeps React's list stable. */
export type SlabRow = { key: number; from: string; to: string; percent: string; tenure: string; fixed: string };
export type ExtraIncomeRow = { key: number; type: string; percent: string; note: string };

let seq = 0;
export const newSlabRow = (from = ""): SlabRow => ({ key: ++seq, from, to: "", percent: "", tenure: "", fixed: "" });
export const newExtraRow = (type = ""): ExtraIncomeRow => ({ key: ++seq, type, percent: "", note: "" });
const text = (n: number | null | undefined) => (n == null ? "" : String(n));

export const slabsToRows = (slabs: Slab[] | undefined | null): SlabRow[] =>
  [...(slabs ?? [])].sort((a, b) => a.from - b.from).map((s) => ({ key: ++seq, from: text(s.from), to: text(s.to), percent: text(s.percent), tenure: text(s.tenure), fixed: text(s.fixed) }));
export const extraToRows = (rows: ExtraIncome[] | undefined | null): ExtraIncomeRow[] =>
  (rows ?? []).map((r) => ({ key: ++seq, type: r.type, percent: text(r.percent), note: r.note ?? "" }));

const blankSlab = (r: SlabRow) => !r.from.trim() && !r.to.trim() && !r.percent.trim() && !r.tenure.trim() && !r.fixed.trim();
const inr = (n: number) => n.toLocaleString("en-IN");

/**
 * Checks the rows of one slab list. `errors[i]` belongs to `rows[i]`; completely empty rows are ignored.
 * The rules are the database's own (policy_slabs_check), so a mistake is explained next to its row.
 */
export function validateSlabRows(rows: SlabRow[], kind: SlabKind): { errors: (string | undefined)[]; clean: Slab[] } {
  const errors: (string | undefined)[] = rows.map(() => undefined);
  const parsed: { i: number; slab: Slab }[] = [];
  rows.forEach((r, i) => {
    if (blankSlab(r)) return;
    const from = num(r.from), to = num(r.to), pct = num(r.percent), ten = num(r.tenure), fixed = num(r.fixed);
    const what = kind === "foir" ? "monthly income" : "loan amount";
    if (from === null || Number.isNaN(from) || from < 0) errors[i] = `Enter where this slab starts (${what}, zero or more)`;
    else if (Number.isNaN(to) || (to !== null && to <= from)) errors[i] = "'To' must be more than 'From' — or leave it empty for 'and above'";
    else if (kind === "payout" ? (pct === null && fixed === null) : pct === null) errors[i] = kind === "payout" ? "Give the payout percent, or a flat amount" : `Give the ${kind === "foir" ? "FOIR" : "LTV"} percent`;
    else if (Number.isNaN(pct) || (pct !== null && (pct < 0 || pct > 100))) errors[i] = "Percent must be between 0 and 100";
    else if (Number.isNaN(fixed) || (fixed !== null && fixed < 0)) errors[i] = "The flat amount can't be negative";
    else if (Number.isNaN(ten) || (ten !== null && (!Number.isInteger(ten) || ten < 1 || ten > 600))) errors[i] = "Tenure is whole months, 1 to 600";
    else parsed.push({ i, slab: { from, to, percent: pct, ...(kind === "payout" ? { fixed } : { tenure: ten }) } });
  });
  // Neighbouring slabs may touch (the shared amount belongs to the higher slab) but not overlap.
  const sorted = [...parsed].sort((a, b) => a.slab.from - b.slab.from);
  for (let k = 1; k < sorted.length; k++) {
    const prev = sorted[k - 1]!, cur = sorted[k]!;
    if (prev.slab.to === null) errors[prev.i] ??= "An open-ended slab ('and above') must be the last one";
    else if (cur.slab.from < prev.slab.to) errors[cur.i] ??= `Overlaps the slab before it, which runs up to ${inr(prev.slab.to)}`;
  }
  return { errors, clean: sorted.map((p) => p.slab) };
}

/** Amounts no slab covers — a soft hint, not an error (the single maximum then applies). */
export function slabGaps(clean: Slab[]): string[] {
  const out: string[] = [];
  const s = [...clean].sort((a, b) => a.from - b.from);
  if (s.length && s[0]!.from > 0) out.push(`0 – ${inr(s[0]!.from)}`);
  for (let k = 1; k < s.length; k++) {
    const to = s[k - 1]!.to;
    if (to !== null && s[k]!.from > to) out.push(`${inr(to)} – ${inr(s[k]!.from)}`);
  }
  return out;
}

export function validateExtraIncome(rows: ExtraIncomeRow[]): { errors: (string | undefined)[]; clean: ExtraIncome[] } {
  const errors: (string | undefined)[] = rows.map(() => undefined);
  const clean: ExtraIncome[] = [];
  const seen = new Set<string>();
  rows.forEach((r, i) => {
    if (!r.type.trim() && !r.percent.trim() && !r.note.trim()) return;
    const pct = num(r.percent), key = r.type.trim().toLowerCase();
    if (!r.type.trim()) errors[i] = "Name the income, like Rental income";
    else if (pct === null || Number.isNaN(pct) || pct < 0 || pct > 100) errors[i] = "Give the share the bank counts, from 0 to 100 percent";
    else if (seen.has(key)) errors[i] = "This income is listed twice";
    else { seen.add(key); clean.push({ type: r.type.trim(), percent: pct, ...(r.note.trim() ? { note: r.note.trim() } : {}) }); }
  });
  return { errors, clean };
}

/** "50% – 70%" for a list of slabs, or "" when there are none. */
export function slabPercentRange(slabs: Slab[] | undefined | null): string {
  const p = (slabs ?? []).map((s) => s.percent).filter((x): x is number => x != null);
  if (!p.length) return "";
  const lo = Math.min(...p), hi = Math.max(...p);
  return lo === hi ? `${lo}%` : `${lo}% – ${hi}%`;
}
