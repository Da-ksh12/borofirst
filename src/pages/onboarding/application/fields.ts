/**
 * Form definition for partner applications.
 *
 * One declarative schema drives the whole form: what to render, which fields
 * are mandatory for which application kind, and how to validate. The server
 * (onb_missing_fields, migration 0078) enforces the same mandatory list — this
 * file exists so the applicant sees the problem next to the field instead of
 * as one error after pressing Submit.
 *
 * Sensitive identifiers (Aadhaar, card numbers, PINs, OTPs) are deliberately
 * NOT collected here — the SOP says to collect only what is necessary.
 */
export type FieldType = "text" | "textarea" | "select" | "date" | "tel" | "email" | "number" | "checkbox" | "state" | "multi" | "grid" | "choice";

/** One column of a table field. `options` makes it a small drop-down. */
export type GridColumn = { key: string; label: string; type?: "text" | "number" | "date" | "tel"; options?: string[] };

export type Field = {
  key: string;
  label: string;
  type: FieldType;
  options?: string[];
  placeholder?: string;
  hint?: string;
  /** Mandatory for these application kinds ("branch" | "channel"). */
  required?: Array<"branch" | "channel">;
  /** Mandatory only for these partner types. */
  requiredFor?: string[];
  /** Only shown for these partner types. */
  onlyFor?: string[];
  /** Hidden for these partner types. */
  notFor?: string[];
  /** Longest value in characters. With `upper` the value is letters and digits (PAN, GST); otherwise digits only (PIN, account no.). */
  digits?: number;
  /** Only shown for this kind. */
  kind?: "branch" | "channel";
  /**
   * For type "grid": a small table (rows × columns) like the ones on the paper forms.
   * Each cell is saved as its own flat key `<field key>_<row number>_<column key>`.
   */
  grid?: { rows: string[]; rowHeader?: string; columns: GridColumn[] };
  span?: 2;
  pattern?: RegExp;
  patternMessage?: string;
  upper?: boolean;
  readOnly?: boolean;
};

export type Section = { id: string; title: string; description?: string; fields: Field[] };

const GENDERS = ["Male", "Female", "Other", "Prefer not to say"];
const YES_NO = ["Yes", "No"];

/** The NSM / RSM Partner Application Form is used for these partner types (ZSM sits between them). */
const NSM_RSM = ["nsm", "zsm", "rsm"];
/** The Branch Sales Manager Partner Application Form. */
const BSM = ["bsm"];

/** Separator for the ticked options of a "multi" field, e.g. "Banking|Retail". */
export const MULTI_SEP = "|";
export const splitMulti = (v: unknown): string[] => String(v ?? "").split(MULTI_SEP).filter(Boolean);

/** Flat key of one table cell. */
export const gridKey = (fieldKey: string, rowIndex: number, colKey: string) => `${fieldKey}_${rowIndex + 1}_${colKey}`;

/** Every saved key a field owns (one for normal fields, one per cell for a table). */
export function flatKeys(f: Pick<Field, "key" | "grid">): string[] {
  if (!f.grid) return [f.key];
  return f.grid.rows.flatMap((_, i) => f.grid!.columns.map((c) => gridKey(f.key, i, c.key)));
}

/** Does the saved form hold anything for this field? */
export function fieldHasValue(f: Field, values: Record<string, unknown>): boolean {
  return flatKeys(f).some((k) => values[k] !== undefined && values[k] !== "" && values[k] !== false);
}

/** The rows of a table field that were actually filled in, for read-only views. */
export function filledGridRows(f: Field, values: Record<string, unknown>): Array<{ label: string; cells: string[] }> {
  if (!f.grid) return [];
  return f.grid.rows
    .map((label, i) => ({ label, cells: f.grid!.columns.map((c) => String(values[gridKey(f.key, i, c.key)] ?? "")) }))
    .filter((r) => r.cells.some(Boolean));
}

/** Text shown for a saved value in read-only views. */
export function displayValue(f: Field, v: unknown): string {
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (f.type === "multi") return splitMulti(v).join(", ");
  return String(v ?? "");
}

