/**
 * Application error model.
 *
 * Convex threw `ConvexError({ message, code })`. Supabase returns `PostgrestError`
 * / `AuthError` objects instead. `AppError` is the single shape the UI handles,
 * so call sites do not change again when the backend is swapped in Phase 03b.
 */

export type ErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "NOT_CONFIGURED"
  | "NETWORK"
  | "UNKNOWN";

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly cause?: unknown;
  /** True when `message` was written for people (not a raw database string) and can be shown as is. */
  readonly friendly: boolean;

  constructor(code: ErrorCode, message: string, cause?: unknown, friendly = false) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.cause = cause;
    this.friendly = friendly;
  }
}

// ── Postgres / PostgREST code mapping ────────────────────────────────────────

const PG_CODE_MAP: Record<string, ErrorCode> = {
  "23514": "VALIDATION", // check_violation
  "22001": "VALIDATION", // string_data_right_truncation
  "22P02": "VALIDATION", // invalid_text_representation
  "23505": "CONFLICT", // unique_violation
  "23503": "VALIDATION", // foreign_key_violation
  "23502": "VALIDATION", // not_null_violation
  "42501": "FORBIDDEN", // insufficient_privilege (RLS denial)
  PGRST116: "NOT_FOUND", // no rows returned for .single()
};

/** True for objects shaped like a Supabase PostgrestError. */

// ── Plain-language database errors ───────────────────────────────────────────
//
// Postgres explains a failed save in developer words — `new row for relation
// "org_units" violates check constraint "org_units_pincode_format"`. Showing
// that to a branch manager helps nobody. The constraints people can actually
// trip are listed here with what to do about it; anything not listed still gets
// a readable sentence built from the constraint's name.

