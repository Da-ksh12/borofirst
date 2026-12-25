/**
 * Add designation: a monthly salary slab (minimum / maximum) instead of Grade.
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-designation-slab.mjs
 */
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-6);
const CODE = `QS${RUN}`, NAME = `QA Slab Designation ${RUN}`;

startServer(4199);
const browser = await launch();
try {
  const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base: "http://localhost:4199" });
  await go("/hr/structure", 3500);
  await pg.getByRole("tab", { name: "Designations" }).click().catch(() => pg.getByRole("button", { name: "Designations" }).click());
  await pg.waitForTimeout(1200);
  const head = (await pg.locator("thead").innerText()).replace(/\s+/g, " ");
  say(/Salary slab/.test(head) && !/\bGrade\b/.test(head), `the list shows 'Salary slab (per month)' instead of Grade (${head})`);

  await pg.getByRole("button", { name: "Add designation" }).first().click(); await pg.waitForTimeout(800);
  const dlg = pg.locator("[role=dialog]").last();
  const form = (await dlg.innerText()).replace(/\s+/g, " ");
  say(/Salary slab — minimum/.test(form) && /Salary slab — maximum/.test(form) && !/Grade/.test(form), "the Add designation form has a minimum and a maximum salary and no Grade");
  const inputs = dlg.locator("input:not([type=checkbox])");
  await inputs.nth(0).fill(CODE); await inputs.nth(1).fill(NAME);
  await dlg.getByRole("combobox").first().click(); await pg.waitForTimeout(300);
  await pg.getByRole("option").first().click();
  await inputs.nth(2).fill("40000"); await inputs.nth(3).fill("25000");
  await dlg.getByRole("button", { name: "Save" }).click(); await pg.waitForTimeout(700);
  say(/maximum cannot be less than the minimum/i.test(await dlg.innerText()) && sql(`select count(*) from designations where code = '${CODE}'`) === "0", "a maximum below the minimum is refused with a clear message");
  await inputs.nth(3).fill("60000");
  await pg.screenshot({ path: SHOTS + "slab-form.png" });
  await dlg.getByRole("button", { name: "Save" }).click(); await pg.waitForTimeout(1800);
  const row = sql(`select salary_min, salary_max from designations where code = '${CODE}'`).split("\t");
  say(Number(row[0]) === 40000 && Number(row[1]) === 60000, `the slab is saved (${row.join(" – ")})`);

  await pg.getByPlaceholder("Search…").first().fill(NAME); await pg.waitForTimeout(800);
  say(/₹40,000 – ₹60,000/.test(await pg.locator("tbody").innerText()), "the list shows the slab as ₹40,000 – ₹60,000");
  await pg.screenshot({ path: SHOTS + "slab-list.png" });
  await pg.locator("tbody tr").first().getByRole("button", { name: "Edit" }).click(); await pg.waitForTimeout(700);
  const ed = pg.locator("[role=dialog]").last();
  const edIn = ed.locator("input:not([type=checkbox])");
  say((await edIn.nth(2).inputValue()) === "40000" && (await edIn.nth(3).inputValue()) === "60000", "Edit shows the saved minimum and maximum");
  await edIn.nth(3).fill(""); await ed.getByRole("button", { name: "Save" }).click(); await pg.waitForTimeout(1500);
  say(sql(`select salary_max is null and salary_min = 40000 from designations where code = '${CODE}'`) === "t", "a slab with only a minimum can be saved (the maximum is optional)");

} catch (e) {
  say(false, String(e.message).split("\n").slice(0, 3).join(" "));
} finally {
  try { sql(`delete from designations where code = '${CODE}'`); } catch (e) { console.log("cleanup:", e.message.slice(0, 160)); }
  await browser.close(); stopServer();
}
const bad = results.filter((r) => !r).length;
console.log(`\n${results.length - bad} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
