/**
 * Drive the real New Lead / New Product / New Branch forms against the real
 * backend and report what a user would see. Screenshots go to SHOTS.
 *   node scripts/qa/flows-forms.mjs [leads|products|branches|all]
 */
import { launch, openAs, startServer, stopServer, mark, SHOTS, sql } from "./lib.mjs";
const which = process.argv[2] ?? "all";
startServer(4182);
const browser = await launch();
const base = "http://localhost:4182";
const results = [];
const say = (ok, s) => { results.push([ok, s]); console.log(`${ok === true ? "PASS" : ok === false ? "FAIL" : "INFO"}  ${s}`); };

const dlg = (pg) => pg.locator("[role=dialog]").last();
const ctl = (root, label) => root.locator(`xpath=.//label[starts-with(normalize-space(.), "${label}")]/following-sibling::*[1]`).first();
async function pickSelect(pg, root, label, optionText) {
  await ctl(root, label).click();
  await pg.getByRole("option", { name: optionText, exact: false }).first().click();
}
async function pickCombo(pg, root, label, text) {
  await ctl(root, label).click();
  await pg.waitForTimeout(250);
  const item = pg.locator("[cmdk-item]").filter({ hasText: text }).first();
  await item.click();
}
const msgs = (root) => root.locator("p.text-danger, [role=alert]").allInnerTexts();
const toastsSince = (log, n) => log.toasts.slice(n);

// ───────────────────────── LEADS ─────────────────────────
if (which === "all" || which === "leads") {
  const s = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 768, base });
  const { pg, log, go } = s;
  await go("/leads", 1500);
  await pg.getByRole("button", { name: /new lead/i }).first().click();
  await pg.waitForTimeout(700);
  const d = dlg(pg);
  const btn = d.getByRole("button", { name: /create lead/i });
  const box = await btn.boundingBox();
  say(box && box.y + box.height <= 768, `Create Lead button is on screen at 1366x768 (y=${Math.round(box?.y ?? -1)}, h=${Math.round(box?.height ?? 0)})`);
  await pg.screenshot({ path: SHOTS + "lead-1-open.png" });

  await btn.click();
  await pg.waitForTimeout(400);
  say(null, "empty submit shows: " + JSON.stringify(await msgs(d)));

  await d.getByPlaceholder("Arjun").fill("Rohan");
  await d.getByPlaceholder("Sharma").fill("Verma");
  await d.getByPlaceholder("9876543210").fill("+91 98260-11122");
  await d.getByPlaceholder("example@email.com").fill("not-an-email");
  await btn.click(); await pg.waitForTimeout(300);
  say((await msgs(d)).some((m) => /valid email/i.test(m)), "bad email is explained: " + JSON.stringify((await msgs(d)).filter((m) => /email/i.test(m))));
  await d.getByPlaceholder("example@email.com").fill("rohan@example.com");

  await pickSelect(pg, d, "Source", "");
  // product + amount outside range will be tested after products exist
  await d.getByPlaceholder("500000").fill("750000");
  await d.getByPlaceholder("Indore, MP").fill("Indore");
  await btn.click(); await pg.waitForTimeout(300);
  say((await msgs(d)).some((m) => /permission/i.test(m)), "consent is required: " + JSON.stringify(await msgs(d)));
  await d.locator("input[type=checkbox]").check();
  const m0 = mark(log); const t0 = log.toasts.length;
  await btn.click(); await pg.waitForTimeout(1500);
  const row = sql("select first_name||' '||last_name, phone, email, requested_amount, consent_confirmed, is_duplicate from leads where phone='9826011122' order by created_at desc limit 1");
  say(!!row, `lead saved in the database: ${row || "NOT FOUND"}`);
  say(null, "toasts: " + JSON.stringify(toastsSince(log, t0)) + " http: " + JSON.stringify(log.http.slice(m0.http).map((x) => `${x.status} ${x.path} ${x.resBody.slice(0, 100)}`)));
  say(await dlg(pg).count() === 0, "dialog closes after saving");

  // duplicate phone → still allowed, flagged
  await pg.getByRole("button", { name: /new lead/i }).first().click(); await pg.waitForTimeout(500);
  const d2 = dlg(pg);
  await d2.getByPlaceholder("Arjun").fill("Rohan"); await d2.getByPlaceholder("Sharma").fill("Verma");
  await d2.getByPlaceholder("9876543210").fill("9826011122");
  await pickSelect(pg, d2, "Source", "");
  await d2.locator("input[type=checkbox]").check();
  await d2.getByRole("button", { name: /create lead/i }).click(); await pg.waitForTimeout(1500);
  const dup = sql("select count(*), bool_or(is_duplicate) from leads where phone='9826011122'");
  say(null, `same phone twice → ${dup} (count, any flagged duplicate)`);

  // open the lead → edit
  await go("/leads?q=Rohan", 1500);
  await pg.getByText("Rohan Verma").first().click(); await pg.waitForTimeout(800);
  await pg.screenshot({ path: SHOTS + "lead-2-drawer.png" });
  const editBtn = pg.getByRole("button", { name: /^edit/i }).first();
  if (await editBtn.count()) {
    await editBtn.click(); await pg.waitForTimeout(600);
    const e = dlg(pg);
    const pan = e.getByPlaceholder("ABCDE1234F");
    await pan.fill("abcde1234f");
    await e.getByRole("button", { name: /save changes/i }).click(); await pg.waitForTimeout(1200);
    const p = sql("select pan from leads where phone='9826011122' and pan is not null limit 1");
    say(p === "ABCDE1234F", `lower-case PAN typed → saved as "${p}"`);
    await pg.screenshot({ path: SHOTS + "lead-3-after-edit.png" });
  } else say(false, "no Edit button in the lead drawer");
  { const real = log.errors.filter((e) => !e.startsWith("CONSOLE [app]")); say(real.length === 0, "no JS errors: " + JSON.stringify(real)); }
  await s.ctx.close();
}

