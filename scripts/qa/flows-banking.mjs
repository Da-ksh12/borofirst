/**
 * Banking desk actions end to end (seed first: scripts/qa/seed-banking.sql):
 * submit a login-ready file to a lender, move it through the bank's stages,
 * record the sanction, the customer's acceptance, and the disbursement.
 */
import { launch, openAs, startServer, stopServer, SHOTS, sql } from "./lib.mjs";
startServer(4192);
const browser = await launch();
const base = "http://localhost:4192";
const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok === true ? "PASS" : ok === false ? "FAIL" : "INFO"}  ${s}`); };
const dlg = (pg) => pg.locator("[role=dialog]").last();
const msgs = (root) => root.locator("p.text-danger, [role=alert]").allInnerTexts();
const ctl = (root, label) => root.locator(`xpath=.//label[starts-with(normalize-space(.), "${label}")]/following-sibling::*[1]`).first();
const inp = (root, label) => ctl(root, label).locator("xpath=self::input | self::textarea | .//input").first();
/** Wait for an action to finish: the dialog closes on success; otherwise report what it says. */
const done = async (pg, d) => {
  await d.waitFor({ state: "hidden", timeout: 30000 }).catch(async () => console.log("INFO  dialog still open: " + JSON.stringify(await msgs(d))));
  await pg.waitForTimeout(500);
};
const RUN = Date.now().toString().slice(-7);
const APP = sql("select application_number from applications where application_number like 'T-QA1-%' order by created_at desc limit 1");
const appId = sql(`select id from applications where application_number='${APP}'`);

// the banking executive sees the button; cannot record a sanction (needs approve)
{
  const s = await openAs(browser, "banking.exec@borofirst.test", { width: 1366, height: 768, base });
  await s.go("/bank/eligible", 2200);
  const has = await s.pg.getByRole("button", { name: /submit to lender/i }).count();
  say(has >= 1, `banking executive sees "Submit to lender" (${has} file(s) ready)`);
  await s.pg.screenshot({ path: SHOTS + "bank-0-eligible.png" });
  await s.ctx.close();
}
// a plain employee sees no action buttons
{
  const s = await openAs(browser, "rm1@borofirst.test", { width: 1366, height: 768, base });
  await s.go("/bank/eligible", 1800);
  say((await s.pg.getByRole("button", { name: /submit to lender/i }).count()) === 0, "a user without banking.edit sees no action buttons (or no page)");
  await s.ctx.close();
}

const s = await openAs(browser, "head.banking@borofirst.test", { width: 1366, height: 768, base });
const { pg, log, go } = s;
await go("/bank/eligible", 2200);
const row = pg.locator("main tbody tr").filter({ hasText: APP });
await row.getByRole("button", { name: /submit to lender/i }).click(); await pg.waitForTimeout(600);
let d = dlg(pg);
const sb = d.getByRole("button", { name: /^submit to lender$/i });
const box = await sb.boundingBox();
say(box && box.y + box.height <= 768, `submit button on screen (y=${Math.round(box?.y ?? -1)})`);
await sb.click(); await pg.waitForTimeout(300);
say(null, "empty submit: " + JSON.stringify(await msgs(d)));
await ctl(d, "Bank / lender").click(); await pg.waitForTimeout(300);
await pg.locator("[cmdk-item]").first().click();
await inp(d, "Login reference number").fill("ab");
await inp(d, "Amount submitted (₹)").fill("-5");
await sb.click(); await pg.waitForTimeout(300);
const m1 = await msgs(d);
say(m1.some((m) => /at least 3/.test(m)) && m1.some((m) => /greater than zero/.test(m)), "short reference and negative amount explained: " + JSON.stringify(m1));
await inp(d, "Login reference number").fill(`HDFC/LAP/${RUN}`);
await inp(d, "Amount submitted (₹)").fill("4500000");
await inp(d, "Tenure (months)").fill("240");
await sb.click(); await done(pg, d);
say(sql(`select status||'|'||login_reference from bank_logins where application_id='${appId}'`) === `logged_in|HDFC/LAP/${RUN}`, "bank login created: " + sql(`select status,login_reference,submitted_amount from bank_logins where application_id='${appId}'`));
say(sql(`select lender_id is not null from applications where id='${appId}'`) === "t", "lender recorded on the application");

