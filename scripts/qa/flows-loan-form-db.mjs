/**
 * save_application_form(): what a filled Loan Application Form writes, checked straight against the database.
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-loan-form-db.mjs
 */
import { sql, jwtFor, userByEmail, PGRST } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-6);
const admin = userByEmail("superadmin@borofirst.test");
const call = async (who, fn, args) => {
  const r = await fetch(`${PGRST}/rpc/${fn}`, { method: "POST", headers: { authorization: `Bearer ${jwtFor(who.authId)}`, "content-type": "application/json" }, body: JSON.stringify(args) });
  const body = await r.json().catch(() => null);
  return { ok: r.ok, body };
};
const first = (q) => sql(q).split(/\s+/)[0];

// a lead -> application like the screen makes
const src = first("select id from lead_sources order by created_at limit 1");
const prod = first("select id from products where is_active and is_approved and deleted_at is null order by name limit 1");
const leadId = first(`insert into leads (company_id, lead_number, first_name, last_name, phone, lead_source_id, consent_confirmed, requested_amount, status, pan)
  select id, 'QA-LF-${RUN}', 'Form${RUN}', 'Person', '97${RUN}01', '${src}', true, 1500000, 'new', 'ABCDE${String(RUN).slice(0, 4)}F'
  from companies where deleted_at is null order by created_at limit 1 returning id`);
const conv = await call(admin, "convert_lead_to_application", { p_lead_id: leadId, p_product_id: prod, p_lender_id: null, p_org_unit_id: first("select id from org_units where name = 'Indore Branch'") });
const appId = String(conv.body);
say(conv.ok && appId.length > 30, "a lead was converted to an application");

const FORM = {
  full_name: `Form${RUN} Person`, father_spouse_name: "Ramesh Person", marital_status: "Married", dependants_adults: "2", dependants_children: "1",
  aadhaar_last4: "4321", occupation_type: "Salaried", employer_name: "Acme Pvt Ltd", designation: "Manager", sector: "Private",
  work_since_years: "3", work_since_months: "6", exp_years: "9", exp_months: "0", gross_income: "120000", net_income: "95000", gst_number: "",
  residence_ownership: "Rented", locality: "12 MG Road, near Palasia", city_district: "Indore", state: "Madhya Pradesh", pincode: "452001",
  permanent_address: "Village Rau, Dist Indore", permanent_city: "Indore", permanent_state: "Madhya Pradesh", permanent_pin: "453331",
  loan1_type: "Home loan", loan1_outstanding: "2400000", loan1_emi: "21000", loan2_lender: "HDFC personal", loan2_outstanding: "150000", loan2_emi: "6000",
  cc_dues: "30000", cc_emi: "3000", tenure_years: "15", tenure_months: "6", loan_purpose: "Buy a flat",
  has_coapplicant: "Yes", co_relationship: "Spouse", co_name: `Co${RUN} Person`, co_mobile: "98" + RUN + "55", co_pan: "ZXCVB9876K", co_dob: "1990-05-05", co_gender: "Female",
  co_occupation: "Business", co_employer: "Sita Traders", co_net_income: "40000", co_address: "12 MG Road", co_city: "Indore", co_state: "Madhya Pradesh", co_pin: "452001",
  aadhaar: "123412341234", bank_account_no: "123456789012",
};
const sv = await call(admin, "save_application_form", { p_application_id: appId, p_form: FORM });
say(sv.ok, `save_application_form runs (${sv.ok ? "ok" : JSON.stringify(sv.body)})`);