// ───────────────────────── PRODUCTS ─────────────────────────
if (which === "all" || which === "products") {
  const s = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 768, base });
  const { pg, log, go } = s;
  await go("/products", 1500);
  await pg.getByRole("button", { name: /^categories/i }).click(); await pg.waitForTimeout(600);
  let d = dlg(pg);
  await d.getByPlaceholder("HL").fill("qa-hl");
  await d.getByPlaceholder("Home Loan").fill("QA Home Loan");
  await d.getByRole("button", { name: /add category/i }).click(); await pg.waitForTimeout(1000);
  say(!!sql("select 1 from product_categories where code='QA-HL'"), "category saved with upper-case code");
  await d.getByPlaceholder("HL").fill("QA-HL"); await d.getByPlaceholder("Home Loan").fill("Dup");
  const t0 = log.toasts.length;
  await d.getByRole("button", { name: /add category/i }).click(); await pg.waitForTimeout(1000);
  say(null, "duplicate category code → " + JSON.stringify(toastsSince(log, t0)));
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(400);

  await pg.getByRole("button", { name: /new product/i }).first().click(); await pg.waitForTimeout(700);
  d = dlg(pg);
  const create = d.getByRole("button", { name: /create product/i });
  const box = await create.boundingBox();
  say(box && box.y + box.height <= 768, `Create Product button on screen (y=${Math.round(box?.y ?? -1)})`);
  await create.click(); await pg.waitForTimeout(300);
  say(null, "empty submit shows: " + JSON.stringify(await msgs(d)));
  await pickCombo(pg, d, "Category", "QA Home Loan");
  await d.getByPlaceholder("HL-01").fill("qa-01");
  await d.getByPlaceholder("Home Loan — Purchase").fill("QA Home Loan Purchase");
  await d.getByPlaceholder("500000").fill("900000"); await d.getByPlaceholder("10000000").fill("500000");
  await create.click(); await pg.waitForTimeout(300);
  say((await msgs(d)).some((m) => /maximum amount/i.test(m)), "max < min is explained: " + JSON.stringify(await msgs(d)));
  await d.getByPlaceholder("10000000").fill("5000000");
  await d.getByPlaceholder("12").fill("0");
  await create.click(); await pg.waitForTimeout(300);
  say((await msgs(d)).some((m) => /tenure/i.test(m)), "tenure 0 is explained: " + JSON.stringify(await msgs(d)));
  await d.getByPlaceholder("12").fill("12"); await d.getByPlaceholder("240").fill("240");
  const t1 = log.toasts.length;
  await create.click(); await pg.waitForTimeout(1500);
  say(!!sql("select 1 from products where code='QA-01'"), "product saved (code upper-cased): " + sql("select code,is_approved,is_active from products where code='QA-01'"));
  say(null, "toasts: " + JSON.stringify(toastsSince(log, t1)));

  // duplicate code
  await pg.getByRole("button", { name: /new product/i }).first().click(); await pg.waitForTimeout(600);
  d = dlg(pg);
  await pickCombo(pg, d, "Category", "QA Home Loan");
  await d.getByPlaceholder("HL-01").fill("QA-01"); await d.getByPlaceholder("Home Loan — Purchase").fill("Another");
  const t2 = log.toasts.length;
  await d.getByRole("button", { name: /create product/i }).click(); await pg.waitForTimeout(1200);
  say(toastsSince(log, t2).some((t) => /already exists/i.test(t)), "duplicate product code → " + JSON.stringify(toastsSince(log, t2)));
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(400);

  // detail: approve, edit, deactivate, delete
  await pg.getByText("QA Home Loan Purchase").first().click(); await pg.waitForTimeout(800);
  await pg.screenshot({ path: SHOTS + "product-1-drawer.png" });
  const t3 = log.toasts.length;
  await pg.getByRole("button", { name: /approve product/i }).click(); await pg.waitForTimeout(1200);
  say(sql("select is_approved from products where code='QA-01'") === "t", "approve works: " + JSON.stringify(toastsSince(log, t3)));
  await pg.getByRole("button", { name: "Edit" }).click(); await pg.waitForTimeout(400);
  await pg.locator("input[type=number]").nth(0).fill("-5");
  await pg.getByRole("button", { name: /save changes/i }).click(); await pg.waitForTimeout(500);
  say(null, "negative min amount → " + JSON.stringify(toastsSince(log, t3).slice(-1)));
  await pg.locator("input[type=number]").nth(0).fill("600000");
  await pg.getByRole("button", { name: /save changes/i }).click(); await pg.waitForTimeout(1200);
  say(sql("select min_amount from products where code='QA-01'") === "600000.00" || sql("select min_amount from products where code='QA-01'").startsWith("600000"), "edit saved: min_amount=" + sql("select min_amount from products where code='QA-01'"));
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(500);
  say(await pg.getByRole("button", { name: /delete product/i }).count() === 0, "Escape closes the product drawer");
  { const real = log.errors.filter((e) => !e.startsWith("CONSOLE [app]")); say(real.length === 0, "no JS errors: " + JSON.stringify(real)); }
  await s.ctx.close();
}