/** Banner text shown above the form, per partner type. */
export const FORM_INFO: Record<string, { title: string; note: string }> = {
  bsm: {
    title: "Branch Sales Manager Partner Application Form",
    note: "This form collects your basic details, business background, proposed branch, bank details and your preferred revenue-share commission. Branch setup, staffing, targets and the final commercial terms are decided by Head Office only after approval. Submitting this form does not guarantee approval or create a partnership. Do not commit expenditure, hire staff, sign a lease or present the branch as approved before written authorisation.",
  },
  nsm: {
    title: "NSM / RSM Partner Application Form",
    note: "For onboarding, verification, territory allocation and commission administration. Commission is payable only under the signed partner agreement and approved written scheme.",
  },
  zsm: {
    title: "NSM / RSM Partner Application Form",
    note: "For onboarding, verification, territory allocation and commission administration. Commission is payable only under the signed partner agreement and approved written scheme.",
  },
  rsm: {
    title: "NSM / RSM Partner Application Form",
    note: "For onboarding, verification, territory allocation and commission administration. Commission is payable only under the signed partner agreement and approved written scheme.",
  },
};

export const SECTIONS: Section[] = [
  {
    id: "personal",
    title: "1. Personal details",
    description: "As they appear on your identity document.",
    fields: [
      { key: "full_name", label: "Full name", type: "text", required: ["branch", "channel"] },
      { key: "preferred_name", label: "Preferred name (optional)", type: "text" },
      { key: "dob", label: "Date of birth (if required for eligibility)", type: "date" },
      { key: "gender", label: "Gender (optional)", type: "select", options: GENDERS },
      { key: "father_name", label: "Father's name", type: "text", kind: "branch" },
      { key: "mother_name", label: "Mother's name", type: "text", kind: "branch" },
      { key: "phone", label: "Mobile number", type: "tel", required: ["branch", "channel"],
        pattern: /^[6-9]\d{9}$/, patternMessage: "Enter a valid 10-digit Indian mobile number" },
      { key: "alternate_phone", label: "Alternate / emergency contact number", type: "tel",
        pattern: /^[6-9]\d{9}$/, patternMessage: "Enter a valid 10-digit mobile number" },
      { key: "email", label: "Email address", type: "email", required: ["branch", "channel"], readOnly: true },
      { key: "business_email", label: "Business email (optional)", type: "email" },
      { key: "address_line", label: "Current residential address", type: "textarea", required: ["branch", "channel"], span: 2 },
      { key: "state", label: "State", type: "state", required: ["branch", "channel"] },
      { key: "city", label: "City", type: "text", required: ["branch", "channel"] },
      { key: "pin_code", label: "PIN code", type: "text", required: ["branch"],
        pattern: /^[1-9]\d{5}$/, patternMessage: "Enter a valid 6-digit PIN code" },
      { key: "permanent_address", label: "Permanent address (if different)", type: "textarea", span: 2 },
      { key: "permanent_state", label: "Permanent address — state", type: "state", kind: "branch" },
      { key: "permanent_city", label: "Permanent address — city", type: "text", kind: "branch" },
      { key: "permanent_pin", label: "Permanent address — PIN code", type: "text", kind: "branch", pattern: /^[1-9]\d{5}$/, patternMessage: "Enter a valid 6-digit PIN code" },
      { key: "preferred_language", label: "Preferred language", type: "text", kind: "branch" },
      { key: "contact_time", label: "Preferred contact time", type: "text", kind: "branch" },
    ],
  },
  {
    id: "professional",
    title: "2. Occupation & experience",
    description: "Tell us about your current work and relevant experience.",
    fields: [
      { key: "current_occupation", label: "Current occupation / business", type: "text", required: ["branch", "channel"] },
      { key: "current_organisation", label: "Current organisation / firm", type: "text" },
      { key: "employment_status", label: "Current employment status", type: "select", options: ["Employed", "Self-employed", "Unemployed"], kind: "branch" },
      { key: "current_designation", label: "Current / previous designation or business type", type: "text", kind: "branch" },
      { key: "industry_type", label: "Business / industry type", type: "text", kind: "branch" },
      { key: "employer_address", label: "Current employer / business address", type: "text", kind: "branch", span: 2 },
      { key: "agency_types", label: "Existing agency / channel-partner engagement", type: "multi", options: ["Banks", "NBFCs", "Dealers", "Corporate clients", "Other"], onlyFor: NSM_RSM, span: 2 },
      { key: "agency_engagement", label: "Existing agency engagements — details (banks, NBFCs, dealers, corporates)", type: "text", kind: "branch", span: 2 },
      { key: "network_types", label: "Existing customer / professional network", type: "multi", options: ["Banking", "Finance / DSA", "Real estate", "Business owners", "Retail", "Other"], onlyFor: BSM, span: 2 },
      { key: "network_other", label: "Network — other (please specify)", type: "text", onlyFor: BSM },
      { key: "proposed_reporting_manager", label: "Proposed reporting manager", type: "text", onlyFor: NSM_RSM },
      { key: "business_name", label: "Business / firm name (if any)", type: "text", kind: "channel" },
      { key: "experience_years", label: "Total work experience (years)", type: "number", required: ["branch"] },
      { key: "financial_experience", label: "Relevant financial-services / sales experience", type: "textarea", span: 2 },
      { key: "qualification", label: "Highest qualification", type: "text" },
      { key: "course", label: "Course / specialisation", type: "text", kind: "branch" },
      { key: "institution", label: "Institution / university", type: "text", kind: "branch" },
      { key: "passing_year", label: "Year of passing", type: "number", kind: "branch" },
      { key: "languages", label: "Languages known", type: "text" },
      { key: "edu_table", label: "Education / certification details", type: "grid", onlyFor: NSM_RSM, span: 2,
        grid: { rows: ["1", "2", "3", "4"], rowHeader: "#", columns: [
          { key: "qualification", label: "Qualification" }, { key: "institution", label: "Institution" },
          { key: "year", label: "Year", type: "number" }, { key: "grade", label: "Grade / result" },
        ] } },
      { key: "other_association", label: "Currently associated with another DSA / financial institution?", type: "select", options: YES_NO },
      { key: "other_association_detail", label: "If yes — organisation and nature of association", type: "text", span: 2 },
    ],
  },
  {
    id: "territory",
    title: "3. Territory & lead plan",
    description: "Where you will work and what you expect to refer.",
    fields: [
      { key: "preferred_states", label: "Preferred state(s)", type: "text", required: ["branch"] },
      { key: "preferred_region", label: "Preferred region / zone", type: "text", kind: "branch" },
      { key: "preferred_districts", label: "Districts / cities to cover", type: "text", kind: "branch" },
      { key: "existing_territory", label: "Existing territory / network previously covered", type: "text", kind: "branch" },
      { key: "primary_segment", label: "Primary market / customer segment", type: "select", options: ["Salaried", "Self-employed", "MSME / business", "Property", "Other"], kind: "branch", notFor: BSM },
      { key: "local_segments", label: "Local market / customer segment", type: "multi", options: ["Salaried", "Self-employed", "MSME / business", "Property", "Other"], onlyFor: BSM, span: 2 },
      { key: "existing_covered_states", label: "Existing covered state(s)", type: "text", onlyFor: NSM_RSM },
      { key: "existing_covered_region", label: "Existing covered region / zone", type: "text", onlyFor: NSM_RSM },
      { key: "existing_covered_districts", label: "Existing districts / cities covered", type: "text", onlyFor: NSM_RSM, span: 2 },
      { key: "areas_known", label: "Areas and markets you know well", type: "text", kind: "branch", span: 2 },
      { key: "expected_monthly_business", label: "Expected monthly business / leads", type: "text", kind: "branch" },
      { key: "existing_relationships", label: "Existing bank / DSA / dealer relationships", type: "text", kind: "branch", span: 2 },
      { key: "branch_city", label: "Proposed branch city / town", type: "text", onlyFor: ["bsm"], requiredFor: ["bsm"] },
      { key: "branch_state", label: "Proposed branch state", type: "state", onlyFor: ["bsm"], requiredFor: ["bsm"] },
      { key: "branch_locality", label: "Preferred locality / market area", type: "text", onlyFor: ["bsm"] },
      { key: "branch_district", label: "Branch district", type: "text", onlyFor: ["bsm"] },
      { key: "branch_pin", label: "Branch PIN code", type: "text", onlyFor: ["bsm"], pattern: /^[1-9]\d{5}$/, patternMessage: "Enter a valid 6-digit PIN code" },
      { key: "branch_address", label: "Proposed branch address (if identified)", type: "text", onlyFor: ["bsm"], span: 2 },
      { key: "branch_start_date", label: "Expected date to start", type: "date", onlyFor: ["bsm"] },
      { key: "branch_service_area", label: "Proposed service area", type: "text", onlyFor: ["bsm"] },
      { key: "location_reason", label: "Why this location, and the local opportunity", type: "textarea", onlyFor: ["bsm"], span: 2 },
      { key: "premises_status", label: "Premises status", type: "select", onlyFor: ["bsm"], options: ["Own", "Rented", "To be identified after approval", "Other"] },
      { key: "premises_other", label: "Premises — other (please specify)", type: "text", onlyFor: BSM },
      { key: "local_opportunity", label: "Brief local market opportunity (optional)", type: "textarea", onlyFor: BSM, span: 2 },
      { key: "service_area", label: "Service area", type: "text", required: ["channel"], kind: "channel" },
      { key: "expected_monthly_leads", label: "Expected monthly lead referrals", type: "number", required: ["channel"], kind: "channel" },
      { key: "travel_availability", label: "Travel availability", type: "select", options: ["Yes", "No", "Limited"], kind: "branch" },
      { key: "business_plan", label: "Business plan", type: "textarea", required: ["branch"], kind: "branch", span: 2,
        hint: "How will you build the network, and what volume do you expect?" },
      { key: "referral_source", label: "Referral source / professional network", type: "text", kind: "channel", span: 2 },
      { key: "referred_by", label: "Referred by (name or Partner ID, if any)", type: "text" },
    ],
  },
  {
    id: "references",
    title: "4. References",
    description: "People who can vouch for you. They may be contacted for verification.",
    fields: [
      { key: "ref1_name", label: "Reference 1 — name", type: "text" },
      { key: "ref1_relation", label: "Relationship / designation", type: "text" },
      { key: "ref1_phone", label: "Mobile number", type: "tel", pattern: /^[6-9]\d{9}$/, patternMessage: "Enter a valid 10-digit mobile number" },
      { key: "ref1_org", label: "Company / business", type: "text" },
      { key: "ref1_may_contact", label: "May we contact reference 1?", type: "select", options: YES_NO },
      { key: "ref2_name", label: "Reference 2 — name", type: "text" },
      { key: "ref2_relation", label: "Relationship / designation", type: "text" },
      { key: "ref2_phone", label: "Mobile number", type: "tel", pattern: /^[6-9]\d{9}$/, patternMessage: "Enter a valid 10-digit mobile number" },
      { key: "ref2_org", label: "Company / business", type: "text" },
      { key: "ref2_may_contact", label: "May we contact reference 2?", type: "select", options: YES_NO },
      { key: "ref3_name", label: "Reference details — full name", type: "text", onlyFor: BSM },
      { key: "ref3_designation", label: "Designation / occupation", type: "text", onlyFor: BSM },
      { key: "ref3_company", label: "Company / business name", type: "text", onlyFor: BSM },
      { key: "ref3_relation", label: "Relationship with applicant", type: "text", onlyFor: BSM },
      { key: "ref3_phone", label: "Mobile number", type: "tel", onlyFor: BSM, pattern: /^[6-9]\d{9}$/, patternMessage: "Enter a valid 10-digit mobile number" },
      { key: "ref3_alt_phone", label: "Alternative contact number (optional)", type: "tel", onlyFor: BSM, pattern: /^[6-9]\d{9}$/, patternMessage: "Enter a valid 10-digit mobile number" },
      { key: "ref3_city", label: "City / state", type: "text", onlyFor: BSM },
    ],
  },
  {
    id: "bank",
    title: "5. Bank & payout details",
    description:
      "Needed only for commission payouts. Never write PINs, CVV, OTPs or internet-banking passwords.",
    fields: [
      { key: "account_holder", label: "Account holder name", type: "text" },
      { key: "bank_name", label: "Bank name", type: "text" },
      { key: "account_number", label: "Account number", type: "text" },
      { key: "ifsc", label: "IFSC code", type: "text", upper: true,
        pattern: /^[A-Z]{4}0[A-Z0-9]{6}$/, patternMessage: "Enter a valid IFSC (e.g. HDFC0001234)" },
      { key: "bank_branch", label: "Bank branch name", type: "text" },
      { key: "bank_branch_address", label: "Bank branch address", type: "text" },
      { key: "upi_id", label: "UPI ID (if Finance allows it)", type: "text" },
      { key: "account_type", label: "Account type", type: "select", options: ["Savings", "Current", "Other"] },
      { key: "bank_proof_status", label: "Cancelled cheque / bank proof", type: "select", options: ["Attached (upload below)", "To be provided if requested"] },
      { key: "pan", label: "PAN (where legally required for tax reporting)", type: "text", upper: true,
        pattern: /^[A-Z]{5}\d{4}[A-Z]$/, patternMessage: "Enter a valid PAN (e.g. ABCDE1234F)" },
    ],
  },
  {
    id: "commission",
    title: "6. Commission preference",
    description:
      "For discussion only. The final rate, basis and conditions come from Borofirst's approved commission plan and the signed agreement.",
    fields: [
      { key: "proposed_commission_pct", label: "Preferred commission (% of eligible revenue) — non-binding", type: "number" },
      { key: "commission_model", label: "Preferred commission model (non-binding)", type: "select", options: ["% of eligible revenue", "Slab-based", "Other"] },
      { key: "calculation_basis", label: "Calculation basis, e.g. disbursed / realised revenue (non-binding)", type: "text" },
      { key: "payment_frequency", label: "Preferred payment frequency (non-binding)", type: "select", options: ["Monthly", "Quarterly", "As per Head Office policy"] },
      { key: "commission_notes", label: "Notes", type: "textarea", span: 2 },
      { key: "commission_ack", label: "I understand no commission is approved by this application and that any rate comes only from Borofirst's approved plan.", type: "checkbox", span: 2 },
    ],
  },
  {
    id: "declaration",
    title: "7. Declaration & consent",
    fields: [
      { key: "declaration_accepted", type: "checkbox", span: 2, required: ["branch", "channel"],
        label:
          "I declare that the information provided is true and complete. I understand that submitting this form does not guarantee approval, appointment, business allocation or payment of commission, and that my scope, authority and terms will be governed by a separate written agreement approved by Borofirst. I will not make unauthorised promises, collect money, misrepresent products, or share confidential/customer information except as authorised and lawful." },
      { key: "consent_verification", type: "checkbox", span: 2, required: ["branch", "channel"],
        label:
          "I authorise Borofirst to verify the information and documents provided (including identity, references, credit-bureau and background checks as applicable and lawful) for partner onboarding, compliance, communication and commission administration." },
    ],
  },
];

