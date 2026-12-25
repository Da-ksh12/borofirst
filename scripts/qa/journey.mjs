/**
 * Walk a channel partner and a customer from sign-up to the end, as the real
 * database roles, on a copy that has ONLY the roles the live site has.
 *
 *   QA_DB=bf_onb PGRST=http://127.0.0.1:3198 node scripts/qa/journey.mjs
 *
 * Build bf_onb: all migrations + seeds + qa_prepare, delete every role except
 * super_admin, then database/deploy/add-customer-partner-roles.sql.
 */
import { sql, jwtFor, userByEmail, PGRST } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok === true ? "PASS" : ok === false ? "FAIL" : "NOTE"}  ${s}`); };
const RUN = String(Date.now()).slice(-6);

async function api(who, method, path, body) {
  const res = await fetch(`${PGRST}/${path}`, {
    method,
    headers: { authorization: `Bearer ${jwtFor(who.authId)}`, "content-type": "application/json", prefer: "return=representation" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { ok: res.ok, status: res.status, data, error: res.ok ? null : `${data?.message ?? text}${data?.details ? ` (${String(data.details).slice(0, 120)})` : ""}` };
}
const rpc = (who, fn, args) => api(who, "POST", `rpc/${fn}`, args ?? {});
async function must(label, promise) {
  const r = await promise;
  say(r.ok, r.ok ? label : `${label}: ${r.error}`);
  return r.data;
}

function signUp(email, meta) {
  const id = sql(`insert into auth.users (email, raw_user_meta_data) values ('${email}', '${JSON.stringify(meta)}') returning id`).split(/\s+/)[0];
  sql(`update auth.users set email_confirmed_at = now() where id = '${id}'`);
  const [userId, status, role] = sql(`select u.id, u.status, r.code from users u left join user_roles ur on ur.user_id=u.id left join roles r on r.id=ur.role_id where u.auth_user_id='${id}'`).split("\t");
  return { authId: id, userId, status, role, email };
}

const admin = userByEmail("superadmin@borofirst.test");

// ── Channel partner ──────────────────────────────────────────────────────────
console.log("\n── CHANNEL PARTNER");
const name = "Ravi Verma";
const partner = signUp(`partner${RUN}@x.test`, { full_name: name, phone: "98" + RUN + "11", signup_kind: "partner_applicant" });
say(partner.status === "active" && partner.role === "partner_applicant", `registered and email confirmed → ${partner.status}, role ${partner.role}`);

const appId = await must("application started", rpc(partner, "onboarding_start", { p_kind: "channel_partner", p_partner_type: "loan_consultant" }));
await must("form saved", rpc(partner, "onboarding_save_draft", {
  p_id: appId,
  p_form: {
    full_name: name, phone: "98" + RUN + "11", email: partner.email, state: "Madhya Pradesh", city: "Indore", address_line: "12 MG Road",
    current_occupation: "Loan consultant", service_area: "Indore", expected_monthly_leads: "10",
    declaration_accepted: "true", consent_verification: "true",
  },
}));
const early = await rpc(partner, "onboarding_submit", { p_id: appId });
say(!early.ok && /missing/i.test(early.error), `cannot submit without documents: ${early.error?.slice(0, 90)}`);
for (const doc of ["identity_proof", "address_proof", "photograph"]) {
  await must(`document recorded: ${doc}`, rpc(partner, "onboarding_register_document", {
    p_id: appId, p_doc_type: doc, p_file_name: `${doc}.pdf`, p_object_path: `${partner.authId}/${appId}/${doc}.pdf`, p_size: 1000, p_mime: "application/pdf",
  }));
}
await must("submitted", rpc(partner, "onboarding_submit", { p_id: appId }));
const stage = () => sql(`select stage from onboarding_applications where id='${appId}'`);

for (const group of ["document", "background"]) {
  const checks = sql(`select id from onboarding_checks where application_id='${appId}' and check_group='${group}' order by sort_order`).split(/\s+/);
  let failed = null;
  for (const id of checks) {
    const r = await rpc(admin, "onboarding_verify_check", { p_check: id, p_status: "verified", p_remarks: "checked", p_value: "750" });
    if (!r.ok) failed = r.error;
  }
  say(!failed, `${group} checks (${checks.length}) ticked → ${stage()}${failed ? `: ${failed}` : ""}`);
}
await must("higher review recommended", rpc(admin, "onboarding_higher_review", { p_id: appId, p_decision: "recommended_for_approval", p_remarks: "good" }));
await must("admin review forwarded", rpc(admin, "onboarding_admin_review", { p_id: appId, p_action: "forward" }));
await must("final approval", rpc(admin, "onboarding_final_decision", {
  p_id: appId, p_decision: "approved", p_remarks: "approved", p_territory: "Indore", p_reporting_manager: admin.userId, p_commission_terms: "As per plan",
}));
await must("agreement issued", rpc(admin, "onboarding_issue_agreement", { p_id: appId }));
await must("partner accepts agreement", rpc(partner, "onboarding_sign_agreement", { p_id: appId, p_typed_name: name }));
let bad = null;
for (const item of ["agreement_confirmed", "documents_confirmed", "region_confirmed", "policies_provided", "product_training", "lead_registration_training", "lender_coordination", "commission_explained", "acknowledgements_obtained"]) {
  const r = await rpc(admin, "onboarding_joining_item", { p_id: appId, p_item: item, p_done: true });
  if (!r.ok) bad = r.error;
}
say(!bad, `9 joining items ticked${bad ? `: ${bad}` : ""}`);
await must("joining complete", rpc(admin, "onboarding_complete_joining", { p_id: appId }));
const code = await must("partner activated", rpc(admin, "onboarding_activate", { p_id: appId }));
const after = sql(`select r.code from user_roles ur join roles r on r.id=ur.role_id where ur.user_id='${partner.userId}'`);
say(after === "partner", `Partner ID ${code}, role now ${after}`);

const source = sql("select id from lead_sources where is_active order by sort_order limit 1");
const noConsent = await api(partner, "POST", "leads", { first_name: "Asha", last_name: "Jain", phone: "97" + RUN + "22", requested_amount: 500000, lead_source_id: source });
say(!noConsent.ok, `partner lead without the customer's permission is refused`);
await must("partner submits a lead", api(partner, "POST", "leads", { first_name: "Asha", last_name: "Jain", phone: "97" + RUN + "22", requested_amount: 500000, lead_source_id: source, consent_confirmed: true }));
const seen = await api(partner, "GET", "leads?select=lead_number,status");
say(seen.ok && seen.data.length === 1, `partner sees only their own lead(s): ${seen.data?.length}`);