const app = sql(`select requested_tenure_months, loan_purpose, application_form ? 'aadhaar', application_form->>'aadhaar_last4', application_form->>'bank_account_no' from applications where id = '${appId}'`).split("\t");
say(app[0] === "186" && app[1] === "Buy a flat", `tenure (15y 6m = 186 months) and purpose saved on the application (${app.slice(0, 2).join(" | ")})`);
say(app[2] === "f" && app[3] === "4321", "the full Aadhaar number is not stored, only the last 4");
say(app[4] === "123456789012", "the whole form is kept on the application");
const cust = sql(`select c.father_or_spouse_name, c.marital_status, c.dependents_count, c.category, k.aadhaar_last4 from applications a join customers c on c.id = a.customer_id left join customer_kyc k on k.customer_id = c.id where a.id = '${appId}'`).split("\t");
say(cust[0] === "Ramesh Person" && cust[1] === "married" && cust[2] === "3" && cust[3] === "salaried" && cust[4] === "4321", `customer: father, marital status, dependants, category, Aadhaar last 4 (${cust.join(" | ")})`);
const adr = sql(`select address_type, line1, area, pincode, ownership, (select name from states where id = state_id) from customer_addresses where customer_id = (select customer_id from applications where id = '${appId}') order by address_type`).split("\n").map((r) => r.replace(/\r$/, "").split("\t"));
say(adr.length === 2 && adr[0][0] === "current" && adr[0][4] === "rented" && adr[0][5] === "Madhya Pradesh" && adr[1][0] === "permanent" && adr[1][3] === "453331", `current (rented) and permanent addresses (${adr.map((a) => a.join("/")).join(" ; ")})`);
const emp = sql(`select profile_type, employer_name, designation, employer_category, total_experience_months, current_experience_months, gross_monthly_income, net_monthly_income from customer_employments where customer_id = (select customer_id from applications where id = '${appId}') and is_current`).split("\t");
say(emp[0] === "salaried" && emp[1] === "Acme Pvt Ltd" && emp[3] === "private_ltd" && emp[4] === "108" && emp[5] === "42" && Number(emp[7]) === 95000, `employment and income (${emp.join(" | ")})`);
const liab = sql(`select loan_type, coalesce(lender_name,''), emi_amount from customer_liabilities where customer_id = (select customer_id from applications where id = '${appId}') and source = 'declared' order by loan_type, emi_amount`).split("\n");
say(liab.length === 3, `three declared liabilities for FOIR (${liab.join(" ; ").replace(/\t/g, "/")})`);
const co = sql(`select aa.applicant_role, aa.relationship_to_primary, c.first_name, c.pan, e.business_name from application_applicants aa join customers c on c.id = aa.customer_id left join customer_employments e on e.customer_id = c.id and e.is_current where aa.application_id = '${appId}' order by aa.sort_order`).split("\n").map((r) => r.replace(/\r$/, "").split("\t"));
say(co.length === 2 && co[0][0] === "primary" && co[1][0] === "co_applicant" && co[1][1] === "Spouse" && co[1][3] === "ZXCVB9876K" && co[1][4] === "Sita Traders", `primary + co-applicant rows (${co.map((x) => x.join("/")).join(" ; ")})`);

// saving again replaces, never doubles
const sv2 = await call(admin, "save_application_form", { p_application_id: appId, p_form: { ...FORM, loan2_lender: "", loan2_outstanding: "", loan2_emi: "" } });
say(sv2.ok && sql(`select count(*) from customer_liabilities where customer_id = (select customer_id from applications where id = '${appId}') and source = 'declared'`) === "2", "saving again replaces the declared loans instead of adding to them");
say(sql(`select count(*) from application_applicants where application_id = '${appId}'`) === "2" && sql(`select count(*) from customers where pan = 'ZXCVB9876K' and deleted_at is null`) === "1", "saving again does not duplicate the co-applicant");

// guards
const bad = await call(admin, "save_application_form", { p_application_id: appId, p_form: { ...FORM, co_mobile: "12345" } });
say(!bad.ok && /valid 10-digit mobile/.test(JSON.stringify(bad.body)), "a co-applicant without a valid mobile is refused with a clear message");
const same = await call(admin, "save_application_form", { p_application_id: appId, p_form: { ...FORM, co_pan: sql(`select pan from customers where id = (select customer_id from applications where id = '${appId}')`) } });
say(!same.ok && /same person/.test(JSON.stringify(same.body)), "a co-applicant with the applicant's own PAN is refused");
const nobody = sql("select u.email from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id where r.code = 'customer' and u.deleted_at is null limit 1");
if (nobody) {
  const u = userByEmail(nobody);
  const denied = await call(u, "save_application_form", { p_application_id: appId, p_form: FORM });
  say(!denied.ok, `a customer account cannot call it (${(denied.body?.message ?? "").slice(0, 60)})`);
}

// cleanup
sql(`update applications set deleted_at = now() where id = '${appId}';
     update customers set deleted_at = now() where id in (select customer_id from application_applicants where application_id = '${appId}');
     update leads set deleted_at = now() where id = '${leadId}';`);
const bad2 = results.filter((r) => !r).length;
console.log(`\n${results.length - bad2} passed, ${bad2} failed`);
process.exit(bad2 ? 1 : 0);