const CONSTRAINT_MESSAGES: Record<string, string> = {
  // lenders / bank master
  uq_lenders_code: "A bank or lender with this code already exists. Use a different code.",
  lenders_empanelment_consistency: "Give the date the lender was empanelled.",
  uq_lender_products: "This lender already has a policy for this product starting on that date. Edit the existing one or pick a different start date.",
  uq_lender_coverage: "That location is already recorded for this lender.",
  lender_coverage_scope: "Pick a state or a city.",
  lender_contacts_escalation_level_check: "Escalation level must be between 1 and 5.",
  lender_products_amount_range: "The maximum amount can't be less than the minimum amount.",
  lender_products_age_range: "The maximum age can't be below the minimum age.",
  lender_products_rate_range: "The maximum interest rate can't be below the minimum rate.",
  lender_products_period: "The policy can't end before it starts.",
  lender_products_max_ltv_percent_check: "LTV must be between 0 and 100.",
  lender_products_max_foir_percent_check: "FOIR must be between 0 and 100.",
  lender_products_min_cibil_score_check: "CIBIL score must be between 300 and 900.",
  // banking desk
  uq_bank_logins_reference: "That login reference number is already recorded for this lender. Check the reference from the lender's portal.",
  uq_bank_logins_app_lender: "This file is already logged in with this lender. Update its stage instead of submitting it again.",
  uq_disbursements_utr: "That UTR / transaction reference has already been recorded for this lender. Check it against the disbursement advice.",
  uq_disbursements_tranche: "Another disbursement was just recorded for this sanction. Refresh and try again.",
  uq_sanctions_bank_login: "A sanction is already recorded for this bank login.",
  // duplicates
  uq_org_units_code: "A branch or unit with this code already exists. Use a different code.",
  uq_products_code: "A product with this code already exists. Use a different code.",
  product_categories_code_key: "A product category with this code already exists. Use a different code.",
  uq_roles_code: "A role with this code already exists. Use a different code.",
  uq_departments_code: "A department with this code already exists.",
  uq_designations_code: "A designation with this code already exists.",
  uq_users_email: "Another user already has this email address.",
  uq_users_phone: "Another user already has this phone number.",
  uq_employees_code: "Another employee already has this employee code.",
  uq_employees_pan: "Another employee already has this PAN.",
  uq_partners_code: "Another partner already has this code.",
  uq_partners_pan: "A partner with this PAN is already registered.",
  uq_partners_phone: "A partner with this phone number is already registered.",
  uq_customers_pan: "A customer with this PAN already exists.",
  uq_leads_number: "That lead number is already in use. Please try again.",
  uq_user_roles_grant: "This person already has that role.",
  uq_app_doc_checklist: "That document is already on this file's checklist.",
  uq_pincodes_code_area: "That PIN code and area are already listed.",
  uq_attendance_employee_date: "Attendance is already marked for this person on that date. Edit that entry instead.",
  employee_exits_employee_id_key: "This person already has an exit record. Edit that one instead.",
  uq_payroll_runs_period: "There is already a payroll run for that period.",
  uq_performance_reviews: "There is already a review for this person and period.",
  uq_lender_receipts_utr: "That bank reference (UTR) is already recorded for this bank.",
  uq_permissions_resource_action: "That permission already exists.",
  // formats and ranges
  org_units_pincode_format: "PIN code must be 6 digits and can't start with 0.",
  leads_pincode_format: "PIN code must be 6 digits and can't start with 0.",
  partners_pincode_format: "PIN code must be 6 digits and can't start with 0.",
  leads_phone_format: "Mobile number must be 10 digits starting with 6, 7, 8 or 9.",
  users_phone_format: "Mobile number must be 10 digits starting with 6, 7, 8 or 9.",
  partners_phone_format: "Mobile number must be 10 digits starting with 6, 7, 8 or 9.",
  leads_email_format: "Enter a valid email address, like name@example.com.",
  users_email_format: "Enter a valid email address, like name@example.com.",
  leads_pan_format: "PAN must look like ABCDE1234F (5 letters, 4 digits, 1 letter).",
  employees_pan_format: "PAN must look like ABCDE1234F (5 letters, 4 digits, 1 letter).",
  partners_pan_format: "PAN must look like ABCDE1234F (5 letters, 4 digits, 1 letter).",
  partners_gstin_format: "GSTIN must be 15 characters, like 23ABCDE1234F1Z5.",
  employees_aadhaar_last4: "Enter exactly the last 4 digits of the Aadhaar number.",
  leads_requested_amount_check: "The loan amount must be more than zero.",
  leads_property_value_check: "The property value must be more than zero.",
  leads_monthly_income_check: "Monthly income can't be negative.",
  leads_existing_emi_check: "Existing EMI can't be negative.",
  leads_score_check: "Score must be between 0 and 100.",
  leads_not_self_duplicate: "A lead can't be marked as a duplicate of itself.",
  products_amount_range: "The maximum amount can't be less than the minimum amount.",
  products_tenure_range: "The maximum tenure can't be shorter than the minimum tenure.",
  products_min_tenure_months_check: "Minimum tenure must be at least 1 month.",
  products_max_tenure_months_check: "Maximum tenure must be at least 1 month.",
  products_approval_consistency: "A product must be approved by a named approver.",
  performance_targets_period_order: "The end date must be on or after the start date.",
  performance_targets_target_value_check: "The target value must be more than zero.",
  org_units_no_self_parent: "A branch can't report to itself.",
  org_units_root_rule: "Only the top-level unit can have no parent. Pick the unit this branch reports to.",
  employees_no_self_manager: "A person can't be their own reporting manager.",
  employees_exit_after_join: "The exit date must be after the joining date.",
  employees_probation_after_join: "The probation end date must be after the joining date.",
  partners_no_self_parent: "A partner can't be their own parent.",
  roles_scope_level_check: "Pick a valid data scope for this role.",
  users_contactable: "Give this person an email address or a phone number.",
};

/** `uq_partners_phone` → "phone", `product_categories_code_key` → "code". */
function fieldFromConstraint(name: string): string {
  const tokens = name.replace(/^(uq|idx|ux)_/, "").replace(/_(key|check|format|range|idx)$/, "").split("_");
  return (tokens[tokens.length - 1] ?? name).replace(/s$/, "") || name;
}

const humanize = (s: string) => s.replace(/_/g, " ");