// ── Customer ─────────────────────────────────────────────────────────────────
console.log("\n── CUSTOMER");
const cust = signUp(`cust${RUN}@x.test`, { full_name: "Meena Sharma", phone: "96" + RUN + "33" });
const record = sql(`select customer_code from customers where user_id='${cust.userId}'`);
say(cust.status === "active" && cust.role === "customer" && !!record, `signed up → ${cust.status}, role ${cust.role}, customer record ${record}`);

const lead = await must("customer submits the application form", api(cust, "POST", "leads", {
  first_name: "Meena", last_name: "Sharma", phone: "96" + RUN + "33", email: cust.email, requested_amount: 1500000,
  property_location: "Indore", pan: "ABCDE1234F", requested_product_label: "Home Loan", monthly_income: 60000, existing_emi: 0,
}));
const leadId = lead?.[0]?.id;

for (const [label, typeCode] of [["Aadhaar", "AADHAAR"], ["PAN", "PAN_CARD"], ["Salary slip", "SALARY_SLIP"], ["Bank statement", "SALARY_ACCT_STMT"]]) {
  const typeId = sql(`select id from document_types where code='${typeCode}'`);
  const path = `unfiled/${RUN}-${typeCode}.pdf`;
  const asUser = `set role authenticated; select set_config('request.jwt.claim.sub','${cust.authId}',false);`;
  let stored = "ok";
  try { sql(`${asUser} insert into storage.objects (bucket_id, name) values ('loan', '${path}')`); } catch (e) { stored = String(e.stderr ?? e.message).split("\n")[0]; }
  say(stored === "ok", `file storage accepts the customer's ${label}${stored === "ok" ? "" : `: ${stored}`}`);
  const row = await api(cust, "POST", "documents", { document_type_id: typeId, title: label, bucket: "loan", object_path: path, file_name: `${typeCode}.pdf`, mime_type: "application/pdf", file_size_bytes: 1000, status: "uploaded" });
  say(row.ok, `document record saved: ${label}${row.ok ? "" : `: ${row.error}`}`);
}
const mine = await api(cust, "GET", "documents?select=title");
say(mine.ok && mine.data.length >= 1, `customer can see their uploaded documents: ${mine.data?.length ?? mine.error}`);
const ticket = await rpc(cust, "app_next_number", { p_series: "ticket" });
say(ticket.ok, ticket.ok ? "support ticket number available" : `ticket number: ${ticket.error}`);

