/**
 * State → District → City on the branch and bank forms, for a state with no
 * saved districts.
 *
 *   QA_DB=bf_onb PGRST=http://127.0.0.1:3198 node scripts/qa/flows-places.mjs
 */
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-5);
const count = (state) => Number(sql(`select count(*) from districts d join states s on s.id=d.state_id where s.name='${state}'`));

startServer(4193);
const browser = await launch();
const { pg, log, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 768, base: "http://localhost:4193" });
const wait = (ms = 700) => pg.waitForTimeout(ms);
const dlg = () => pg.locator("[role='dialog']:has(form)").last();
const ctl = (label) => dlg().locator(`xpath=.//label[starts-with(normalize-space(.), "${label}")]/following-sibling::*[1]`).first();
const items = () => pg.locator("[cmdk-item]");
const search = () => pg.locator("[cmdk-input]").last();

try {
  await go("/branches", 2200);
  await pg.getByRole("button", { name: /new branch|add branch/i }).first().click();
  await wait(900);
  say(await ctl("District").isDisabled(), "district is a dropdown, waiting for a state");

  await ctl("State").click(); await wait(400);
  await pg.getByRole("option", { name: "Maharashtra", exact: true }).click(); await wait(1500);
  await ctl("District").click(); await wait(600);
  const n = await items().count();
  say(n >= 36, `Maharashtra lists its districts: ${n}`);
  await search().fill("Pune"); await wait(400);
  await items().filter({ hasText: /^Pune$/ }).first().click(); await wait(2500);
  say((await ctl("District").innerText()).includes("Pune"), "Pune is selected");

  await ctl("City").click(); await wait(600);
  const towns = await items().count();
  say(towns > 5, `city dropdown has choices: ${towns}`);
  await search().fill("Pimpri"); await wait(400);
  await pg.screenshot({ path: SHOTS + "places-city.png" });
  await items().first().click(); await wait(2500);
  const city = (await ctl("City").innerText()).trim();
  say(/Pimpri/i.test(city), `city selected: ${city}`);

  // A name that is not in any list can be typed and added.
  await ctl("City").click(); await wait(500);
  await search().fill(`Testnagar ${RUN}`); await wait(400);
  await items().filter({ hasText: "Add" }).first().click(); await wait(2500);
  say((await ctl("City").innerText()).includes(`Testnagar ${RUN}`), "a new city can be typed and added");

  await dlg().locator("input").nth(0).fill(`PN${RUN}`);
  await dlg().locator("input").nth(1).fill(`Pune Test ${RUN}`);
  await ctl("Reports to").click(); await wait(400);
  await pg.getByRole("option").first().click(); await wait(300);
  await dlg().getByRole("button", { name: /create branch/i }).click(); await wait(3000);
  const row = sql(`select s.name, d.name, c.name from org_units o join states s on s.id=o.state_id join districts d on d.id=o.district_id join cities c on c.id=o.city_id where o.code='PN${RUN}'`);
  say(row === `Maharashtra\tPune\tTestnagar ${RUN}`, `branch saved with all three: ${row.replace(/\t/g, " / ")}`);

  // Editing keeps and changes them.
  await go("/branches", 2000);
  await pg.locator("main").getByText(`Pune Test ${RUN}`).first().click(); await wait(1500);
  const edit = pg.getByRole("button", { name: /edit/i }).first();
  if (await edit.count()) { await edit.click(); await wait(1200); }
  say(await pg.getByRole("combobox").filter({ hasText: "Pune" }).count() > 0, "edit screen shows the saved district");

  // Bank location: Karnataka, never used before.
  const lender = sql(`insert into lenders (code, name, lender_type) values ('PL${RUN}', 'Places Bank ${RUN}', 'bank') returning id`).split(/\s+/)[0];
  const before = count("Karnataka");
  await go(`/lenders/${lender}`, 2200);
  await pg.getByRole("tab", { name: /location|coverage/i }).click(); await wait(700);
  await pg.getByRole("button", { name: /add location/i }).first().click(); await wait(800);
  await ctl("State").click(); await wait(400);
  await pg.getByRole("option", { name: "Karnataka", exact: true }).click(); await wait(1200);
  await ctl("District").click(); await wait(600);
  say(await items().count() >= 30, `Karnataka lists its districts: ${await items().count()}`);
  await search().fill("Mysuru"); await wait(400);
  await items().first().click(); await wait(2500);
  await dlg().getByRole("button", { name: /add|save/i }).last().click(); await wait(800);
  say(/Pick the city/.test(await dlg().innerText()), "a district alone is not silently saved as the whole state");
  const added = count("Karnataka") - before; // 0 when an earlier run already saved it
  const mysuru = Number(sql("select count(*) from districts where name like 'Mysuru%'"));
  say(added <= 1 && mysuru === 1, `only the chosen district is in Location Master (added ${added}, Mysuru rows ${mysuru})`);
  say(log.http.length === 0 && log.errors.length === 0, `no errors${log.http[0] ? ": " + log.http[0].path + " " + log.http[0].resBody.slice(0, 160) : log.errors[0] ?? ""}`);
} catch (e) {
  say(false, String(e.message).split("\n").slice(0, 3).join(" "));
  await pg.screenshot({ path: SHOTS + "places-fail.png" });
}
await browser.close(); stopServer();
console.log(`\n${results.filter(Boolean).length} passed, ${results.filter((r) => !r).length} failed`);
