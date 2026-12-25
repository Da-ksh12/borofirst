/**
 * Bank Master end to end against the real stack: create a lender with bad data
 * (explained), create it properly, add a contact, a product policy and a
 * location, check the go-live checklist moves, edit, deactivate, delete.
 */
import { launch, openAs, startServer, stopServer, SHOTS, sql } from "./lib.mjs";
startServer(4187);
const browser = await launch();
const base = "http://localhost:4187";
const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok === true ? "PASS" : ok === false ? "FAIL" : "INFO"}  ${s}`); };
const dlg = (pg) => pg.locator("[role=dialog]").last();
const msgs = (root) => root.locator("p.text-danger, [role=alert]").allInnerTexts();
const inp = (root, label) => ctl(root, label).locator("xpath=self::input | .//input").first();
const ctl = (root, label) => root.locator(`xpath=.//label[starts-with(normalize-space(.), "${label}")]/following-sibling::*[1]`).first();

const s = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 768, base });
const { pg, log, go } = s;
await go("/lenders", 1800);
await pg.screenshot({ path: SHOTS + "lender-0-empty.png" });
const emptyText = await pg.evaluate(() => document.querySelector("main").innerText.replace(/\s+/g, " "));
say(/No banks or lenders yet/.test(emptyText), "empty Bank Master explains what to do: " + (emptyText.match(/No banks or lenders yet.{0,90}/) || [""])[0]);

