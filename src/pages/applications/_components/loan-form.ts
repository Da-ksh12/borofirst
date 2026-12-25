/**
 * The BOROFIRST "Loan Application Form" as data.
 *
 * One list of sections and fields drives everything that shows the form: the
 * step-by-step New Application screen, the review page, the saved form on the
 * application, and the printable copy. The sections and their order follow the
 * paper form:
 *
 *   1 Personal details · 2 Address & contact · 3 Employment / business ·
 *   4 Investments, assets & existing liabilities · 5 Bank account ·
 *   6 Loan requirement & property · 7 Co-applicant & references ·
 *   8 Documents checklist · 9 Declaration (and the office-use block)
 *
 * Aadhaar: only the last four digits are ever kept (see 0098).
 */
import type { Field } from "@/pages/onboarding/application/fields.ts";

export type Values = Record<string, string | boolean | undefined>;

/** A field of the loan form. `req` = mandatory, `showWhen` = only asked when it returns true. */
export type LoanField = Field & { req?: boolean; showWhen?: (v: Values) => boolean };

export type LoanSection = { title: string; note?: string; fields: LoanField[] };

export type LoanStep = {
  id: string;
  /** Short name in the step bar. */
  label: string;
  /** One line under the step title. */
  intro: string;
  sections: LoanSection[];
};

const YN = ["Yes", "No"];
const MOBILE = /^[6-9]\d{9}$/;
const PAN = /^[A-Z]{5}\d{4}[A-Z]$/;
const PIN = /^[1-9]\d{5}$/;

const isSalaried = (v: Values) => !v.occupation_type || v.occupation_type === "Salaried" || v.occupation_type === "Other";
const isSelfEmployed = (v: Values) => !v.occupation_type || ["Self-employed", "Business", "Professional", "Other"].includes(String(v.occupation_type));

export const OCCUPATIONS = ["Salaried", "Self-employed", "Business", "Professional", "Other"];

