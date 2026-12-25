/**
 * Create Partner as a full page that follows the partner application form; Branch first, then only Relationship Managers.
 * The admin-create-partner edge function is not in the harness, so its route is answered here by inserting the same rows.
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-partner-create.mjs
 */
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-6);
const NAME = `Partner${RUN} Kumar`, EMAIL = `partner${RUN}@example.com`, PHONE = `98${RUN}66`.slice(0, 10).padEnd(10, "2");
const PAN = `PQRST${RUN.slice(0, 4)}Z`, ACCT = "123456789012";
let partnerId = "";

startServer(4205);
const browser = await launch();
const body = async (pg) => (await pg.locator("body").innerText()).replace(/\s+/g, " ");
try {
  const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base: "http://localhost:4205" });
  await pg.route("**/functions/v1/admin-create-partner", async (route) => {
    const req = route.request();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const b = JSON.parse(req.postData() ?? "{}");
    const q = (x) => (x ? `'${String(x).replace(/'/g, "''")}'` : "null");
    const out = sql(`with a as (insert into auth.users (id, email) values (gen_random_uuid(), ${q(b.email)}) returning id),
      u as (insert into users (auth_user_id, full_name, phone, principal_type, status, email) select id, ${q(b.fullName)}, ${q(b.phone)}, 'partner', 'active', ${q(b.email)} from a returning id)
      insert into partners (user_id, company_id, category_id, partner_code, full_name, business_name, phone, email, status, org_unit_id, relationship_manager_id)
      select u.id, (select id from companies where deleted_at is null order by created_at limit 1), (select id from partner_categories where code = ${q(b.categoryCode)}), 'QP${RUN}', ${q(b.fullName)}, ${q(b.businessName)}, ${q(b.phone)}, ${q(b.email)}, 'prospect', ${b.orgUnitId ? q(b.orgUnitId) : "null"}, ${b.relationshipManagerEmployeeId ? q(b.relationshipManagerEmployeeId) : "null"}
      from u returning id`).split(/\s+/)[0];
    partnerId = out;
    return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ data: { partnerId: out, userId: "x", email: b.email, status: "prospect" } }) });
  });
  await pg.route("**/storage/v1/object/**", async (route) => {
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ Key: "partner-documents/x", Id: "x" }) });
  });
  const next = () => pg.getByRole("button", { name: /^Next/ });
  const L = (x) => new RegExp("^" + x.replace(/[.*+?^${}()|[\]\\]/g, (m) => "\\" + m) + "(\\s\\*)?$");
  const fill = (label, value) => pg.getByLabel(L(label)).first().fill(value);

  await go("/partners", 3500);
  await pg.getByRole("button", { name: /Create Partner/ }).first().click(); await pg.waitForTimeout(1500);
  say(new URL(pg.url()).pathname === "/partners/new" && await pg.getByRole("dialog").count() === 0, "Create Partner opens as its own page (/partners/new), not a pop-up");
  const stages = (await pg.getByRole("navigation", { name: "Partner form stages" }).innerText()).replace(/\s+/g, " ");
  say(["Account", "Personal details", "Occupation", "Territory", "References", "Bank & PAN", "Commission", "Documents", "Assign & declare", "Review"].every((x) => stages.includes(x)), `all stage names are on top (${stages})`);

  // account
  await next().click(); await pg.waitForTimeout(400);
  say(/Enter the partner's full name/.test(await body(pg)) && /Pick the partner category/.test(await body(pg)), "an empty account step says what is missing");
  await fill("Full name", NAME); await fill("Mobile number", PHONE); await fill("Email", EMAIL);
  await pg.getByText("Select category").click(); await pg.waitForTimeout(300);
  await pg.getByRole("option", { name: "Channel Partner", exact: true }).click();
  await next().click(); await pg.waitForTimeout(500);
  say(/Step 2 of 10/.test(await body(pg)), "valid account → step 2 (Personal details)");

  // personal (the partner application's own questions)
  const t2 = await body(pg);
  say(/Preferred name/.test(t2) && /Date of birth/.test(t2) && /Current residential address/.test(t2) && !/Father's name/.test(t2), "step 2 asks the partner application's personal questions (channel version)");
  await next().click(); await pg.waitForTimeout(400);
  say(/Required/.test(await body(pg)), "required answers are enforced (address, state, city)");
  await fill("Preferred name (optional)", "Ravi"); await fill("Date of birth (if required for eligibility)", "1985-06-15");
  await fill("Alternate / emergency contact number", "9811122233");
  await fill("Current residential address", "12 MG Road, Palasia");
  await pg.getByLabel(L("State")).first().click(); await pg.getByRole("option", { name: "Madhya Pradesh", exact: true }).click();
  await fill("City", "Indore");
  await next().click(); await pg.waitForTimeout(500);
  // occupation
  await fill("Current occupation / business", "Property dealer"); await fill("Business / firm name (if any)", "Kumar Realty");
  await fill("Total work experience (years)", "9").catch(() => {});
  await next().click(); await pg.waitForTimeout(500);
  // territory
  await fill("Service area", "Indore and Dewas"); await fill("Expected monthly lead referrals", "20");
  await next().click(); await pg.waitForTimeout(500);
  // references
  await fill("Reference 1 — name", "Rakesh Verma"); await fill("Mobile number", "9877700011").catch(() => {});
  await next().click(); await pg.waitForTimeout(500);
  // bank
  await fill("Account holder name", NAME); await fill("Bank name", "HDFC Bank"); await fill("Account number", ACCT);
  await fill("IFSC code", "hdfc0001234"); await fill("PAN (where legally required for tax reporting)", PAN);
  await pg.screenshot({ path: SHOTS + "pc-bank.png" });
  await next().click(); await pg.waitForTimeout(500);
  // commission
  await fill("Preferred commission (% of eligible revenue) — non-binding", "1.5");
  await next().click(); await pg.waitForTimeout(500);
  // documents
  say(/8\. Documents checklist/.test(await body(pg)) && await pg.getByRole("group", { name: "Documents received" }).count() === 1, "the Documents step is the paper form's documents checklist");
  await pg.getByRole("group", { name: "Documents received" }).getByLabel("Identity proof", { exact: true }).check();
  await pg.getByRole("group", { name: "Documents received" }).getByLabel("PAN / tax details", { exact: true }).check();
  await next().click(); await pg.waitForTimeout(600);

  // assign: branch first, then only Relationship Managers
  say(/1\. Branch/.test(await body(pg)) && /2\. Relationship Manager/.test(await body(pg)), "the last-but-one step shows Branch first, then Relationship Manager");
  const rmBox = pg.getByTestId("assign-partner-rm");
  const opts = async () => (await pg.getByRole("option").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());
  await rmBox.getByText("No RM assigned").click(); await pg.waitForTimeout(400);
  const all = await opts();
  say(all.some((o) => o.startsWith("Relationship Mgr 1")) && all.some((o) => o.startsWith("Relationship Mgr 2")) && !all.some((o) => /Platform Super Admin/.test(o)), `only Relationship Managers are offered (${all.join(" | ")})`);
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(200);
  await rmBox.getByText("Any branch").click(); await pg.waitForTimeout(300);
  await pg.getByRole("option", { name: /Indore Branch/ }).first().click(); await pg.waitForTimeout(400);
  await rmBox.getByText("No RM assigned").click(); await pg.waitForTimeout(400);
  const indore = await opts();
  say(indore.length === 1 && indore[0].startsWith("Relationship Mgr 1"), `after choosing the branch Indore, only its RM is offered (${indore.join(" | ")})`);
  await pg.screenshot({ path: SHOTS + "pc-assign.png" });
  await pg.getByRole("option").first().click(); await pg.waitForTimeout(300);
  await pg.getByRole("button", { name: /Show RMs from every branch/ }).click(); await pg.waitForTimeout(300);
  say(/2 Relationship Managers in all branches/.test(await body(pg)), "'Show RMs from every branch' widens the list again");
  await pg.getByLabel(/I declare that the information provided is true/).check();
  await pg.getByLabel(/I authorise Borofirst to verify/).check();
  await next().click(); await pg.waitForTimeout(600);

  // review + create
  let t = await body(pg);
  say(/Step 10 of 10/.test(t) && t.includes(NAME) && t.includes("Kumar Realty") && t.includes("Relationship Mgr 1") && t.includes("Indore Branch"), "the review page shows the whole form with the chosen branch and RM");
  say(/•+9012/.test(t) && !t.includes(ACCT), "the bank account number is masked on the review page");
  await pg.getByRole("button", { name: /Create partner/ }).click(); await pg.waitForTimeout(4500);
  t = await body(pg);
  say(/Partner account created/.test(t) && t.includes(EMAIL), "the page confirms the partner and shows the sign-in details");
  say(/full partner form is saved/.test(t), "…and that the full form is saved on the partner");
  await pg.screenshot({ path: SHOTS + "pc-done.png" });

  const p = sql(`select coalesce(p.alternate_phone,'-'), coalesce(p.pan,'-'), coalesce(p.address_line1,'-'), coalesce((select name from states where id = p.state_id),'-'), coalesce(p.business_name,'-'), coalesce(ou.name,'-'), coalesce(u.full_name,'-'), coalesce(p.application_form->>'account_number','-'), coalesce(p.application_form->>'service_area','-'), coalesce(p.application_form->>'docs_received','-')
                 from partners p left join org_units ou on ou.id = p.org_unit_id left join employees e on e.id = p.relationship_manager_id left join users u on u.id = e.user_id where p.id = '${partnerId}'`).replace(/\r/g, "").split("\t");
  say(p[0] === "9811122233" && p[1] === PAN && p[2] === "12 MG Road, Palasia" && p[3] === "Madhya Pradesh" && p[4] === "Kumar Realty", `partner columns are filled: alt mobile, PAN, address, state, business (${p.slice(0, 5).join(" | ")})`);
  say(p[5] === "Indore Branch" && p[6] === "Relationship Mgr 1", `branch and Relationship Manager are on the partner (${p[5]} / ${p[6]})`);
  say(/•+9012/.test(p[7]) && p[8] === "Indore and Dewas", "the whole form is kept on the partner, with the account number masked");
  const bank = sql(`select account_holder_name, bank_name, account_number, ifsc_code, is_primary from partner_bank_accounts where partner_id = '${partnerId}'`).replace(/\r/g, "").split("\t");
  say(bank[2] === ACCT && bank[3] === "HDFC0001234" && bank[4] === "t", "the bank account is saved as the partner's primary payout account");
  say(p[9] === "Identity proof|PAN / tax details", `the documents checklist is kept on the partner (${p[9]})`);
} catch (e) {
  say(false, String(e.message).split("\n").slice(0, 3).join(" "));
} finally {
  try {
    sql(`delete from documents where partner_id = '${partnerId || "00000000-0000-0000-0000-000000000000"}';
         delete from partner_bank_accounts where partner_id = '${partnerId || "00000000-0000-0000-0000-000000000000"}';
         update partners set deleted_at = now() where partner_code = 'QP${RUN}';
         update users set deleted_at = now(), status = 'inactive' where email = '${EMAIL}';`);
  } catch (e) { console.log("cleanup:", e.message.slice(0, 160)); }
  await browser.close(); stopServer();
}
const bad = results.filter((r) => !r).length;
console.log(`\n${results.length - bad} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
