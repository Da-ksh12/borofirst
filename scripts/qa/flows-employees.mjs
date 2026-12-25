/** Employee Master end to end: directory, profile, each edit section, salary account. */
import { launch, openAs, startServer, stopServer, SHOTS, sql } from "./lib.mjs";
startServer(4189);
const browser = await launch();
const base = "http://localhost:4189";
const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok === true ? "PASS" : ok === false ? "FAIL" : "INFO"}  ${s}`); };
const dlg = (pg) => pg.locator("[role=dialog]").last();
const msgs = (root) => root.locator("p.text-danger, [role=alert]").allInnerTexts();
const ctl = (root, label) => root.locator(`xpath=.//label[starts-with(normalize-space(.), "${label}")]/following-sibling::*[1]`).first();
const inp = (root, label) => ctl(root, label).locator("xpath=self::input | self::textarea | .//input").first();

const EMAIL = "rm1@borofirst.test";
const empId = sql(`select e.id from employees e join users u on u.id=e.user_id where u.email='${EMAIL}'`);
sql(`update employees set pan=null, aadhaar_last4=null, date_of_birth=null, emergency_contact_phone=null, emergency_contact_name=null where id='${empId}'`);
sql(`delete from employee_bank_accounts where employee_id='${empId}'`);

const s = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 768, base });
const { pg, log, go } = s;
await go("/employees", 2200);
await pg.screenshot({ path: SHOTS + "emp-0-directory.png" });
const txt = await pg.evaluate(() => document.querySelector("main").innerText.replace(/\s+/g, " "));
say(/Current headcount/.test(txt) && /Employee Master/.test(txt), "directory loads with headcount stats: " + txt.slice(0, 140));
const rows = await pg.locator("main tbody tr").count();
say(rows > 5, `directory lists ${rows} employees`);
await pg.getByRole("tab", { name: /left the company/i }).or(pg.getByRole("button", { name: /left the company/i })).first().click().catch(() => {});

await go(`/employees/${empId}`, 2200);
await pg.screenshot({ path: SHOTS + "emp-1-profile.png" });
say(/Record completeness/.test(await pg.evaluate(() => document.body.innerText)), "profile page shows the completeness checklist");

// personal
await pg.getByRole("tab", { name: /personal/i }).click(); await pg.waitForTimeout(400);
await pg.getByRole("button", { name: /^edit$/i }).first().click(); await pg.waitForTimeout(500);
let d = dlg(pg);
await inp(d, "Date of birth").fill("2015-01-01");
await inp(d, "Personal email").fill("not-an-email");
await inp(d, "Emergency contact — phone").fill("123");
await d.getByRole("button", { name: /save changes/i }).click(); await pg.waitForTimeout(400);
const m1 = await msgs(d);
say(m1.some((m) => /under 16/.test(m)) && m1.some((m) => /valid email/.test(m)) && m1.some((m) => /phone/i.test(m)), "bad DOB / email / phone explained: " + JSON.stringify(m1));
await inp(d, "Date of birth").fill("1996-05-14");
await inp(d, "Personal email").fill("Rahul.Test@Gmail.com");
await inp(d, "Emergency contact — name").fill("Suresh (father)");
await inp(d, "Emergency contact — phone").fill("+91 98260 11122");
await inp(d, "Current address").fill("12 MG Road, Indore");
await d.getByRole("button", { name: /save changes/i }).click(); await pg.waitForTimeout(1500);
say(sql(`select date_of_birth||'|'||personal_email||'|'||emergency_contact_phone from employees where id='${empId}'`) === "1996-05-14|rahul.test@gmail.com|9826011122", "personal details saved & normalised: " + sql(`select date_of_birth||'|'||personal_email||'|'||emergency_contact_phone from employees where id='${empId}'`));