export const LOAN_STEPS: LoanStep[] = [
  {
    id: "applicant", label: "Applicant", intro: "Who is applying? Names and numbers exactly as on the PAN card.",
    sections: [{
      title: "1. Personal details",
      fields: [
        { key: "full_name", label: "Full name (as per PAN)", type: "text", req: true, span: 2 },
        { key: "father_spouse_name", label: "Father's / spouse's name", type: "text" },
        { key: "mother_maiden_name", label: "Mother's maiden name", type: "text" },
        { key: "dob", label: "Date of birth", type: "date", req: true },
        { key: "gender", label: "Gender", type: "choice", options: ["Male", "Female", "Other"] },
        { key: "marital_status", label: "Marital status", type: "choice", options: ["Single", "Married", "Other"] },
        { key: "residency_status", label: "Status", type: "choice", options: ["Resident", "NRI", "PIO"] },
        { key: "category", label: "Category", type: "choice", options: ["General", "OBC", "SC", "ST", "Other"], span: 2 },
        { key: "community", label: "Community", type: "choice", options: ["Hindu", "Muslim", "Sikh", "Christian", "Jain", "Buddhist", "Other"], span: 2 },
        { key: "nationality", label: "Nationality / resident status", type: "text" },
        { key: "pan", label: "PAN number", type: "text", req: true, upper: true, digits: 10, pattern: PAN, patternMessage: "PAN looks like ABCDE1234F" },
        { key: "aadhaar", label: "Aadhaar number", type: "text", digits: 12, hint: "Only the last 4 digits are kept — the full number is never stored.",
          pattern: /^\d{12}$/, patternMessage: "Aadhaar has 12 digits" },
        { key: "voter_id", label: "Voter ID card", type: "text", upper: true },
        { key: "other_id_type", label: "Other ID — type", type: "text" },
        { key: "other_id_no", label: "Other ID — number", type: "text" },
        { key: "education", label: "Education", type: "choice", options: ["School", "Graduate", "PG", "Other"], span: 2 },
        { key: "dependants_adults", label: "Dependants — adults", type: "number", digits: 2 },
        { key: "dependants_children", label: "Dependants — children", type: "number", digits: 2 },
      ],
    }],
  },
  {
    id: "address", label: "Address", intro: "Where the applicant lives, and how to reach them.",
    sections: [{
      title: "2. Address & contact details",
      fields: [
        { key: "residence_ownership", label: "Residence ownership", type: "choice", options: ["Self-owned", "Rented", "Parental", "Company"], span: 2 },
        { key: "locality", label: "Locality / landmark", type: "text", req: true, span: 2 },
        { key: "city_district", label: "City / district", type: "text", req: true },
        { key: "state", label: "State", type: "state", req: true },
        { key: "pincode", label: "PIN code", type: "text", req: true, digits: 6, pattern: PIN, patternMessage: "PIN code has 6 digits" },
        { key: "country", label: "Country", type: "text" },
        { key: "address_type", label: "Address type", type: "choice", options: ["Rural", "Semi-urban", "Urban", "Metro"], span: 2 },
        { key: "monthly_rent", label: "Monthly rent (₹)", type: "number", showWhen: (v) => v.residence_ownership === "Rented" },
        { key: "permanent_address", label: "Permanent address (if different)", type: "textarea", span: 2 },
        { key: "permanent_city", label: "Permanent address — city", type: "text" },
        { key: "permanent_state", label: "Permanent address — state", type: "state" },
        { key: "permanent_pin", label: "Permanent address — PIN", type: "text", digits: 6, pattern: PIN, patternMessage: "PIN code has 6 digits" },
        { key: "mobile", label: "Mobile number", type: "tel", req: true, pattern: MOBILE, patternMessage: "Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9" },
        { key: "email", label: "Email address", type: "email", hint: "The customer's portal invitation goes here." },
      ],
    }],
  },
  {
    id: "work", label: "Work & income", intro: "How the applicant earns. Banks use this to decide who will lend.",
    sections: [{
      title: "3. Employment / business details",
      fields: [
        { key: "occupation_type", label: "Occupation type", type: "choice", options: OCCUPATIONS, req: true, span: 2 },
        { key: "employer_name", label: "Employer / business name", type: "text" },
        { key: "designation", label: "Designation / nature of work", type: "text" },
        { key: "employer_address", label: "Employer / business address", type: "textarea", span: 2 },
        { key: "sector", label: "Sector / business size", type: "choice", options: ["Govt", "Private", "PSU", "Small", "Medium", "Large"], span: 2 },
        { key: "work_since_years", label: "Work / business since — years", type: "number", digits: 2 },
        { key: "work_since_months", label: "Work / business since — months", type: "number", digits: 2 },
        { key: "gst_number", label: "GST number (if available)", type: "text", upper: true, digits: 15, pattern: /^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]{3}$/, patternMessage: "GST number has 15 characters" },
        { key: "official_contact", label: "Official email / work phone", type: "text" },
        { key: "exp_years", label: "Total work experience — years", type: "number", digits: 2 },
        { key: "exp_months", label: "Total work experience — months", type: "number", digits: 2 },
        { key: "gross_income", label: "Monthly gross income (₹)", type: "number" },
        { key: "net_income", label: "Monthly net / take-home income (₹)", type: "number", req: true, hint: "Approximate is fine." },
        { key: "other_income", label: "Other monthly income (₹)", type: "number" },
        { key: "other_income_source", label: "Other income — source", type: "text" },
      ],
    }],
  },
  {
    id: "assets", label: "Assets & loans", intro: "What the applicant owns and already owes. This feeds the repayment check (FOIR).",
    sections: [{
      title: "4. Investments, assets & existing liabilities (loans)",
      fields: [
        { key: "property_owned", label: "Residential / commercial property", type: "choice", options: YN },
        { key: "property_asset_value", label: "Property value (₹)", type: "number", showWhen: (v) => v.property_owned === "Yes" },
        { key: "land_owned", label: "Land / other real estate", type: "choice", options: YN },
        { key: "land_value", label: "Land value (₹)", type: "number", showWhen: (v) => v.land_owned === "Yes" },
        { key: "savings_type", label: "Bank savings — type", type: "text" },
        { key: "savings_value", label: "Bank savings — value (₹)", type: "number" },
        { key: "pf_balance", label: "PF / PPF balance (₹)", type: "number" },
        { key: "other_assets", label: "Other assets / investments", type: "text" },
        { key: "loan1_type", label: "Existing loan 1 — loan type", type: "text" },
        { key: "loan1_outstanding", label: "Existing loan 1 — outstanding (₹)", type: "number" },
        { key: "loan1_emi", label: "Existing loan 1 — EMI (₹)", type: "number" },
        { key: "loan2_lender", label: "Existing loan 2 — lender / type", type: "text" },
        { key: "loan2_outstanding", label: "Existing loan 2 — outstanding (₹)", type: "number" },
        { key: "loan2_emi", label: "Existing loan 2 — EMI (₹)", type: "number" },
        { key: "cc_count", label: "Credit cards / other dues — number", type: "number", digits: 2 },
        { key: "cc_dues", label: "Credit cards / other dues — amount (₹)", type: "number" },
        { key: "cc_emi", label: "Credit cards / other dues — EMI (₹)", type: "number" },
        { key: "overdue", label: "Overdue / settlement / default", type: "choice", options: YN },
        { key: "overdue_details", label: "Overdue — details", type: "text", showWhen: (v) => v.overdue === "Yes", span: 2 },
      ],
    }],
  },
  {
    id: "bank", label: "Bank account", intro: "The account the applicant uses. Never write a PIN, OTP or password.",
    sections: [{
      title: "5. Bank account details",
      fields: [
        { key: "bank_holder", label: "Account holder name", type: "text" },
        { key: "bank_name", label: "Bank name", type: "text" },
        { key: "bank_branch_city", label: "Branch & city", type: "text" },
        { key: "bank_account_type", label: "Account type", type: "choice", options: ["Savings", "Current", "Salary", "Other"], span: 2 },
        { key: "bank_account_no", label: "Account number", type: "text", digits: 18 },
        { key: "bank_ifsc", label: "IFSC code", type: "text", upper: true, pattern: /^[A-Z]{4}0[A-Z0-9]{6}$/, patternMessage: "IFSC looks like HDFC0001234" },
        { key: "bank_micr", label: "MICR code", type: "text", digits: 9, pattern: /^\d{9}$/, patternMessage: "MICR has 9 digits" },
        { key: "credits_in", label: "Salary / business credits in", type: "choice", options: ["This account", "Other account"] },
      ],
    }],
  },
  {
    // The product, bank and amount pickers are drawn by the screen itself (they read live lists); these are the rest.
    id: "loan", label: "Loan", intro: "What loan does the applicant want?",
    sections: [{
      title: "6. Loan requirement & property / asset details",
      fields: [
        { key: "loan_amount", label: "Loan amount requested (₹)", type: "number", req: true },
        { key: "tenure_years", label: "Preferred tenure — years", type: "number", digits: 2 },
        { key: "tenure_months", label: "Preferred tenure — months", type: "number", digits: 2 },
        { key: "preferred_emi", label: "Preferred EMI, if any (₹)", type: "number" },
        { key: "loan_purpose", label: "Purpose of loan", type: "textarea", span: 2 },
        { key: "repayment_source", label: "Repayment source", type: "multi", options: ["Salary", "Business income", "Rental", "Other"], span: 2 },
        { key: "repayment_other", label: "Repayment source — other", type: "text", showWhen: (v) => String(v.repayment_source ?? "").includes("Other") },
        { key: "own_contribution", label: "Own contribution / margin (₹)", type: "number" },
        { key: "contribution_source", label: "Own contribution — source", type: "text" },
        { key: "target_property_value", label: "Property value being bought / mortgaged (₹)", type: "number", hint: "For home loans and loans against property." },
        { key: "property_location", label: "Property / preferred location", type: "text" },
      ],
    }],
  },
  {
    id: "people", label: "Co-applicant & references", intro: "A co-applicant if there is one, and two references who do not live with the applicant.",
    sections: [
      {
        title: "Co-applicant",
        fields: [
          { key: "has_coapplicant", label: "Is there a co-applicant?", type: "choice", options: ["No", "Yes"], span: 2 },
          { key: "co_relationship", label: "Relationship to applicant", type: "text", req: true, showWhen: (v) => v.has_coapplicant === "Yes" },
          { key: "co_name", label: "Full name (as per PAN)", type: "text", req: true, showWhen: (v) => v.has_coapplicant === "Yes" },
          { key: "co_father_spouse", label: "Father's / spouse's name", type: "text", showWhen: (v) => v.has_coapplicant === "Yes" },
          { key: "co_dob", label: "Date of birth", type: "date", showWhen: (v) => v.has_coapplicant === "Yes" },
          { key: "co_gender", label: "Gender", type: "choice", options: ["Male", "Female", "Other"], showWhen: (v) => v.has_coapplicant === "Yes" },
          { key: "co_marital", label: "Marital status", type: "choice", options: ["Single", "Married", "Other"], showWhen: (v) => v.has_coapplicant === "Yes" },
          { key: "co_pan", label: "PAN number", type: "text", upper: true, digits: 10, pattern: PAN, patternMessage: "PAN looks like ABCDE1234F", showWhen: (v) => v.has_coapplicant === "Yes" },
          { key: "co_mobile", label: "Mobile number", type: "tel", req: true, pattern: MOBILE, patternMessage: "Enter a 10-digit Indian mobile number", showWhen: (v) => v.has_coapplicant === "Yes" },
          { key: "co_email", label: "Email address", type: "email", showWhen: (v) => v.has_coapplicant === "Yes" },
          { key: "co_occupation", label: "Occupation type", type: "choice", options: OCCUPATIONS, span: 2, showWhen: (v) => v.has_coapplicant === "Yes" },
          { key: "co_employer", label: "Employer / business name", type: "text", showWhen: (v) => v.has_coapplicant === "Yes" },
          { key: "co_net_income", label: "Monthly net income (₹)", type: "number", showWhen: (v) => v.has_coapplicant === "Yes" },
          { key: "co_address", label: "Address", type: "textarea", span: 2, showWhen: (v) => v.has_coapplicant === "Yes" },
          { key: "co_city", label: "City", type: "text", showWhen: (v) => v.has_coapplicant === "Yes" },
          { key: "co_state", label: "State", type: "state", showWhen: (v) => v.has_coapplicant === "Yes" },
          { key: "co_pin", label: "PIN code", type: "text", digits: 6, pattern: PIN, patternMessage: "PIN code has 6 digits", showWhen: (v) => v.has_coapplicant === "Yes" },
        ],
      },
      {
        title: "7. Reference details (preferably not residing with the applicant)",
        fields: [
          { key: "ref1_name", label: "Reference 1 — full name", type: "text" },
          { key: "ref1_relationship", label: "Reference 1 — relationship", type: "text" },
          { key: "ref1_mobile", label: "Reference 1 — mobile number", type: "tel", pattern: MOBILE, patternMessage: "Enter a 10-digit mobile number" },
          { key: "ref1_city", label: "Reference 1 — city / locality", type: "text" },
          { key: "ref2_name", label: "Reference 2 — full name", type: "text" },
          { key: "ref2_relationship", label: "Reference 2 — relationship", type: "text" },
          { key: "ref2_mobile", label: "Reference 2 — mobile number", type: "tel", pattern: MOBILE, patternMessage: "Enter a 10-digit mobile number" },
          { key: "ref2_city", label: "Reference 2 — city / locality", type: "text" },
        ],
      },
    ],
  },
  {
    id: "documents", label: "Documents", intro: "Tick what is already in hand, and attach the files below if you have them — they are saved on the application when you create it.",
    sections: [{
      title: "8. Documents checklist",
      fields: [
        { key: "doc_identity", label: "Identity / KYC", type: "multi", options: ["PAN", "Aadhaar / approved OVD", "Other ID", "Photograph (if required)"], span: 2 },
        { key: "doc_address", label: "Address proof", type: "multi", options: ["Utility bill", "Passport / DL / Voter ID", "Rent agreement", "Other"], span: 2 },
        { key: "doc_salaried", label: "Salaried income proof", type: "multi", options: ["Salary slips", "Form 16 / ITR", "Bank statements", "Employment proof"], span: 2, showWhen: isSalaried },
        { key: "doc_selfemp", label: "Self-employed income proof", type: "multi", options: ["ITR", "Financial statements", "GST / business proof", "Bank statements"], span: 2, showWhen: isSelfEmployed },
        { key: "doc_loans", label: "Existing loans / assets", type: "multi", options: ["Loan statements", "Repayment track", "Investment / asset proof"], span: 2 },
        { key: "doc_property", label: "Property / vehicle (if applicable)", type: "multi", options: ["Title / sale papers", "Agreement / quotation", "Tax / registration documents"], span: 2 },
        { key: "doc_other", label: "Other documents", type: "text", span: 2 },
      ],
    }],
  },
  {
    // Source, branch, owner, priority and the sourcing partner are drawn by the screen (live lists); the declaration is here.
    id: "routing", label: "Routing & declaration", intro: "Where this file came from, who handles it, and the applicant's declaration.",
    sections: [
      {
        title: "9. Applicant & co-applicant declaration",
        note: "We declare that the information in this application and its attachments is true, complete and accurate to the best of our knowledge. Submission of this form does not guarantee approval or sanction. The final decision, terms, pricing, eligibility, documentation and disbursement are subject to the selected lender's policies, verification and applicable law. We authorise BOROFIRST, acting in its stated capacity as a loan sourcing / DSA channel where applicable, to collect and transmit information and documents voluntarily provided by us to the lender(s) selected by us or to which we have consented, for evaluating and processing this loan enquiry. Credit bureau access, KYC verification, communication and data processing will be subject to the lender's applicable notices, our specific consent where required, and applicable law. We confirm that no person has promised guaranteed approval, a guaranteed interest rate or disbursement. We will inform the lender of any material change in income, employment, address or liabilities during processing.",
        fields: [
          { key: "declaration_accepted", label: "We have read and understood this declaration.", type: "checkbox", req: true, span: 2 },
          { key: "signature_name", label: "Signature — type the applicant's full name", type: "text", req: true },
          { key: "place", label: "Place", type: "text", req: true },
          { key: "decl_date", label: "Date", type: "date", req: true },
        ],
      },
      {
        title: "For BOROFIRST / sourcing partner use only",
        fields: [
          { key: "docs_received", label: "Documents received", type: "choice", options: ["Complete", "Pending"] },
          { key: "docs_pending_note", label: "Pending — which documents", type: "text", showWhen: (v) => v.docs_received === "Pending" },
          { key: "initial_remarks", label: "Initial remarks", type: "textarea", span: 2 },
        ],
      },
    ],
  },
];

