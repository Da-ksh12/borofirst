/**
 * The customer-facing document boxes → real `document_types.code` values.
 * The first code is what an upload is filed as; the rest also count towards
 * the same box when staff file a document under them.
 */
export const CUSTOMER_DOC_CODES: Record<string, string[]> = {
  identity: ["AADHAAR", "PASSPORT", "VOTER_ID", "DRIVING_LICENCE"],
  aadhaar: ["AADHAAR"],
  pan: ["PAN_CARD"],
  income: ["SALARY_SLIP", "FORM_16", "ITR", "SALARY_CERTIFICATE"],
  salarySlip: ["SALARY_SLIP"],
  bank_statement: ["SALARY_ACCT_STMT", "BIZ_BANK_STMT"],
  bankStatement: ["SALARY_ACCT_STMT"],
  address: ["ELECTRICITY_BILL", "WATER_BILL", "GAS_BILL", "LANDLINE_BILL", "RENT_AGREEMENT"],
  employment: ["EMPLOYMENT_LETTER", "APPOINTMENT_LETTER"],
  business: ["SHOP_ESTABLISHMENT", "UDYAM", "GST_CERTIFICATE", "TRADE_LICENCE"],
};