// statutory
await pg.getByRole("tab", { name: /statutory/i }).click(); await pg.waitForTimeout(400);
await pg.getByRole("button", { name: /^edit$/i }).first().click(); await pg.waitForTimeout(500);
d = dlg(pg);
await inp(d, "PAN").fill("abc123");
await inp(d, "UAN (PF)").fill("12345");
await d.getByRole("button", { name: /save changes/i }).click(); await pg.waitForTimeout(400);
const m2 = await msgs(d);
say(m2.some((m) => /PAN looks like/.test(m)) && m2.some((m) => /UAN is 12 digits/.test(m)), "bad PAN / UAN explained: " + JSON.stringify(m2));
await inp(d, "PAN").fill("abcde1234f");
await inp(d, "Aadhaar — last 4 digits").fill("9876");
await inp(d, "UAN (PF)").fill("100200300400");
await d.getByRole("button", { name: /save changes/i }).click(); await pg.waitForTimeout(1500);
say(sql(`select pan||'|'||aadhaar_last4||'|'||uan from employees where id='${empId}'`) === "ABCDE1234F|9876|100200300400", "statutory ids saved (PAN upper-cased)");

// bank
await pg.screenshot({ path: SHOTS + "emp-2-finance.png" });
await pg.getByRole("button", { name: /add account/i }).first().click(); await pg.waitForTimeout(500);
d = dlg(pg);
await inp(d, "Account number").fill("12AB");
await inp(d, "IFSC code").fill("bad");
await d.getByRole("button", { name: /add account/i }).click(); await pg.waitForTimeout(400);
const m3 = await msgs(d);
say(m3.some((m) => /6 to 20 digits/.test(m)) && m3.some((m) => /IFSC is 11/.test(m)), "bad account / IFSC explained: " + JSON.stringify(m3));
await inp(d, "Bank name").fill("HDFC Bank");
await inp(d, "Account number").fill("50100012345678");
await inp(d, "IFSC code").fill("hdfc0001234");
await d.getByRole("button", { name: /add account/i }).click(); await pg.waitForTimeout(1500);
say(sql(`select ifsc_code||'|'||account_number||'|'||is_verified from employee_bank_accounts where employee_id='${empId}'`) === "HDFC0001234|50100012345678|false", "salary account saved (not verified)");
const masked = await pg.evaluate(() => document.querySelector("main").innerText);
say(/••••/.test(masked) && !/50100012345678/.test(masked), "account number is masked by default");
await pg.getByRole("button", { name: /show account number/i }).click(); await pg.waitForTimeout(200);
say(/50100012345678/.test(await pg.evaluate(() => document.querySelector("main").innerText)), "reveal shows the full number");
await pg.getByRole("button", { name: /mark verified/i }).click(); await pg.waitForTimeout(1200);
say(sql(`select is_verified from employee_bank_accounts where employee_id='${empId}'`) === "t", "verify works");
await pg.screenshot({ path: SHOTS + "emp-3-bank.png" });

// employment
await pg.getByRole("tab", { name: /employment/i }).click(); await pg.waitForTimeout(400);
await pg.getByRole("button", { name: /^edit$/i }).first().click(); await pg.waitForTimeout(500);
d = dlg(pg);
await inp(d, "Probation ends").fill("2000-01-01");
await d.getByRole("button", { name: /save changes/i }).click(); await pg.waitForTimeout(400);
say((await msgs(d)).some((m) => /Probation can't end before/.test(m)), "probation before joining is explained: " + JSON.stringify(await msgs(d)));
await pg.keyboard.press("Escape"); await pg.waitForTimeout(400);

// team
await pg.getByRole("tab", { name: /reporting line/i }).click(); await pg.waitForTimeout(800);
await pg.screenshot({ path: SHOTS + "emp-4-team.png" });
say(/Reports up to/.test(await pg.evaluate(() => document.querySelector("main").innerText)), "reporting line tab renders");

// remove bank
await pg.getByRole("tab", { name: /statutory/i }).click(); await pg.waitForTimeout(400);
await pg.getByRole("button", { name: /^remove$/i }).click(); await pg.waitForTimeout(300);
await pg.getByRole("alertdialog").getByRole("button", { name: /^remove$/i }).click(); await pg.waitForTimeout(1200);
say(sql(`select count(*) from employee_bank_accounts where employee_id='${empId}' and deleted_at is null`) === "0", "remove account works");

const real = log.errors.filter((e) => !e.startsWith("CONSOLE [app]"));
say(real.length === 0, "no JS errors: " + JSON.stringify(real));
say(log.http.filter((h) => h.status >= 500 || h.status === 300).length === 0, "no server errors: " + JSON.stringify(log.http.map((h) => h.status + " " + h.path)));
await browser.close(); stopServer();
console.log(`\n${results.filter((r) => r === true).length} passed, ${results.filter((r) => r === false).length} FAILED`);