// ── Staff processing the customer's file ─────────────────────────────────────
console.log("\n── STAFF: lead to disbursement");
const rm = sql(`select e.id from employees e join users u on u.id=e.user_id where u.email='superadmin@borofirst.test'`) || sql("select id from employees where deleted_at is null limit 1");
await must("lead assigned to an employee", rpc(admin, "reassign_lead", { p_lead_id: leadId, p_assignee_id: rm, p_reason: "first assignment" }));

const lenderRes = await must("bank added", api(admin, "POST", "lenders", { code: "QB" + RUN, name: "Journey Bank " + RUN, lender_type: "bank" }));
const lenderId = lenderRes?.[0]?.id;
const catId = sql("select id from product_categories order by sort_order limit 1") || sql(`insert into product_categories(code,name) values ('HL','Home Loan') returning id`).split(/\s+/)[0];
const prod = await must("product added", api(admin, "POST", "products", { category_id: catId, code: "J-" + RUN, name: "Journey Home Loan" }));
const productId = prod?.[0]?.id;
await must("product approved", rpc(admin, "approve_product", { p_product_id: productId }));

const applicationId = await must("lead converted to a loan application", rpc(admin, "convert_lead_to_application", { p_lead_id: leadId, p_product_id: productId, p_lender_id: lenderId }));
const inst = () => sql(`select id from workflow_instances where entity_type='application' and entity_id='${applicationId}' order by created_at desc limit 1`);
const where = () => sql(`select stage from applications where id='${applicationId}'`);
const move = (to) => must(`stage → ${to}`, rpc(admin, "advance_workflow", { p_instance_id: inst(), p_to_stage_code: to, p_action: "forward", p_notes: "ok", p_context_patch: {} }));

