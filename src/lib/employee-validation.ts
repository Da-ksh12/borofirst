/**
 * Field rules for the employee master. They mirror the database CHECKs
 * (`employees_pan_format`, `employees_aadhaar_last4`, `employees_*_after_join`,
 * `employee_bank_*`) so mistakes are explained next to the field.
 */
import { isEmail, phoneProblem } from "@/lib/lender-validation.ts";

export type Errs<K extends string> = Partial<Record<K, string>>;

const age = (dob: string, on = new Date()) => {
  const d = new Date(dob + "T00:00:00");
  let a = on.getFullYear() - d.getFullYear();
  const m = on.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && on.getDate() < d.getDate())) a--;
  return a;
};

export type PersonalForm = {
  dob: string; gender: string; marital: string; personalEmail: string;
  emergencyName: string; emergencyPhone: string; currentAddress: string; permanentAddress: string;
};

export function validatePersonal(f: PersonalForm) {
  const e: Errs<keyof PersonalForm> = {};
  if (f.dob) {
    const a = age(f.dob);
    if (Number.isNaN(a) || a < 16) e.dob = "Check the date of birth — the employee would be under 16";
    else if (a > 80) e.dob = "Check the date of birth — the employee would be over 80";
  }
  if (f.personalEmail.trim() && !isEmail(f.personalEmail)) e.personalEmail = "Enter a valid email, like name@gmail.com";
  const pp = phoneProblem(f.emergencyPhone);
  if (pp) e.emergencyPhone = pp;
  if (f.emergencyPhone.trim() && !f.emergencyName.trim()) e.emergencyName = "Who should be called? Add the contact's name and relationship";
  return { errors: e };
}

export type EmploymentForm = {
  departmentId: string; designationId: string; orgUnitId: string; managerId: string; type: string; status: string;
  joinedOn: string; probationEnd: string; confirmedOn: string; exitDate: string;
};

/** `prevStatus` — the status already on the record: the date rules only bite when the status is being CHANGED,
 *  so existing records that predate them can still be edited for something else. */
export function validateEmployment(f: EmploymentForm, prevStatus?: string) {
  const e: Errs<keyof EmploymentForm> = {};
  if (!f.departmentId) e.departmentId = "Pick the department";
  if (f.joinedOn && f.probationEnd && f.probationEnd < f.joinedOn) e.probationEnd = "Probation can't end before the joining date";
  if (f.joinedOn && f.confirmedOn && f.confirmedOn < f.joinedOn) e.confirmedOn = "Confirmation can't be before the joining date";
  if (f.joinedOn && f.exitDate && f.exitDate < f.joinedOn) e.exitDate = "The exit date can't be before the joining date";
  const changed = prevStatus !== undefined && prevStatus !== f.status;
  if (changed && ["exited", "terminated", "absconded"].includes(f.status) && !f.exitDate) e.exitDate = "Give the last working day for someone who has left";
  if (changed && f.status === "confirmed" && !f.confirmedOn) e.confirmedOn = "Give the confirmation date";
  return { errors: e };
}

export type StatutoryForm = { pan: string; aadhaar4: string; uan: string; esic: string };

export function validateStatutory(f: StatutoryForm) {
  const e: Errs<keyof StatutoryForm> = {};
  const pan = f.pan.trim().toUpperCase();
  if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) e.pan = "PAN looks like ABCDE1234F (5 letters, 4 digits, 1 letter)";
  if (f.aadhaar4.trim() && !/^[0-9]{4}$/.test(f.aadhaar4.trim())) e.aadhaar4 = "Enter only the LAST 4 digits of the Aadhaar number";
  if (f.uan.trim() && !/^[0-9]{12}$/.test(f.uan.trim())) e.uan = "UAN is 12 digits";
  if (f.esic.trim() && !/^[0-9]{10,17}$/.test(f.esic.trim())) e.esic = "ESIC number is 10 to 17 digits";
  return { errors: e, clean: { pan: pan || null } };
}

export type BankForm = { holder: string; bank: string; branch: string; account: string; ifsc: string; type: string };

export function validateBank(f: BankForm) {
  const e: Errs<keyof BankForm> = {};
  if (f.holder.trim().length < 2) e.holder = "Enter the account holder's name exactly as the bank has it";
  if (f.bank.trim().length < 2) e.bank = "Enter the bank's name";
  const acct = f.account.replace(/\s+/g, "");
  if (!acct) e.account = "Enter the account number";
  else if (!/^[0-9]{6,20}$/.test(acct)) e.account = "Account numbers are 6 to 20 digits, with no letters or symbols";
  const ifsc = f.ifsc.trim().toUpperCase();
  if (!ifsc) e.ifsc = "Enter the IFSC code";
  else if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) e.ifsc = "IFSC is 11 characters: 4 letters, a zero, then 6 letters or digits (e.g. HDFC0001234)";
  return { errors: e, clean: { acct, ifsc } };
}

/** 123456789012 → "••••••••9012" — what is shown on screen unless the viewer asks to reveal it. */
export const maskAccount = (n: string) => (n.length <= 4 ? n : "•".repeat(n.length - 4) + n.slice(-4));
