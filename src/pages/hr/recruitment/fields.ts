/**
 * Employee application form — fields from the "Employee Application & Personal
 * Information Form". Fields flagged `sensitive` (bank, family, insurance
 * nominee) are saved to a separate table readable by HR and Head Office only.
 */
import { flatKeys, type Field } from "@/pages/onboarding/application/fields.ts";

export type HrField = Field & { sensitive?: boolean };
/** `legacy`: kept only so answers typed on the earlier, shorter form are still shown (never asked again). */
export type HrSection = { id: string; title: string; description?: string; fields: HrField[]; sensitive?: boolean; legacy?: boolean };

const YN = ["Yes", "No"];

export const EMPLOYEE_SECTIONS: HrSection[] = [
  {
    id: "position", title: "Position & application details",
    description: "Branch, role and reporting line this application is for. Branch and position are filled from the vacancy.",
    fields: [
      { key: "branch_location", label: "Branch / location", type: "text" },
      { key: "branch_city", label: "City of branch", type: "text" },
      { key: "position_applied", label: "Position applied for", type: "text" },
      { key: "application_date", label: "Application date", type: "date" },
      { key: "function_area", label: "Function / department", type: "text" },
      { key: "reporting_manager", label: "Reporting manager", type: "text" },
      { key: "expected_joining", label: "Joining date (if selected)", type: "date" },
      { key: "grade", label: "Grade (HR use)", type: "text" },
    ],
  },
  {
    id: "personal", title: "Personal details",
    fields: [
      { key: "preferred_name", label: "Preferred name (optional)", type: "text" },
      { key: "dob", label: "Date of birth", type: "date" },
      { key: "gender", label: "Gender (optional)", type: "select", options: ["Male", "Female", "Other", "Prefer not to say"] },
      { key: "father_name", label: "Father's name", type: "text" },
      { key: "mother_name", label: "Mother's name", type: "text" },
      { key: "nationality", label: "Nationality", type: "text" },
      { key: "marital_status", label: "Marital status", type: "select", options: ["Married", "Unmarried"] },
      { key: "spouse_name", label: "Spouse name (if married)", type: "text" },
    ],
  },
  {
    id: "contact", title: "Contact details",
    fields: [
      { key: "alternate_phone", label: "Alternate number", type: "tel", pattern: /^[6-9]\d{9}$/, patternMessage: "Enter a valid 10-digit mobile number" },
      { key: "emergency_phone", label: "Emergency contact number", type: "tel", pattern: /^[6-9]\d{9}$/, patternMessage: "Enter a valid 10-digit mobile number" },
      { key: "emergency_person", label: "Emergency contact person & relationship", type: "text", span: 2 },
      { key: "contact_permission", label: "Contact permission (calls / WhatsApp / email)", type: "text" },
    ],
  },
  {
    id: "address", title: "Address",
    fields: [
      { key: "current_address", label: "Current address", type: "textarea", span: 2 },
      { key: "current_city", label: "City", type: "text" },
      { key: "current_state", label: "State", type: "state" },
      { key: "current_pin", label: "PIN code", type: "text", pattern: /^[1-9]\d{5}$/, patternMessage: "Enter a valid 6-digit PIN code" },
      { key: "permanent_address", label: "Permanent address (if different)", type: "textarea", span: 2 },
      { key: "permanent_city", label: "Permanent address — city", type: "text" },
      { key: "permanent_state", label: "Permanent address — state", type: "state" },
      { key: "permanent_pin", label: "Permanent address — PIN code", type: "text", pattern: /^[1-9]\d{5}$/, patternMessage: "Enter a valid 6-digit PIN code" },
    ],
  },
  {
    id: "education", title: "Educational qualifications",
    fields: [
      { key: "edu_table", label: "Qualifications", type: "grid", span: 2,
        grid: { rows: ["10th", "12th / Diploma", "Graduation", "Post-graduation", "Other certification / document"], rowHeader: "Qualification", columns: [
          { key: "institution", label: "Board / university / institution" }, { key: "course", label: "Course / specialisation" },
          { key: "year", label: "Year", type: "number" },
        ] } },
    ],
  },
  {
    id: "experience", title: "Previous employment & skills",
    fields: [
      { key: "prev_jobs", label: "Previous employment / experience", type: "grid", span: 2,
        grid: { rows: ["1", "2"], rowHeader: "#", columns: [
          { key: "employer", label: "Employer / company name" }, { key: "title", label: "Job title" }, { key: "dates", label: "Employment dates" },
        ] } },
      { key: "prev_leaving_reason", label: "Reason for leaving previous employment", type: "text", span: 2 },
      { key: "prev_skills", label: "Relevant skills and software used", type: "textarea", span: 2 },
      { key: "total_experience", label: "Total experience (years)", type: "number" },
      { key: "domain_experience", label: "Job-domain experience (years)", type: "number" },
      { key: "tools", label: "Tools used (Excel, Word, CRM …)", type: "text" },
      { key: "languages", label: "Languages known", type: "text" },
    ],
  },
  {
    id: "prev_ref", title: "Previous employer / reference",
    description: "Only contacted with the candidate's permission.",
    fields: [
      { key: "pe_company", label: "Company name", type: "text" },
      { key: "pe_location", label: "Company location", type: "text" },
      { key: "pe_contact", label: "Reporting manager / HR contact", type: "text" },
      { key: "pe_designation", label: "Designation", type: "text" },
      { key: "pe_email", label: "Official email", type: "email" },
      { key: "pe_phone", label: "Contact number", type: "tel", pattern: /^[6-9]\d{9}$/, patternMessage: "Enter a valid 10-digit mobile number" },
      { key: "pe_may_contact", label: "May Borofirst contact this employer for verification?", type: "select", options: YN },
      { key: "pe_contact_time", label: "Preferred contact time", type: "text" },
      { key: "pe_restrictions", label: "Reason / restrictions regarding contact", type: "text", span: 2 },
    ],
  },
  {
    id: "employee_ref", title: "Employee reference details",
    description: "One person who knows the candidate.",
    fields: [
      { key: "ref_name", label: "Full name of reference", type: "text" },
      { key: "ref_designation", label: "Designation / occupation", type: "text" },
      { key: "ref_relationship", label: "Relationship with employee", type: "text" },
      { key: "ref_company", label: "Company / organisation", type: "text" },
      { key: "ref_phone", label: "Contact number", type: "tel", pattern: /^[6-9]\d{9}$/, patternMessage: "Enter a valid 10-digit mobile number" },
      { key: "ref_email", label: "Email address", type: "email" },
    ],
  },
  {
    id: "docs_info", title: "Identity / address proof",
    fields: [
      { key: "id_proof_specify", label: "Identity / address proof submitted (specify which)", type: "text", span: 2 },
    ],
  },
  {
    id: "bank", title: "Banking details", sensitive: true,
    description: "For salary / authorised commission payments. Visible only to HR and Head Office.",
    fields: [
      { key: "bank_holder", label: "Account holder name", type: "text", sensitive: true },
      { key: "bank_name", label: "Bank name", type: "text", sensitive: true },
      { key: "bank_branch", label: "Branch name", type: "text", sensitive: true },
      { key: "bank_account", label: "Account number", type: "text", sensitive: true },
      { key: "bank_ifsc", label: "IFSC code", type: "text", upper: true, sensitive: true, pattern: /^[A-Z]{4}0[A-Z0-9]{6}$/, patternMessage: "Enter a valid IFSC" },
      { key: "bank_type", label: "Account type", type: "select", options: ["Savings", "Current", "Other"], sensitive: true },
      { key: "bank_address", label: "Branch address", type: "text", sensitive: true },
      { key: "bank_proof", label: "Bank proof", type: "select", options: ["Cancelled cheque", "Bank letter", "Other"], sensitive: true },
      { key: "prev_salary_1", label: "Last salary — previous employer 1 (optional)", type: "text", sensitive: true },
      { key: "prev_salary_2", label: "Last salary — previous employer 2 (optional)", type: "text", sensitive: true },
      { key: "pan", label: "PAN", type: "text", upper: true, sensitive: true, pattern: /^[A-Z]{5}\d{4}[A-Z]$/, patternMessage: "Enter a valid PAN" },
    ],
  },
  {
    id: "family", title: "Family & insurance nominee", sensitive: true,
    description: "Used only for employment-related insurance enrolment. Visible only to HR and Head Office.",
    fields: [
      { key: "family", label: "Family details", type: "grid", span: 2, sensitive: true,
        grid: { rows: ["1", "2", "3", "4", "5"], rowHeader: "S. No.", columns: [
          { key: "name", label: "Name of family member" }, { key: "relation", label: "Relationship" },
          { key: "dob", label: "Date of birth / age" }, { key: "dependent", label: "Financially dependent", options: ["Yes", "No"] },
        ] } },
      { key: "nominee_name", label: "Nominee full name", type: "text", sensitive: true },
      { key: "nominee_relation", label: "Relationship with employee", type: "text", sensitive: true },
      { key: "nominee_dob", label: "Nominee date of birth", type: "date", sensitive: true },
      { key: "nominee_phone", label: "Nominee mobile", type: "tel", sensitive: true, pattern: /^[6-9]\d{9}$/, patternMessage: "Enter a valid 10-digit mobile number" },
      { key: "nominee_address", label: "Nominee address (if different)", type: "text", sensitive: true },
      { key: "nominee_share", label: "Share %", type: "number", sensitive: true },
      { key: "insurance_type", label: "Insurance type (for HR use)", type: "multi", options: ["Group Health Insurance", "Group Life Insurance", "Personal Accident Insurance", "Other"], sensitive: true, span: 2 },
      { key: "insurance_consent", type: "checkbox", span: 2, sensitive: true,
        label: "The employee confirms the information above is accurate and authorises Borofirst to use the relevant details for employment-related insurance enrolment and nominee records, subject to applicable law and the insurer's requirements." },
    ],
  },
  {
    id: "legacy_education", title: "Earlier entries — education", legacy: true,
    fields: [
      { key: "edu_highest", label: "Highest qualification", type: "text" },
      { key: "edu_institution", label: "Board / university / institution", type: "text" },
      { key: "edu_course", label: "Course / specialisation", type: "text" },
      { key: "edu_year", label: "Year of passing", type: "text" },
      { key: "edu_other", label: "Other certifications", type: "textarea" },
      { key: "prev_employer", label: "Previous employer / company", type: "text" },
      { key: "prev_title", label: "Job title", type: "text" },
      { key: "prev_dates", label: "Employment dates", type: "text" },
    ],
  },
  {
    id: "legacy_family", title: "Earlier entries — family", legacy: true, sensitive: true,
    fields: [
      { key: "fam1", label: "Family member 1", type: "text", sensitive: true },
      { key: "fam2", label: "Family member 2", type: "text", sensitive: true },
      { key: "fam3", label: "Family member 3", type: "text", sensitive: true },
    ],
  },
  {
    id: "declaration", title: "Candidate declaration & consent",
    fields: [
      { key: "declaration", type: "checkbox", span: 2,
        label: "The candidate declares the information is true and complete, understands that material misrepresentation may be addressed under company policy and law, and authorises Borofirst to verify education, employment, documents and background where lawful and necessary." },
    ],
  },
];

export function splitForm(values: Record<string, string | boolean | undefined>) {
  const form: Record<string, unknown> = {};
  const sensitive: Record<string, unknown> = {};
  const sensKeys = new Set(EMPLOYEE_SECTIONS.flatMap((s) => s.fields.filter((f) => f.sensitive).flatMap(flatKeys)));
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined || v === "") continue;
    (sensKeys.has(k) ? sensitive : form)[k] = v;
  }
  return { form, sensitive };
}

export const DOC_CHECKLIST = [
  "Resume / CV", "Identity proof", "Address proof", "PAN card", "10th mark sheet", "12th mark sheet / certificate",
  "Graduation marksheets", "Post-graduation certificate (if applicable)", "Experience / relieving letter", "Photograph", "Bank proof",
];