// ───────────────────────── BRANCHES ─────────────────────────
if (which === "all" || which === "branches") {
  const s = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 768, base });
  const { pg, log, go } = s;
  await go("/branches", 1800);
  await pg.screenshot({ path: SHOTS + "branch-0-list.png" });
  await pg.getByRole("button", { name: /new branch/i }).first().click(); await pg.waitForTimeout(700);
  let d = dlg(pg);
  const create = d.getByRole("button", { name: /create branch/i });
  const box = await create.boundingBox();
  say(box && box.y + box.height <= 768, `Create Branch button on screen (y=${Math.round(box?.y ?? -1)})`);
  await create.click(); await pg.waitForTimeout(300);
  say(null, "empty submit shows: " + JSON.stringify(await msgs(d)));
  // pickers populated?
  await ctl(d, "Reports to").click(); await pg.waitForTimeout(300);
  const parents = await pg.getByRole("option").allInnerTexts();
  say(parents.length > 0, `"Reports to" has ${parents.length} option(s): ${JSON.stringify(parents.slice(0, 4))}`);
  await pg.keyboard.press("Escape");
  await ctl(d, "Branch head").click(); await pg.waitForTimeout(400);
  const heads = await pg.locator("[cmdk-item]").allInnerTexts();
  say(heads.length > 0, `"Branch head" has ${heads.length} employee(s): ${JSON.stringify(heads.slice(0, 3))}`);
  await pg.keyboard.press("Escape");
  await pg.screenshot({ path: SHOTS + "branch-1-form.png" });
  await pg.waitForTimeout(200);

  d = dlg(pg);
  await d.getByPlaceholder("INDR01").fill("qa br 1");
  await d.getByPlaceholder("Indore Main Branch").fill("QA Branch One");
  await ctl(d, "Reports to").click(); await pg.getByRole("option").first().click();
  await d.getByPlaceholder("452001").fill("12345");
  await d.getByPlaceholder("branch@borofirst.com").fill("bad");
  await d.getByPlaceholder("9876543210 or 0731 2345678").fill("abc");
  await create.click(); await pg.waitForTimeout(300);
  say((await msgs(d)).length >= 3, "bad code/PIN/phone/email are each explained: " + JSON.stringify(await msgs(d)));
  await d.getByPlaceholder("INDR01").fill("QABR1");
  await d.getByPlaceholder("452001").fill("452001");
  await d.getByPlaceholder("branch@borofirst.com").fill("qa@borofirst.com");
  await d.getByPlaceholder("9876543210 or 0731 2345678").fill("0731 2345678");
  await ctl(d, "Branch head").click(); await pg.locator("[cmdk-item]").first().click();
  const t0 = log.toasts.length; const m0 = mark(log);
  await create.click(); await pg.waitForTimeout(1500);
  say(!!sql("select 1 from org_units where code='QABR1'"), "branch saved: " + sql("select code,name,pincode,phone,email,head_employee_id is not null from org_units where code='QABR1'"));
  say(null, "toasts: " + JSON.stringify(toastsSince(log, t0)) + " http: " + JSON.stringify(log.http.slice(m0.http).map((x) => `${x.status} ${x.path}`)));

  // duplicate code
  await pg.getByRole("button", { name: /new branch/i }).first().click(); await pg.waitForTimeout(600);
  d = dlg(pg);
  await d.getByPlaceholder("INDR01").fill("qabr1"); await d.getByPlaceholder("Indore Main Branch").fill("Dup");
  await ctl(d, "Reports to").click(); await pg.getByRole("option").first().click();
  await d.getByRole("button", { name: /create branch/i }).click(); await pg.waitForTimeout(1200);
  say(null, "duplicate code → " + JSON.stringify(await msgs(d)));
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(500);

  // detail drawer → edit phone → deactivate
  await pg.getByText("QA Branch One").first().click(); await pg.waitForTimeout(900);
  await pg.screenshot({ path: SHOTS + "branch-2-drawer.png" });
  await pg.getByRole("button", { name: /edit details/i }).click(); await pg.waitForTimeout(400);
  const phoneInput = ctl(pg.locator("body"), "Phone");
  say(await phoneInput.count() > 0, "edit form has a Phone field");
  await phoneInput.fill("9826000111");
  const t1 = log.toasts.length;
  await pg.getByRole("button", { name: /^save$/i }).click(); await pg.waitForTimeout(1200);
  say(sql("select phone from org_units where code='QABR1'") === "9826000111", "phone edit saved: " + sql("select phone from org_units where code='QABR1'") + " " + JSON.stringify(toastsSince(log, t1)));
  await pg.getByRole("switch").first().click(); await pg.waitForTimeout(1000);
  say(sql("select is_active from org_units where code='QABR1'") === "f", "deactivate works");
  { const real = log.errors.filter((e) => !e.startsWith("CONSOLE [app]")); say(real.length === 0, "no JS errors: " + JSON.stringify(real)); }
  await s.ctx.close();
}

await browser.close(); stopServer();
const fails = results.filter(([ok]) => ok === false);
console.log(`\n${results.filter(([ok]) => ok === true).length} passed, ${fails.length} FAILED`);
