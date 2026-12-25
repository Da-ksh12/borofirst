/**
 * Before 16-BANK-INVOICING-AND-SLABS.sql: the Bank Master still works. The Invoicing tab says what to run,
 * a policy without slabs saves, a policy with slabs explains what is missing instead of failing, and the
 * new-invoice screen keeps remembering the bank's details from its last invoice.
 *
 *   QA_DB=bf_pre PGRST=http://127.0.0.1:3197 node scripts/qa/flows-bank-master-legacy.mjs
 */
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-6);
const CODE = `QLB${RUN}`, NAME = `QA Legacy Bank ${RUN}`;
const q1 = (s) => sql(s, "bf_pre").split("\n")[0];

sql(`insert into lenders (code, name, legal_name, lender_type, is_empanelled, empanelled_on) values ('${CODE}', '${NAME}', '${NAME} Limited', 'bank', true, current_date);`, "bf_pre");
const LID = q1(`select id from lenders where code = '${CODE}'`);
startServer(4199);
const browser = await launch();
const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base: "http://localhost:4199" });
const wait = (ms = 700) => pg.waitForTimeout(ms);
const body = async () => (await pg.locator("body").innerText()).replace(/\s+/g, " ");
const popup = () => pg.locator("[role='dialog']").last();
const field = (root, label) => root.locator(`xpath=.//label[starts-with(normalize-space(.), "${label}")]/following-sibling::*[1]//input`).first();
const pick = async (root, label, optionText) => {
  await root.locator(`xpath=.//label[starts-with(normalize-space(.), "${label}")]/following-sibling::*[1]`).first().click();
  await wait(300);
  const items = pg.locator("[cmdk-item]");
  for (let i = 0; i < await items.count(); i++) {
    if ((await items.nth(i).innerText()).split("\n")[0].trim() === optionText) { await items.nth(i).click(); break; }
  }
  await wait(300);
};

try {
  await go(`/lenders/${LID}?tab=invoicing`, 2500);
  say(/release\/16-BANK-INVOICING-AND-SLABS\.sql/.test(await body()), "the Invoicing tab says which file to run");

  await go(`/lenders/${LID}?tab=policies`, 2200);
  await pg.getByRole("button", { name: /add product policy/i }).first().click(); await wait(900);
  let d = popup();
  await pick(d, "Product", "Home Loan");
  await d.locator(`xpath=.//label[starts-with(normalize-space(.), "Sub product")]/following-sibling::*[1]`).first().click(); await wait(300);
  await pg.locator("[cmdk-item]", { hasText: "Home Purchase Loan" }).first().click(); await wait(300);
  await field(d, "Minimum amount").fill("500000");
  await field(d, "Maximum amount").fill("5000000");
  await field(d, "Maximum FOIR").fill("55");
  await d.getByRole("button", { name: /add policy/i }).click(); await wait(1800);
  say(Number(q1(`select count(*) from lender_products where lender_id = '${LID}'`)) === 1, "a policy without slabs still saves");

  await pg.getByRole("button", { name: /add product policy/i }).first().click(); await wait(900);
  d = popup();
  await pick(d, "Product", "Home Loan");
  await d.locator(`xpath=.//label[starts-with(normalize-space(.), "Sub product")]/following-sibling::*[1]`).first().click(); await wait(300);
  await pg.locator("[cmdk-item]", { hasText: "Home Construction Loan" }).first().click(); await wait(300);
  await d.getByRole("button", { name: /add slab/i }).nth(0).click();
  await d.getByLabel("FOIR slabs, slab 1: monthly income from").fill("0");
  await d.getByLabel("FOIR slabs, slab 1: FOIR %").fill("50");
  await d.getByRole("button", { name: /add policy/i }).click(); await wait(1500);
  say(/release\/16-BANK-INVOICING-AND-SLABS\.sql/.test(await d.innerText()), "slabs on a database without the update are explained, not a crash");
  await d.getByRole("button", { name: /cancel/i }).click(); await wait(400);

  // re-open the saved policy: no slab data, everything else intact
  await pg.locator("tbody tr").first().click(); await wait(1200);
  d = popup();
  say((await field(d, "Maximum FOIR").inputValue()) === "55" && (await d.getByRole("button", { name: /add slab/i }).count()) === 3, "an old policy opens, with empty slab tables");
  await field(d, "Maximum FOIR").fill("58");
  await d.getByRole("button", { name: /save changes/i }).click(); await wait(1600);
  say(q1(`select max_foir_percent from lender_products where lender_id = '${LID}'`) === "58.0000", "and saves again");

  await go("/invoices/new", 2500);
  await pick(pg.locator("main"), "Bank", NAME);
  await wait(1000);
  say(!/Bank's billing office/.test(await body()) && /Bank's GSTIN/.test(await body()), "the new invoice works as before (no billing-office picker yet)");
  await go("/lenders/policies", 2500);
  say(/Sub product/.test(await body()), "the Policy Matrix opens with the Product and Sub product filters");
} catch (e) {
  say(false, "flow crashed: " + String(e).slice(0, 400));
  await pg.screenshot({ path: SHOTS + "bm-legacy-crash.png" }).catch(() => {});
} finally {
  try { sql(`delete from lenders where code = '${CODE}';`, "bf_pre"); } catch (e) { console.log("cleanup:", e.message.slice(0, 160)); }
  await browser.close();
  stopServer();
}
const bad = results.filter((r) => !r).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad ? 1 : 0);