/** A sentence for people, or null when the error isn't a database rule we recognise. */
export function friendlyDbMessage(message: string | undefined | null, details?: string | null): string | null {
  if (!message) return null;
  const m = message;

  const unique = /duplicate key value violates unique constraint "([^"]+)"/.exec(m);
  if (unique) {
    const name = unique[1]!;
    return CONSTRAINT_MESSAGES[name] ?? `A record with the same ${humanize(fieldFromConstraint(name))} already exists.`;
  }

  const check = /violates check constraint "([^"]+)"/.exec(m);
  if (check) {
    const name = check[1]!;
    return CONSTRAINT_MESSAGES[name] ?? `One of the values isn't allowed (${humanize(name.replace(/_(check|format|range)$/, ""))}). Please check and try again.`;
  }

  if (/violates foreign key constraint/.test(m)) {
    return /is still referenced/i.test(details ?? m)
      ? "This can't be removed because other records still use it."
      : "One of the selected items no longer exists. Refresh the page and try again.";
  }

  const notNull = /null value in column "([^"]+)"/.exec(m);
  if (notNull) return `${humanize(notNull[1]!).replace(/^./, (c) => c.toUpperCase())} is required.`;

  if (/violates row-level security policy|permission denied for (table|function|schema|sequence)/i.test(m)) {
    return "You don't have permission to do that.";
  }

  const tooLong = /value too long for type character varying\((\d+)\)/.exec(m);
  if (tooLong) return `That text is too long — the limit is ${tooLong[1]} characters.`;

  if (/invalid input syntax for type/.test(m)) return "One of the values isn't in the right format.";
  if (/numeric field overflow|out of range for type/.test(m)) return "One of the numbers is too large.";
  if (/cannot execute \w+ in a read-only transaction/.test(m)) return "That action couldn't be completed. Please try again.";

  return null;
}

function isPostgrestLike(e: unknown): e is { code?: string; message?: string } {
  return typeof e === "object" && e !== null && "message" in e;
}

/**
 * A malformed backend error response (found live: GoTrue returning a 500
 * with a body that has neither `msg` nor `message` when an SMTP send fails)
 * makes the SDK fall back to stringifying the raw body as the message —
 * literal "{}" for an empty object. Showing that to a user is exactly the
 * "no misleading UI" failure this whole audit exists to catch, so any
 * message that isn't a real sentence gets replaced with a generic one here,
 * once, for every caller rather than each screen having to guard against it.
 */
function meaningfulMessage(message: string | undefined | null): string | null {
  if (!message) return null;
  const trimmed = message.trim();
  if (trimmed.length === 0) return null;
  if (/^[{}[\]"']*$/.test(trimmed)) return null;
  return trimmed;
}

/** Normalise any thrown value into an AppError. */
export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;

  const fallback = "Something went wrong. Please try again.";

  if (e instanceof Error && e.name === "AuthApiError") {
    return new AppError("UNAUTHENTICATED", meaningfulMessage(e.message) ?? fallback, e);
  }

  if (isPostgrestLike(e)) {
    const code = e.code ? PG_CODE_MAP[e.code] : undefined;
    const details = (e as { details?: string | null }).details;
    const friendly = friendlyDbMessage(e.message, details);
    if (friendly) {
      const kind: ErrorCode = /permission|row-level security/i.test(friendly) ? "FORBIDDEN" : code ?? "VALIDATION";
      return new AppError(kind, friendly, e, true);
    }
    return new AppError(
      code ?? "UNKNOWN",
      meaningfulMessage(e.message) ?? fallback,
      e,
    );
  }

  if (e instanceof Error) return new AppError("UNKNOWN", meaningfulMessage(e.message) ?? fallback, e);

  return new AppError("UNKNOWN", fallback, e);
}

/** Message safe to render to an end user. */
export function userMessage(e: unknown): string {
  const err = toAppError(e);
  // Messages already written for people ("A product with this code already
  // exists…") are more useful than the generic line for their error class.
  if (err.friendly) return err.message;
  switch (err.code) {
    case "UNAUTHENTICATED":
      return "Your session has expired. Please sign in again.";
    case "FORBIDDEN":
      return "You do not have permission to perform this action.";
    case "NOT_FOUND":
      return "The requested item could not be found.";
    case "VALIDATION":
      return "Some of the information provided is invalid.";
    case "CONFLICT":
      return "This record already exists.";
    case "RATE_LIMITED":
      return "Too many requests. Please try again shortly.";
    case "NOT_CONFIGURED":
      return "This feature is not configured yet.";
    case "NETWORK":
      return "Network problem. Please check your connection.";
    default:
      return err.message || "Something went wrong.";
  }
}
