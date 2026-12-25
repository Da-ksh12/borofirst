/**
 * The invoice screens on a database that has NOT had release/13 yet (what live is today):
 * the form still works, the extras stay off, and the sheet still prints.
 *
 *   QA_DB=bf_pre PGRST=http://127.0.0.1:3197 node scripts/qa/flows-invoice-pre.mjs
 */
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";
const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-5);

startServer(4196);
const browser = await launch();
const { pg, log, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base: "http://localhost:4196" });
const wait = (ms = 700) => pg.waitForTimeout(ms);
try {
  const bank = sql(`insert into lenders (code, name, legal_name, lender_type) values ('PR${RUN}', 'Pre Bank ${RUN}', 'Pre Bank Limited', 'bank') returning id`).split(/\s+/)[0];
  await go("/invoices/new", 2500);
  const t = (await pg.locator("main").innerText()).replace(/\s+/g, " ");
  say(/release\/13-INVOICE-TEMPLATE\.sql/.test(t) && !/Reverse charge applicable/.test(t), "extras are off, with a note saying which file switches them on");
  await pg.getByRole("combobox").filter({ hasText: /Select the bank/ }).click(); await wait(400);
  await pg.getByRole("option", { name: new RegExp(`Pre Bank ${RUN}`) }).click(); await wait(500);
  await pg.getByLabel("Bank's GSTIN").fill("27AABCL5046R1Z5"); await wait(400);
  await pg.getByRole("button", { name: /add a line by hand/i }).click(); await wait(300);
  await pg.getByLabel("Line description").fill("Commission for December");
  await pg.getByLabel("Line amount").fill("5000");
  await wait(400);
  say(((await pg.getByLabel("Tax summary").innerText()).replace(/\s+/g, " ")).includes("IGST @ 18% ₹900.00"), "another state gives IGST");
  await pg.getByRole("button", { name: /save draft/i }).click(); await wait(3500);
  say(/\/invoices\/[0-9a-f-]{36}$/.test(pg.url()), `draft saved on the old database: ${pg.url()}`);
  const row = sql(`select taxable_amount||'|'||igst_amount||'|'||total_amount from invoices where lender_id='${bank}'`);
  say(row === "5000.00|900.00|5900.00", `amounts saved: ${row}`);
  const invoiceUrl = pg.url().replace("http://localhost:4196", "");
  await go("/invoices", 2200);
  await pg.getByRole("button", { name: /billing details/i }).click(); await wait(1200);
  say(await pg.getByLabel("Invoice series").isDisabled(), "Billing details: the series is switched off until the database update");
  say(/release\/13-INVOICE-TEMPLATE\.sql/.test(await pg.getByRole("dialog").innerText()), "and says which file switches it on");
  await pg.keyboard.press("Escape");
  await go(invoiceUrl, 2000);
  const paper = (await pg.locator("article").first().innerText()).replace(/\s+/g, " ").toLowerCase();
  for (const part of ["draft invoice", "igst @ 18%", "900.00", "5,900.00", "canara bank", "pre bank limited"]) say(paper.includes(part), `sheet shows "${part}"`);
  await pg.screenshot({ path: SHOTS + "invoice-pre.png" });
  say(log.http.length === 0 && log.errors.length === 0, `no errors${log.http[0] ? ": " + log.http[0].path + " " + log.http[0].resBody.slice(0, 160) : log.errors[0] ?? ""}`);
} catch (e) {
  say(false, String(e.message).split("\n").slice(0, 3).join(" "));
  await pg.screenshot({ path: SHOTS + "invoice-pre-fail.png" });
}
await browser.close(); stopServer();
console.log(`\n${results.filter(Boolean).length} passed, ${results.filter((r) => !r).length} failed`);
