/**
 * Field rules for creating / editing a branch — the same rules the database
 * enforces (`org_units_pincode_format`, `uq_org_units_code`), plus sensible
 * checks for the fields it does not (phone, email), so a mistake is explained
 * next to the field instead of coming back as a raw database error.
 */
export type BranchFieldErrors = Partial<Record<"code" | "name" | "parentId" | "pincode" | "phone" | "email", string>>;

type Raw = { code: string; name: string; parentId: string; pincode: string; phone: string; email: string; address: string };

export function validateBranchFields(raw: Raw, opts: { requireParent?: boolean } = {}) {
  const requireParent = opts.requireParent ?? true;
  const errors: BranchFieldErrors = {};

  const code = raw.code.trim().toUpperCase();
  if (!code) errors.code = "Enter a branch code, like INDR01";
  else if (!/^[A-Z0-9][A-Z0-9_-]{1,19}$/.test(code)) errors.code = "Use 2–20 letters, numbers, - or _ (no spaces)";

  const name = raw.name.trim();
  if (name.length < 2) errors.name = "Enter the branch name";

  if (requireParent && !raw.parentId) errors.parentId = "Every branch reports into a zone, region or area — pick one";

  const pincode = raw.pincode.trim();
  if (pincode && !/^[1-9][0-9]{5}$/.test(pincode)) errors.pincode = "PIN code is 6 digits and can't start with 0";

  // Branch phones can be a mobile or a landline with an STD code; accept either
  // and ignore spaces, dashes, brackets and a +91 / 0 prefix when counting digits.
  const phone = raw.phone.trim();
  if (phone) {
    const digits = phone.replace(/\D/g, "");
    const national = digits.startsWith("91") && digits.length >= 12 ? digits.slice(2) : digits.replace(/^0/, "");
    if (!/^[+()\d\s-]+$/.test(phone) || national.length < 8 || national.length > 11) {
      errors.phone = "Enter a valid phone number (mobile, or landline with STD code)";
    }
  }

  const email = raw.email.trim();
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errors.email = "Enter a valid email, like branch@borofirst.com";

  return {
    errors,
    clean: {
      code,
      name,
      address: raw.address.trim() || null,
      pincode: pincode || null,
      phone: phone || null,
      email: email ? email.toLowerCase() : null,
    },
  };
}