await pg.getByRole("button", { name: /new bank/i }).first().click(); await pg.waitForTimeout(600);
let d = dlg(pg);
const btn = d.getByRole("button", { name: /add to bank master/i });
const box = await btn.boundingBox();
say(box && box.y + box.height <= 768, `submit button on screen at 1366x768 (y=${Math.round(box?.y ?? -1)})`);
await btn.click(); await pg.waitForTimeout(300);
say(null, "empty submit: " + JSON.stringify(await msgs(d)));
await d.getByPlaceholder("HDFC", { exact: true }).fill("hdfc bank");
await d.getByPlaceholder("HDFC Bank", { exact: true }).fill("HDFC Bank");
await d.getByPlaceholder("www.hdfc.com", { exact: true }).fill("not a site");
await inp(d, "Payout cycle").fill("0");
await btn.click(); await pg.waitForTimeout(300);
const m1 = await msgs(d);
say(m1.some((m) => /letters, numbers/.test(m)) && m1.some((m) => /valid website/.test(m)) && m1.some((m) => /1 and 365/.test(m)), "bad code / website / payout days are each explained: " + JSON.stringify(m1));
await d.getByPlaceholder("HDFC", { exact: true }).fill("HDFC");
await d.getByPlaceholder("www.hdfc.com", { exact: true }).fill("www.hdfc.com");
await d.getByPlaceholder("https://partner.hdfc.com", { exact: true }).fill("partner.hdfc.com");
await inp(d, "Payout cycle").fill("30");
await d.getByRole("switch").first().click();   // empanelled → date defaults to today
await pg.waitForTimeout(200);
await d.locator("input[type=date]").nth(1).fill("2030-03-31");
await btn.click(); await pg.waitForTimeout(1500);
const row = sql("select code,name,lender_type,website,login_portal_url,is_empanelled,default_payout_cycle_days,agreement_valid_till from lenders where code='HDFC'");
say(!!row, "lender saved: " + row);
say(/\/lenders\//.test(pg.url()), "opens the new lender's profile page: " + new URL(pg.url()).pathname);
await pg.waitForTimeout(800);
await pg.screenshot({ path: SHOTS + "lender-1-profile.png" });
const check0 = await pg.locator("aside[aria-label='Go-live checklist']").innerText();
say(/1\/6|2\/6/.test(check0), "checklist starts partly done: " + check0.replace(/\s+/g, " ").slice(0, 120));

// contact
await pg.getByRole("tab", { name: /contacts/i }).click(); await pg.waitForTimeout(500);
await pg.getByRole("button", { name: /add contact/i }).first().click(); await pg.waitForTimeout(500);
d = dlg(pg);
await d.getByRole("button", { name: /add contact/i }).click(); await pg.waitForTimeout(300);
say(null, "empty contact submit: " + JSON.stringify(await msgs(d)));
await ctl(d, "Role").click(); await pg.getByRole("option", { name: "Regional RM" }).click();
await d.getByPlaceholder("Amit Verma", { exact: true }).fill("Amit Verma");
await d.getByPlaceholder("98260 11122", { exact: true }).fill("12345");
await d.getByPlaceholder("amit.verma@bank.com", { exact: true }).fill("amit@");
await d.getByRole("button", { name: /add contact/i }).click(); await pg.waitForTimeout(300);
say((await msgs(d)).length >= 2, "bad phone and email explained: " + JSON.stringify(await msgs(d)));
await d.getByPlaceholder("98260 11122", { exact: true }).fill("98260 11122");
await d.getByPlaceholder("amit.verma@bank.com", { exact: true }).fill("amit.verma@hdfc.com");
await d.getByRole("switch").click();
await d.getByRole("button", { name: /add contact/i }).click(); await pg.waitForTimeout(1200);
say(!!sql("select 1 from lender_contacts where full_name='Amit Verma' and is_primary"), "contact saved as primary: " + sql("select contact_role,phone,email from lender_contacts where full_name='Amit Verma'"));

// policy
await pg.getByRole("tab", { name: /products/i }).click(); await pg.waitForTimeout(500);
await pg.getByRole("button", { name: /add product policy/i }).first().click(); await pg.waitForTimeout(500);
d = dlg(pg);
const pbtn = d.getByRole("button", { name: /add policy/i });
const pbox = await pbtn.boundingBox();
say(pbox && pbox.y + pbox.height <= 768, `policy button on screen (y=${Math.round(pbox?.y ?? -1)})`);
await pbtn.click(); await pg.waitForTimeout(300);
say(null, "empty policy submit: " + JSON.stringify(await msgs(d)));
await ctl(d, "Product").click(); await pg.waitForTimeout(300);
await pg.locator("[cmdk-item]").first().click();
await pg.waitForTimeout(300);
await ctl(d, "Sub product").click(); await pg.waitForTimeout(300);
await pg.locator("[cmdk-item]").first().click();
await inp(d, "Minimum amount").fill("900000");
await inp(d, "Maximum amount").fill("500000");
await inp(d, "Minimum CIBIL score").fill("950");
await inp(d, "Maximum LTV").fill("120");
await pbtn.click(); await pg.waitForTimeout(300);
const m2 = await msgs(d);
say(m2.some((m) => /Maximum amount can't be less/.test(m)) && m2.some((m) => /CIBIL/.test(m)) && m2.some((m) => /LTV/.test(m)), "range errors explained: " + JSON.stringify(m2));
await inp(d, "Maximum amount").fill("5000000");
await inp(d, "Minimum CIBIL score").fill("700");
await inp(d, "Maximum LTV").fill("80");
await inp(d, "Maximum FOIR").fill("60");
await inp(d, "Interest from").fill("8.5");
await inp(d, "Interest up to").fill("11.5");
await inp(d, "Login → sanction").fill("7");
await pbtn.click(); await pg.waitForTimeout(1500);
say(!!sql("select 1 from lender_products lp join lenders l on l.id=lp.lender_id where l.code='HDFC' and lp.min_cibil_score=700"), "policy saved: " + sql("select min_amount,max_amount,max_ltv_percent,interest_rate_min,login_to_sanction_tat_days from lender_products lp join lenders l on l.id=lp.lender_id where l.code='HDFC'"));
await pg.screenshot({ path: SHOTS + "lender-2-policies.png" });

// location
await pg.getByRole("tab", { name: /locations/i }).click(); await pg.waitForTimeout(500);
await pg.getByRole("button", { name: /add location/i }).first().click(); await pg.waitForTimeout(500);
d = dlg(pg);
await d.getByRole("button", { name: /add location/i }).click(); await pg.waitForTimeout(300);
say(null, "location with no state: " + JSON.stringify(await msgs(d)));
await ctl(d, "State").click(); await pg.getByRole("option").first().click();
await d.getByRole("button", { name: /add location/i }).click(); await pg.waitForTimeout(1200);
say(!!sql("select 1 from lender_coverage c join lenders l on l.id=c.lender_id where l.code='HDFC'"), "location saved");
await pg.screenshot({ path: SHOTS + "lender-3-locations.png" });

await pg.getByRole("tab", { name: /payout/i }).click(); await pg.waitForTimeout(1200);
await pg.screenshot({ path: SHOTS + "lender-4-payout.png" });
const check1 = await pg.locator("aside[aria-label='Go-live checklist']").innerText();
say(/4\/6|5\/6/.test(check1), "checklist progressed: " + check1.replace(/\s+/g, " ").slice(0, 60));

// edit + deactivate
await pg.getByRole("button", { name: /^edit$/i }).click(); await pg.waitForTimeout(500);
d = dlg(pg);
await d.getByPlaceholder("HDFC Bank Limited", { exact: true }).fill("HDFC Bank Limited");
await d.getByRole("button", { name: /save changes/i }).click(); await pg.waitForTimeout(1200);
say(sql("select legal_name from lenders where code='HDFC'") === "HDFC Bank Limited", "edit saved");
await pg.getByRole("button", { name: /deactivate/i }).click(); await pg.waitForTimeout(1000);
say(sql("select is_active from lenders where code='HDFC'") === "f", "deactivate works");

// duplicate code on a second lender
await go("/lenders", 1500);
await pg.getByRole("button", { name: /new bank/i }).first().click(); await pg.waitForTimeout(500);
d = dlg(pg);
await d.getByPlaceholder("HDFC", { exact: true }).fill("hdfc"); await d.getByPlaceholder("HDFC Bank", { exact: true }).fill("Another HDFC");
await d.getByRole("button", { name: /add to bank master/i }).click(); await pg.waitForTimeout(1200);
say(null, "duplicate code → " + JSON.stringify(await msgs(d)));
await pg.keyboard.press("Escape"); await pg.waitForTimeout(400);

// list + directory + matrix pages
await pg.screenshot({ path: SHOTS + "lender-5-list.png" });
await go("/lenders/contacts", 1500); await pg.screenshot({ path: SHOTS + "lender-6-contacts.png" });
say(/Amit Verma/.test(await pg.evaluate(() => document.querySelector("main").innerText)), "Bank Employee Master shows the contact");
await go("/lenders/policies", 1500); await pg.screenshot({ path: SHOTS + "lender-7-matrix.png" });
say(/Home|Loan|Product/i.test(await pg.evaluate(() => document.querySelector("main").innerText)), "Policy Matrix loads");

// delete
await go("/lenders", 1500);
await pg.getByText("HDFC Bank").first().click(); await pg.waitForTimeout(900);
await pg.getByRole("button", { name: /^delete$/i }).click(); await pg.waitForTimeout(400);
await pg.getByRole("alertdialog").getByRole("button", { name: /^delete$/i }).click(); await pg.waitForTimeout(1200);
say(sql("select count(*) from lenders where code='HDFC' and deleted_at is null") === "0", "delete works (soft delete)");
const real = log.errors.filter((e) => !e.startsWith("CONSOLE [app]"));
say(real.length === 0, "no JS errors: " + JSON.stringify(real));
say(log.http.filter((h) => h.status >= 500 || h.status === 300).length === 0, "no server errors: " + JSON.stringify(log.http.map((h) => h.status + " " + h.path)));
await browser.close(); stopServer();
console.log(`\n${results.filter((r) => r === true).length} passed, ${results.filter((r) => r === false).length} FAILED`);
