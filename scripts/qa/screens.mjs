/**
 * Open every engine screen (src/screens), click through its tabs, and add one
 * record through each "Add" form. Reports failed database calls, JS errors and
 * forms that would not save.
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/screens.mjs [email] [pathFilter]
 */
import fs from "node:fs";
import { launch, openAs, startServer, stopServer, mark } from "./lib.mjs";

const email = process.argv[2] ?? "superadmin@borofirst.test";
const filter = process.argv[3];
const paths = (process.env.SCREEN_FILES ?? "src/screens/sales.ts,src/screens/ops.ts,src/screens/more.ts").split(",")
  .flatMap((f) => [...fs.readFileSync(f, "utf8").matchAll(/path:\s*"([^"]+)"/g)].map((m) => m[1]))
  .filter((p) => !filter || p.includes(filter));

const rnd = () => String(Math.floor(Math.random() * 90000) + 10000);
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

startServer();
const browser = await launch();
const { ctx, pg, log, go } = await openAs(browser, email);
const problems = [];
let added = 0, opened = 0;

async function fill(dialog) {
  const notes = [];
  const wraps = dialog.locator("form div.space-y-1\\.5");
  for (let i = 0; i < (await wraps.count()); i++) {
    const w = wraps.nth(i);
    const label = ((await w.locator("label").first().textContent()) ?? "").trim();
    if (!label.includes("*")) continue;
    const name = label.replace("*", "").trim().toLowerCase();
    const combo = w.locator("button[role='combobox']");
    if (await combo.count()) {
      const current = (await combo.first().textContent()) ?? "";
      if (!/^select|select…|not set/i.test(current.trim())) continue;
      await combo.first().click();
      await pg.waitForTimeout(250);
      const items = pg.locator("[cmdk-item]");
      const opts = pg.locator("[role='option']:not([cmdk-item])");
      if (await items.count()) await items.first().click();
      else if ((await opts.count()) > 1) await opts.nth(1).click();
      else { notes.push(`no choices for "${name}"`); await pg.keyboard.press("Escape"); }
      await pg.waitForTimeout(150);
      continue;
    }
    const area = w.locator("textarea");
    if (await area.count()) { if (!(await area.inputValue())) await area.fill("QA test note"); continue; }
    const input = w.locator("input").first();
    if (!(await input.count())) continue;
    if (await input.inputValue()) continue;
    const type = await input.getAttribute("type");
    const mode = await input.getAttribute("inputmode");
    let v = `QA ${rnd()}`;
    if (type === "date") v = /\b(to|end|until|till|expiry|due)\b/.test(name) ? day(30) : day(0);
    else if (type === "datetime-local") v = `${day(1)}T10:00`;
    else if (mode === "decimal") v = /year/.test(name) ? "2026" : /rating|score|rate/.test(name) ? "4" : "1000";
    else if (mode === "tel") v = "98765" + rnd();
    else if (/email/.test(name)) v = `qa${rnd()}@example.com`;
    else if (/pin/.test(name)) v = "452001";
    else if (/month|period/.test(name)) v = "2026-12";
    else if (/code/.test(name)) v = "QA" + rnd();
    else if (/account number/.test(name)) v = "1234567" + rnd();
    else if (/ifsc/.test(name)) v = "HDFC0001234";
    await input.fill(v);
  }
  return notes;
}

function report(where, m, extra = []) {
  const http = log.http.slice(m.http);
  const errs = log.errors.slice(m.errors);
  if (!http.length && !errs.length && !extra.length) return;
  const lines = [
    ...extra,
    ...http.map((h) => `HTTP ${h.status} ${h.method} ${h.path} ${h.resBody.slice(0, 220)}`),
    ...errs.map((e) => e.slice(0, 220)),
  ];
  problems.push(where);
  console.log(`✗ ${where}\n   ${[...new Set(lines)].join("\n   ")}`);
}

async function tryAdd(where) {
  const add = pg.locator("main [data-testid='screen-add']");
  if (!(await add.count())) return;
  const m = mark(log);
  await add.first().click();
  // The pop-up list of a picker is also a "dialog", so name the one holding the form.
  const dialog = pg.locator("[role='dialog']:has(form)").last();
  await dialog.waitFor({ timeout: 5000 });
  await pg.waitForTimeout(700);
  const notes = await fill(dialog);
  await dialog.locator("button[type='submit']").click();
  const closed = await pg.waitForFunction(() => !document.querySelector("[role='dialog'] form"), null, { timeout: 8000 }).then(() => true, () => false);
  if (closed) { added++; report(where + " (add)", m); return; }
  const alerts = await dialog.locator("[role='alert']").allInnerTexts();
  report(where + " (add)", m, ["did not save: " + alerts.join(" | ").replace(/\s+/g, " "), ...notes]);
  await pg.keyboard.press("Escape");
  await pg.waitForTimeout(300);
}

for (const p of paths) {
  try {
    let m = mark(log);
    await go(p, 900);
    opened++;
    const body = await pg.locator("main").innerText().catch(() => "");
    const bad = /something went wrong|access restricted|page not found|needs one database update/i.exec(body);
    report(p, m, bad ? [`screen says: ${bad[0]}`] : []);
    const tabs = pg.locator("main [role='tablist']").first().locator("[role='tab']");
    const multi = await pg.locator("main [data-testid='screen-tabs'] [role='tab']").count();
    if (multi) {
      for (let i = 0; i < multi; i++) {
        m = mark(log);
        const t = pg.locator("main [data-testid='screen-tabs'] [role='tab']").nth(i);
        const title = (await t.innerText()).trim();
        await t.click();
        await pg.waitForTimeout(1200);
        report(`${p} [${title}]`, m);
        await tryAdd(`${p} [${title}]`);
      }
    } else {
      void tabs;
      await tryAdd(p);
    }
  } catch (e) {
    problems.push(p);
    console.log(`✗ ${p}\n   ${String(e.message).split("\n")[0]}`);
    await pg.keyboard.press("Escape").catch(() => {});
  }
}

await ctx.close(); await browser.close(); stopServer();
console.log(`\nSUMMARY: ${opened}/${paths.length} screens opened, ${added} records added, ${new Set(problems).size} problem(s)`);
