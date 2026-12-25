/**
 * Click through the onboarding steps that used to be impossible, on the copy
 * with only the live roles: partner final approval, moving a loan file forward,
 * and a customer uploading a document.
 *
 *   QA_DB=bf_onb PGRST=http://127.0.0.1:3198 node scripts/qa/flows-onboarding.mjs
 */
import { launch, openAs, startServer, stopServer, sql, jwtFor, userByEmail, PGRST, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-6);
const rpc = async (who, fn, args) => {
  const res = await fetch(`${PGRST}/rpc/${fn}`, { method: "POST", headers: { authorization: `Bearer ${jwtFor(who.authId)}`, "content-type": "application/json" }, body: JSON.stringify(args ?? {}) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${fn}: ${data?.message}`);
  return data;
};
const first = (q) => sql(q).split(/\s+/)[0];
const signUp = (email, meta) => {
  const id = first(`insert into auth.users (email, raw_user_meta_data) values ('${email}', '${JSON.stringify(meta)}') returning id`);
  sql(`update auth.users set email_confirmed_at = now() where id = '${id}'`);
  return userByEmail(email);
};

const admin = userByEmail("superadmin@borofirst.test");

// A partner application waiting for the final decision.
const name = `Kiran Rao ${RUN}`;
const partner = signUp(`p${RUN}@x.test`, { full_name: name, phone: "98" + RUN + "44", signup_kind: "partner_applicant" });
const appId = await rpc(partner, "onboarding_start", { p_kind: "channel_partner", p_partner_type: "loan_consultant" });
await rpc(partner, "onboarding_save_draft", { p_id: appId, p_form: { full_name: name, phone: "98" + RUN + "44", email: partner.email, state: "Madhya Pradesh", city: "Indore", address_line: "1 MG Road", current_occupation: "Consultant", service_area: "Indore", expected_monthly_leads: "5", declaration_accepted: "true", consent_verification: "true" } });
for (const d of ["identity_proof", "address_proof", "photograph"]) await rpc(partner, "onboarding_register_document", { p_id: appId, p_doc_type: d, p_file_name: `${d}.pdf`, p_object_path: `${partner.authId}/${appId}/${d}.pdf`, p_size: 10, p_mime: "application/pdf" });
await rpc(partner, "onboarding_submit", { p_id: appId });
for (const id of sql(`select id from onboarding_checks where application_id='${appId}' order by check_group desc, sort_order`).split(/\s+/)) await rpc(admin, "onboarding_verify_check", { p_check: id, p_status: "verified", p_remarks: "ok", p_value: "750" });
await rpc(admin, "onboarding_higher_review", { p_id: appId, p_decision: "recommended_for_approval", p_remarks: "ok" });
await rpc(admin, "onboarding_admin_review", { p_id: appId, p_action: "forward" });

// A loan file just created from a lead.
const lender = first(`insert into lenders (code, name, lender_type) values ('UI${RUN}', 'UI Bank ${RUN}', 'bank') returning id`);
const cat = first("select id from product_categories order by sort_order limit 1");
const product = first(`insert into products (category_id, code, name, is_approved, approved_by, approved_at) values ('${cat}', 'UI-${RUN}', 'UI Loan ${RUN}', true, '${admin.userId}', now()) returning id`);
const customer = signUp(`c${RUN}@x.test`, { full_name: `Neha Gupta`, phone: "96" + RUN + "55" });
const leadRes = await fetch(`${PGRST}/leads`, { method: "POST", headers: { authorization: `Bearer ${jwtFor(customer.authId)}`, "content-type": "application/json", prefer: "return=representation" }, body: JSON.stringify({ first_name: "Neha", last_name: `Gupta ${RUN}`, phone: "96" + RUN + "55", requested_amount: 800000 }) });
const leadId = (await leadRes.json())[0].id;
const emp = first("select e.id from employees e join users u on u.id=e.user_id where u.email='superadmin@borofirst.test'");
await rpc(admin, "reassign_lead", { p_lead_id: leadId, p_assignee_id: emp, p_reason: "new" });
const fileId = await rpc(admin, "convert_lead_to_application", { p_lead_id: leadId, p_product_id: product, p_lender_id: lender });
const fileNo = sql(`select application_number from applications where id='${fileId}'`);

startServer(4189);
const base = "http://localhost:4189";
const browser = await launch();
const a = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 850, base });
const pg = a.pg;
const stage = () => sql(`select stage from applications where id='${fileId}'`);

try {
  // ── Partner final approval ──
  await a.go("/team/partner-onboarding", 2000);
  await pg.getByText(name).first().click();
  await pg.waitForTimeout(1800);
  const box = pg.locator("section").filter({ hasText: "Final appointment decision" });
  say(await box.count() === 1, "final decision panel opens");
  await box.locator("#fd-branch").click();
  await pg.waitForTimeout(500);
  await pg.getByRole("option").nth(1).click();
  await box.locator("#fd-mgr").click();
  await pg.waitForTimeout(500);
  const options = await pg.getByRole("option").allInnerTexts();
  say(options.length >= 1, `reporting manager has choices: ${options.slice(0, 3).join(" | ")}`);
  await pg.getByRole("option").first().click();
  await box.locator("#fd-terr").fill("Indore");
  await box.locator("#fd-terms").fill("As per approved plan");
  await box.locator("#fd-remarks").fill("Approved");
  await pg.screenshot({ path: SHOTS + "onb-final-decision.png" });
  await box.getByRole("button", { name: "Approve", exact: true }).click();
  await pg.waitForTimeout(2500);
  say(sql(`select stage from onboarding_applications where id='${appId}'`) === "agreement", "partner approved → agreement stage");
  say(sql(`select approved_org_unit_id is not null from onboarding_applications where id='${appId}'`) === "t", "channel partner is linked to a branch");

  // ── Move a loan file forward ──
  await a.go("/applications", 2000);
  await pg.locator("main").getByText(fileNo).first().click();
  await pg.waitForTimeout(2000);
  const step = async (label) => {
    await pg.getByRole("button", { name: `Move to: ${label}` }).click();
    await pg.waitForTimeout(2200);
  };
  say(stage() === "draft", `new file starts at ${stage()}`);
  await step("Customer Registered");
  await step("Documents Pending");
  await step("Documents Received");
  await step("Credit Review");
  say(stage() === "credit_review", `four clicks later: ${stage()}`);
  say(await pg.getByRole("link", { name: "Open Credit" }).count() > 0, "credit decision points to Credit");
  await pg.screenshot({ path: SHOTS + "onb-next-step.png" });

  // Credit decision through its own screen.
  await a.go("/credit", 2500);
  await pg.locator("main").getByText(fileNo).first().click();
  await pg.waitForTimeout(2000);
  const panel = pg.locator("body");
  const buttons = await panel.getByRole("button").allInnerTexts();
  console.log("NOTE  credit panel buttons: " + buttons.filter((t) => /assess|approve|recommend|decision|save|submit/i.test(t)).join(" | "));
  await pg.screenshot({ path: SHOTS + "onb-credit.png", fullPage: true });
  await rpc(admin, "submit_credit_assessment", { p_application_id: fileId, p_risk_grade: "A", p_decision: "recommended", p_eligible_amount: 800000, p_tenure_months: 120, p_interest_rate: 9, p_decision_notes: "ok" });
  await rpc(admin, "record_credit_decision", { p_application_id: fileId, p_decision: "recommended", p_notes: "ok" });

  await a.go("/applications", 2000);
  await pg.locator("main").getByText(fileNo).first().click();
  await pg.waitForTimeout(2000);
  await step("Operations Review");
  await step("Login Ready");
  say(stage() === "login_ready", `ready for the bank: ${stage()}`);
  say(await pg.getByRole("link", { name: "Open Eligible Files" }).count() > 0, "next step points to Eligible Files");
  say(a.log.http.length === 0 && a.log.errors.length === 0, `no failed calls for staff${a.log.http.length ? ": " + JSON.stringify(a.log.http[0]).slice(0, 300) : a.log.errors[0] ?? ""}`);

  // ── Customer upload ──
  const c = await openAs(browser, customer.email, { width: 1366, height: 850, base });
  await c.ctx.route("**/storage/v1/**", (route) => route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "content-type": "application/json" }, body: JSON.stringify({ Key: "ok", Id: "ok" }) }));
  await c.go("/customer/documents", 2500);
  const inputs = c.pg.locator("input[type=file]");
  say(await inputs.count() >= 4, `customer sees upload boxes: ${await inputs.count()}`);
  await inputs.nth(1).setInputFiles({ name: "pan.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 test") });
  await c.pg.waitForTimeout(3500);
  const row = sql(`select t.code, d.customer_id is not null, d.bucket from documents d join document_types t on t.id=d.document_type_id join customers cu on cu.id=d.customer_id where cu.user_id='${customer.userId}'`);
  say(row === "PAN_CARD\tt\tcustomer-documents", `PAN saved against the customer: ${row.replace(/\t/g, " | ") || "nothing"}`);
  await c.go("/customer/documents", 2500);
  await c.pg.screenshot({ path: SHOTS + "onb-customer-docs.png", fullPage: true });
  say(/pan\.pdf|1 uploaded|Under Review|Pending Review|Uploaded/i.test(await c.pg.locator("main").innerText()), "the upload shows on the customer's page");
  say(c.log.errors.length === 0, `no errors for the customer${c.log.errors[0] ? ": " + c.log.errors[0] : ""}`);
} catch (e) {
  say(false, String(e.message).split("\n").slice(0, 3).join(" "));
  await pg.screenshot({ path: SHOTS + "onb-fail.png" });
}

// What each kind of person sees in their menu, and whether those pages open cleanly.
try {
  const activated = sql("select u.email from users u join user_roles ur on ur.user_id=u.id join roles r on r.id=ur.role_id where r.code='partner' order by u.created_at desc limit 1");
  for (const [kind, email] of [["partner applicant", partner.email], ["active partner", activated], ["customer", customer.email]]) {
    if (!email) continue;
    const s = await openAs(browser, email, { width: 1366, height: 850, base });
    await s.go("/dashboard", 2500);
    const links = await s.pg.$$eval("nav[aria-label='Main'] a", (as) => as.map((x) => [x.innerText.trim(), x.getAttribute("href")]));
    const bad = [];
    for (const [text, href] of links) {
      const before = s.log.http.length + s.log.errors.length;
      await s.go(href, 1200);
      const body = await s.pg.locator("main").innerText().catch(() => "");
      if (s.log.http.length + s.log.errors.length > before || /something went wrong|access restricted|page not found/i.test(body)) bad.push(text);
    }
    say(bad.length === 0, `${kind} menu: ${links.map((l) => l[0]).join(", ")}${bad.length ? ` — problems on: ${bad.join(", ")}` : ""}`);
    if (bad.length) console.log("NOTE  " + JSON.stringify(s.log.http.slice(0, 2)).slice(0, 400));
  }
} catch (e) {
  say(false, "menu check: " + String(e.message).split("\n")[0]);
}

await browser.close(); stopServer();
console.log(`\n${results.filter(Boolean).length} passed, ${results.filter((r) => !r).length} failed`);
console.log(`USERS ${partner.email} ${customer.email}`);