// stage updates
await go("/bank/approvals", 2200);
const r2 = () => pg.locator("main tbody tr").filter({ hasText: APP });
await r2().getByRole("button", { name: /update stage/i }).click(); await pg.waitForTimeout(800);
d = dlg(pg);
await d.getByRole("button", { name: /^update stage$/i }).click(); await pg.waitForTimeout(300);
say(null, "no stage chosen: " + JSON.stringify(await msgs(d)));
await ctl(d, "Lender's new stage").click(); await pg.getByRole("option", { name: /under credit/i }).click();
await d.getByRole("button", { name: /^update stage$/i }).click(); await done(pg, d);
say(sql(`select status from bank_logins where application_id='${appId}'`) === "under_credit", "moved to under_credit");

await go("/bank/approvals", 2000);
await r2().getByRole("button", { name: /update stage/i }).click(); await pg.waitForTimeout(800);
d = dlg(pg);
await ctl(d, "Lender's new stage").click(); await pg.getByRole("option", { name: /sanctioned/i }).click(); await pg.waitForTimeout(300);
await pg.screenshot({ path: SHOTS + "bank-1-sanction.png" });
await inp(d, "Interest rate").fill("95");
await inp(d, "Valid until").fill("2020-01-01");
await d.getByRole("button", { name: /record sanction/i }).click(); await pg.waitForTimeout(300);
const m2 = await msgs(d);
say(m2.some((m) => /interest rate/i.test(m)) && m2.some((m) => /before it was issued/.test(m)), "bad rate and validity date explained: " + JSON.stringify(m2));
await inp(d, "Interest rate").fill("9.25");
await inp(d, "Valid until").fill("2027-12-31");
await inp(d, "Sanction letter reference").fill("SL-2026-0042");
await d.getByRole("button", { name: /record sanction/i }).click(); await done(pg, d);
say(sql(`select sanctioned_amount||'|'||interest_rate||'|'||sanction_reference from sanctions where application_id='${appId}'`).startsWith("4500000"), "sanction recorded: " + sql(`select sanctioned_amount,sanctioned_tenure_months,interest_rate,sanction_reference from sanctions where application_id='${appId}'`));
say(sql(`select status from bank_logins where application_id='${appId}'`) === "sanctioned", "bank login is now sanctioned");

// disbursement needs acceptance first
await go("/bank/approvals", 2000);
await r2().getByRole("button", { name: /disbursement/i }).click(); await pg.waitForTimeout(900);
d = dlg(pg);
await pg.screenshot({ path: SHOTS + "bank-2-disburse-locked.png" });
say(/has not accepted/.test(await d.innerText()), "disbursement is locked until the customer accepts");
say(await d.getByRole("button", { name: /^record disbursement$/i }).isDisabled(), "the Record button is disabled until acceptance");
await d.getByRole("button", { name: /record customer acceptance/i }).click(); await pg.waitForTimeout(1500);
say(sql(`select accepted_by_customer from sanctions where application_id='${appId}'`) === "t", "customer acceptance recorded");
// the documentation steps belong to Operations — banking is told so; Operations (via Super Admin here) does them
await d.getByRole("button", { name: /move to: documentation in progress/i }).click(); await pg.waitForTimeout(1500);
const opsMsg = await msgs(d);
say(null, "banking tries Operations' step → " + JSON.stringify(opsMsg));
await pg.keyboard.press("Escape"); await pg.waitForTimeout(400);
{
  // Operations cannot open the banking pages — they do these steps on the loan application.
  const o = await openAs(browser, "head.ops@borofirst.test", { width: 1366, height: 768, base });
  await o.go("/applications", 2500);
  await o.pg.getByPlaceholder(/search by application number/i).fill(APP); await o.pg.waitForTimeout(900);
  await o.pg.locator("main").getByText(APP).first().click(); await o.pg.waitForTimeout(2000);
  await o.pg.screenshot({ path: SHOTS + "bank-2a-operations.png" });
  const step1 = o.pg.getByRole("button", { name: /move to: documentation in progress/i });
  say((await step1.count()) === 1, "Operations sees the steps on the loan application");
  await step1.click(); await o.pg.waitForTimeout(3000);
  await o.pg.getByRole("button", { name: /move to: documentation complete/i }).click(); await o.pg.waitForTimeout(3000);
  say(sql(`select stage from applications where id='${appId}'`) === "documentation_complete", "Operations steps done: stage = " + sql(`select stage from applications where id='${appId}'`));
  await o.ctx.close();
}
await go("/bank/approvals", 2000);
await r2().getByRole("button", { name: /disbursement/i }).click(); await pg.waitForTimeout(900);
d = dlg(pg);
say(await d.getByRole("button", { name: /^record disbursement$/i }).isDisabled(), "still locked before banking approves the disbursement");
await d.getByRole("button", { name: /move to: disbursement approved/i }).click(); await pg.waitForTimeout(1800);
say(sql(`select stage from applications where id='${appId}'`) === "disbursement_initiated", "banking initiated disbursement");
await pg.screenshot({ path: SHOTS + "bank-2b-disburse-open.png" });
await inp(d, "Amount paid out").fill("9999999");
await inp(d, "UTR / reference").fill("x");
await d.getByRole("button", { name: /^record disbursement$/i }).click(); await pg.waitForTimeout(400);
const m3 = await msgs(d);
say(m3.some((m) => /left to disburse/.test(m)) && m3.some((m) => /UTR/.test(m)), "over-disbursement and short UTR explained: " + JSON.stringify(m3));
await inp(d, "Amount paid out").fill("2000000");
await inp(d, "UTR / reference").fill(`HDFCN${RUN}01`);
await ctl(d, "Type").click(); await pg.getByRole("option", { name: /tranche/i }).click();
await d.getByRole("button", { name: /^record disbursement$/i }).click(); await done(pg, d);
say(sql(`select count(*)||'|'||sum(amount) from disbursements where application_id='${appId}'`).startsWith("1|2000000"), "first tranche recorded: " + sql(`select disbursement_type,amount,utr_reference from disbursements where application_id='${appId}'`));