for (const s of ["customer_registered", "documents_pending", "documents_received", "credit_review"]) if (where() !== s) await move(s);
await must("credit assessment saved", rpc(admin, "submit_credit_assessment", { p_application_id: applicationId, p_risk_grade: sql("select (enum_range(null::credit_risk_grade))[1]"), p_decision: "recommended", p_eligible_amount: 1500000, p_tenure_months: 180, p_interest_rate: 9, p_decision_notes: "ok" }));
if (where() === "credit_review") await must("credit approved", rpc(admin, "record_credit_decision", { p_application_id: applicationId, p_decision: "recommended", p_notes: "ok" }));
for (const s of ["operations_review", "login_ready"]) if (where() !== s && where() !== "login_ready") await move(s);
say(where() === "login_ready", `file is ready to send to the bank (${where()})`);
const loginId = await must("sent to the bank", rpc(admin, "submit_to_lender", { p_application_id: applicationId, p_lender_id: lenderId, p_login_reference: "LR" + RUN, p_submitted_amount: 1500000, p_submitted_tenure_months: 180 }));
await must("bank: under credit", rpc(admin, "record_bank_stage", { p_bank_login_id: loginId, p_status: "under_credit", p_remarks: "ok" }));
const today = new Date().toISOString().slice(0, 10);
const sanctionId = await must("sanction recorded", rpc(admin, "record_sanction", { p_bank_login_id: loginId, p_sanctioned_amount: 1500000, p_tenure_months: 180, p_interest_rate: 9, p_sanctioned_on: today, p_valid_until: new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10), p_sanction_reference: "S" + RUN }));
await must("customer accepts the sanction", rpc(admin, "accept_sanction", { p_sanction_id: sanctionId, p_notes: "ok" }));
for (const s of ["documentation_pending", "documentation_complete", "disbursement_initiated"]) await move(s);
// This file is credited to the partner, with approved commission terms.
sql(`update applications set partner_id=(select id from partners where user_id='${partner.userId}') where id='${applicationId}'`);
const companyId = sql("select id from companies order by created_at limit 1");
for (const [kind, rate] of [["lender_receivable", 1.2], ["partner_payable", 0.5]]) {
  const rule = await api(admin, "POST", "commission_rules", { company_id: companyId, code: `J-${kind.slice(0, 3)}-${RUN}`, name: `Journey ${kind}`, rule_kind: kind, product_id: productId, calc_type: "percentage", rate_percent: rate, effective_from: "2026-01-01" });
  say(rule.ok, rule.ok ? `commission term added: ${kind}` : `commission term ${kind}: ${rule.error}`);
  if (rule.ok) await must("commission term approved", api(admin, "PATCH", `commission_rules?id=eq.${rule.data[0].id}`, { approval_status: "approved", approved_by: admin.userId, approved_at: new Date().toISOString() }));
}
await must("disbursement recorded", rpc(admin, "record_disbursement", { p_sanction_id: sanctionId, p_amount: 1500000, p_disbursed_on: today, p_utr_reference: "UTR" + RUN }));
say(null, `file stage now: ${where()}`);

const track = await api(cust, "GET", "applications?select=application_number,stage");
say(track.ok && track.data.length === 1, `customer can track their own file: ${JSON.stringify(track.data)?.slice(0, 90)}`);
const bill = await rpc(admin, "invoiceable_disbursements", { p_lender_id: lenderId, p_from: today.slice(0, 8) + "01", p_to: today });
say(bill.ok && bill.data.length === 1, `disbursement appears for invoicing the bank: ${bill.data?.length ?? bill.error}`);
const disbursement = sql(`select id from disbursements where application_id='${applicationId}'`);
await must("commission calculated", rpc(admin, "calculate_commissions", { p_disbursement_id: disbursement }));
const earning = sql(`select id from commission_earnings where application_id='${applicationId}' and rule_kind='partner_payable'`);
say(!!earning, "partner commission entry created");
if (earning) {
  await must("partner commission approved", rpc(admin, "approve_commission", { p_earning_id: earning, p_decision: "approve" }));
  const partnerId = sql(`select id from partners where user_id='${partner.userId}'`);
  const payout = await must("payout prepared", rpc(admin, "create_payout", { p_beneficiary_type: "partner", p_beneficiary_id: partnerId, p_earning_ids: [earning] }));
  const payoutId = sql(`select id from payouts where partner_id='${partnerId}' order by created_at desc limit 1`);
  say(!!payoutId, `payout record: ${sql(`select status, net_amount from payouts where id='${payoutId}'`).replace(/\t/g, " ")}`);
  void payout;
  const seenByPartner = await api(partner, "GET", "commission_earnings?select=net_amount,status");
  say(seenByPartner.ok && seenByPartner.data.length === 1, `partner sees their commission: ${JSON.stringify(seenByPartner.data)?.slice(0, 80)}`);
}
if (where() === "fully_disbursed") for (const s of ["commission_processed", "customer_handover", "closed"]) await move(s);
say(null, `final stage: ${where()}`);

console.log(`\n${results.filter((r) => r === true).length} passed, ${results.filter((r) => r === false).length} failed`);