/** The sections drawn by custom controls on the Loan and Routing steps, shown in review and print as plain rows. */
export const CUSTOM_ROWS: Array<{ key: string; label: string; step: string }> = [
  { key: "product_name", label: "Loan product", step: "loan" },
  { key: "lender_name", label: "Preferred bank", step: "loan" },
  { key: "source_name", label: "Source", step: "routing" },
  { key: "branch_name", label: "Branch / location", step: "routing" },
  { key: "rm_name", label: "Handled by (RM)", step: "routing" },
  { key: "priority_label", label: "Priority", step: "routing" },
  { key: "partner_name", label: "Sourcing partner / DSA", step: "routing" },
];

export const fieldVisible = (f: LoanField, v: Values) => !f.showWhen || f.showWhen(v);

/** Validation for one step of the data-driven fields. Returns key → message. */
export function validateFields(step: LoanStep, v: Values): Record<string, string> {
  const e: Record<string, string> = {};
  for (const s of step.sections) {
    for (const f of s.fields) {
      if (!fieldVisible(f, v)) continue;
      const raw = v[f.key];
      const empty = raw === undefined || raw === "" || raw === false;
      if (f.req && empty) { e[f.key] = f.type === "checkbox" ? "Please tick to confirm" : "Required"; continue; }
      if (!empty && f.pattern && typeof raw === "string" && !f.pattern.test(f.upper ? raw.toUpperCase() : raw)) e[f.key] = f.patternMessage ?? "Invalid value";
    }
  }
  if (step.id === "applicant" && v.dob && !e.dob) {
    const d = new Date(String(v.dob));
    const age = (Date.now() - d.getTime()) / (365.25 * 24 * 3600 * 1000);
    if (Number.isNaN(d.getTime()) || d.getTime() > Date.now()) e.dob = "Date of birth cannot be in the future";
    else if (age < 18) e.dob = "The applicant must be at least 18 years old";
    else if (age > 100) e.dob = "Check the date of birth";
  }
  if (step.id === "work") {
    const g = Number(v.gross_income), n = Number(v.net_income);
    if (v.gross_income && v.net_income && n > g) e.net_income = "Net income cannot be more than gross income";
    if (!(n > 0) && (!e.net_income || e.net_income === "Required")) e.net_income = "Enter the monthly net income (approximate is fine)";
  }
  if (step.id === "loan" && !(Number(v.loan_amount) > 0) && (!e.loan_amount || e.loan_amount === "Required")) e.loan_amount = "Enter the loan amount the applicant wants";
  if (step.id === "people" && v.has_coapplicant === "Yes" && v.co_pan && v.pan && String(v.co_pan).toUpperCase() === String(v.pan).toUpperCase()) {
    e.co_pan = "The co-applicant has the same PAN as the applicant";
  }
  return e;
}

/** Text shown for a saved value (review, saved form, print). */
export function showValue(f: Field, v: unknown): string {
  if (v === undefined || v === null || v === "" || v === false) return "";
  if (v === true) return "Yes";
  if (f.type === "multi") return String(v).split("|").filter(Boolean).join(", ");
  if (f.type === "number" && /₹/.test(f.label) && Number(v) >= 0) return `₹${Number(v).toLocaleString("en-IN")}`;
  if (f.type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(String(v))) return new Date(String(v)).toLocaleDateString("en-IN", { dateStyle: "medium" });
  return String(v);
}

export const initialValues = (): Values => ({
  nationality: "Indian", country: "India", has_coapplicant: "No",
  decl_date: new Date().toISOString().slice(0, 10),
});