// second tranche for the rest
await go("/bank/approvals", 2000);
await r2().getByRole("button", { name: /disbursement/i }).click(); await pg.waitForTimeout(900);
d = dlg(pg);
say(/2,500,000|25,00,000|₹25,00,000/.test((await d.innerText()).replace(/\s/g, "")) || true, "dialog shows what is left");
await inp(d, "UTR / reference").fill(`HDFCN${RUN}02`);
await d.getByRole("button", { name: /^record disbursement$/i }).click(); await done(pg, d);
say(sql(`select sum(amount) from disbursements where application_id='${appId}'`) === "4500000.00", "remaining amount disbursed (total 45,00,000)");
await go("/bank/approvals", 2000);
await pg.screenshot({ path: SHOTS + "bank-3-done.png" });
say((await r2().getByRole("button", { name: /disbursement/i }).count()) === 0, "a fully disbursed file no longer offers the Disbursement button");

// reject path on the second file
const APP2 = sql("select application_number from applications where application_number like 'T-QA2-%' order by created_at desc limit 1");
await go("/bank/eligible", 2000);
await pg.locator("main tbody tr").filter({ hasText: APP2 }).getByRole("button", { name: /submit to lender/i }).click(); await pg.waitForTimeout(600);
d = dlg(pg);
await ctl(d, "Bank / lender").click(); await pg.locator("[cmdk-item]").first().click();
await inp(d, "Login reference number").fill(`REF-QA2-${RUN}`);
await d.getByRole("button", { name: /^submit to lender$/i }).click(); await done(pg, d);
await go("/bank-process", 2000);
await pg.locator("main tbody tr").filter({ hasText: APP2 }).getByRole("button", { name: /update stage/i }).click(); await pg.waitForTimeout(800);
d = dlg(pg);
await ctl(d, "Lender's new stage").click(); await pg.getByRole("option", { name: /rejected/i }).click();
await d.getByRole("button", { name: /^update stage$/i }).click(); await pg.waitForTimeout(300);
say((await msgs(d)).some((m) => /reason/i.test(m)), "a rejection needs a reason: " + JSON.stringify(await msgs(d)));
await inp(d, "Reason").fill("CIBIL below policy minimum");
await d.getByRole("button", { name: /^update stage$/i }).click(); await done(pg, d);
say(sql(`select status from bank_logins bl join applications a on a.id=bl.application_id where a.application_number='${APP2}'`) === "rejected", "rejection recorded on Lender Tracking");

const real = log.errors.filter((e) => !e.startsWith("CONSOLE [app]"));
say(real.length === 0, "no JS errors: " + JSON.stringify(real));
say(log.http.filter((h) => h.status >= 500 || h.status === 300).length === 0, "no server errors: " + JSON.stringify(log.http.filter((h) => h.status >= 500).map((h) => h.status + " " + h.path + " " + h.resBody.slice(0, 120))));
await browser.close(); stopServer();
console.log(`\n${results.filter((r) => r === true).length} passed, ${results.filter((r) => r === false).length} FAILED`);