export function fieldApplies(f: Field, kind: "branch" | "channel", partnerType: string): boolean {
  if (f.kind && f.kind !== kind) return false;
  if (f.onlyFor && !f.onlyFor.includes(partnerType)) return false;
  if (f.notFor?.includes(partnerType)) return false;
  return true;
}

export function fieldRequired(f: Field, kind: "branch" | "channel", partnerType: string): boolean {
  if (!fieldApplies(f, kind, partnerType)) return false;
  if (f.requiredFor?.includes(partnerType)) return true;
  return !!f.required?.includes(kind);
}

export type FormValues = Record<string, string | boolean | undefined>;

/** Client-side validation: returns key → message. Empty object = valid. */
export function validate(
  values: FormValues, kind: "branch" | "channel", partnerType: string,
): Record<string, string> {
  const errs: Record<string, string> = {};
  for (const s of SECTIONS) {
    for (const f of s.fields) {
      if (!fieldApplies(f, kind, partnerType)) continue;
      if (f.grid) {
        f.grid.rows.forEach((_, i) => f.grid!.columns.forEach((c) => {
          const cv = values[gridKey(f.key, i, c.key)];
          if (c.type === "tel" && typeof cv === "string" && cv && !/^[6-9]\d{9}$/.test(cv)) errs[gridKey(f.key, i, c.key)] = "Enter a valid 10-digit mobile number";
        }));
        continue;
      }
      const v = values[f.key];
      const empty = v === undefined || v === "" || v === false;
      if (fieldRequired(f, kind, partnerType) && empty) {
        errs[f.key] = f.type === "checkbox" ? "This confirmation is required" : "Required";
        continue;
      }
      if (!empty && f.pattern && typeof v === "string" && !f.pattern.test(f.upper ? v.toUpperCase() : v)) {
        errs[f.key] = f.patternMessage ?? "Invalid value";
      }
    }
  }
  return errs;
}
