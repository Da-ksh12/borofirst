/**
 * Department & Reporting Structure -> Designations: one filter tab per department, with counts.
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-designation-tabs.mjs
 */
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-6);
const NEW_DEPT = `QA Fresh Dept ${RUN}`, OLD_DEPT = `QA Old Dept ${RUN}`;

const co = sql("select id from companies where deleted_at is null order by created_at limit 1");
sql(`insert into departments (company_id, code, name) values ('${co}', 'QN${RUN}', '${NEW_DEPT}'), ('${co}', 'QO${RUN}', '${OLD_DEPT}')`);
sql(`insert into designations (company_id, department_id, code, name, grade_level)
     select '${co}', id, 'QD${RUN}', 'QA Old Designation ${RUN}', 5 from departments where code = 'QO${RUN}'`);
sql(`update departments set deleted_at = now() where code = 'QO${RUN}'`);   // a department that was removed but still owns a designation

startServer(4198);
const browser = await launch();
try {
  const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base: "http://localhost:4198" });
  await go("/hr/structure", 3500);
  await pg.getByRole("button", { name: "Designations" }).click().catch(() => pg.getByRole("tab", { name: "Designations" }).click());
  await pg.waitForTimeout(1500);
  const tabs = pg.getByRole("tablist").last().getByRole("tab");
  const squash = (x) => x.replace(/\s+/g, "");
  const labels = (await tabs.allInnerTexts()).map(squash);
  const total = sql("select count(*) from designations where deleted_at is null");
  say(labels[0] === squash(`All departments${total}`), `first tab is 'All departments' with the total (${labels[0]})`);
  say(labels.includes(squash(`${NEW_DEPT}0`)), "a department with no designations yet still has a tab, showing 0");
  say(labels.includes(squash(`${OLD_DEPT}(removed)1`)), "a removed department that still owns a designation is marked '(removed)'");
  const real = sql("select d.name || ' ' || count(*) from designations g join departments d on d.id = g.department_id where g.deleted_at is null and d.deleted_at is null group by d.name order by count(*) desc limit 1").replace(/\r/g, "");
  say(labels.includes(squash(real)), `real departments show their counts (${real})`);
  await pg.screenshot({ path: SHOTS + "dt-tabs.png" });

  const deptOf = real.replace(/ \d+$/, "");
  await tabs.filter({ hasText: deptOf }).first().click(); await pg.waitForTimeout(800);
  const n = Number(real.match(/(\d+)$/)[1]);
  const shown = await pg.locator("tbody tr").count();
  const depCells = await pg.locator("tbody tr td:nth-child(3)").allInnerTexts();
  say(shown === Math.min(n, 25) && depCells.every((d) => d.trim() === deptOf), `choosing '${deptOf}' shows only its designations (${shown} rows, all ${deptOf})`);

  await tabs.filter({ hasText: NEW_DEPT }).first().click(); await pg.waitForTimeout(800);
  say(/Nothing here yet/.test(await pg.locator("body").innerText()), "an empty department tab says there is nothing there yet");
  await pg.getByRole("button", { name: "Add designation" }).first().click(); await pg.waitForTimeout(800);
  const dlg = (await pg.locator("[role=dialog]").last().innerText()).replace(/\s+/g, " ");
  say(dlg.includes(NEW_DEPT), "Add designation opens with that department already chosen");
  await pg.screenshot({ path: SHOTS + "dt-add.png" });
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(400);

  await tabs.filter({ hasText: OLD_DEPT }).first().click(); await pg.waitForTimeout(800);
  say((await pg.locator("body").innerText()).includes(`QA Old Designation ${RUN}`), "the removed department's tab lists its designation");
  await tabs.first().click(); await pg.waitForTimeout(600);
  say((await pg.locator("tbody tr").count()) > 1, "'All departments' brings everything back");

  // ── smooth tabs ──
  const strip = pg.getByRole("tablist", { name: "Filter by department" });
  say(await strip.count() === 1, "the department tabs are a labelled tab list ('Filter by department')");
  const thumb = strip.locator("span[aria-hidden='true']").first();
  const box = async (loc) => (await loc.boundingBox());
  const trans = await thumb.evaluate((el) => getComputedStyle(el).transitionProperty + "|" + getComputedStyle(el).transitionDuration);
  say(/transform/.test(trans) && /0\.3s/.test(trans), `the thumb slides with a 0.3 s transition (${trans})`);
  const second = tabs.nth(2);
  await second.click(); await pg.waitForTimeout(900);
  const tb = await box(thumb), sb = await box(second);
  say(Math.abs(tb.x - sb.x) < 2 && Math.abs(tb.width - sb.width) < 2, `after a click the thumb sits exactly under the chosen tab (thumb x ${Math.round(tb.x)}, tab x ${Math.round(sb.x)})`);
  const sel = async () => (await tabs.evaluateAll((els) => els.findIndex((e) => e.getAttribute("aria-selected") === "true")));
  await second.focus(); await pg.keyboard.press("ArrowRight"); await pg.waitForTimeout(500);
  const afterRight = await sel();
  await pg.keyboard.press("ArrowLeft"); await pg.waitForTimeout(500);
  const afterLeft = await sel();
  await pg.keyboard.press("Home"); await pg.waitForTimeout(500);
  say(afterRight === 3 && afterLeft === 2 && (await sel()) === 0, `arrow keys, Home move the selection (${afterRight}, ${afterLeft}, then ${await sel()})`);

  // a narrow window: more tabs than fit
  await pg.setViewportSize({ width: 900, height: 800 }); await pg.waitForTimeout(800);
  const scroller = await strip.elementHandle();
  const overflow = await scroller.evaluate((el) => el.scrollWidth > el.clientWidth + 4);
  const wrap = pg.locator("div.relative:has(> [role=tablist][aria-label='Filter by department'])");
  const rightArrow = wrap.locator("> button[aria-hidden='true']").nth(1);
  const leftArrow = wrap.locator("> button[aria-hidden='true']").nth(0);
  const op = async (l) => Number(await l.evaluate((el) => getComputedStyle(el).opacity));
  say(overflow && (await op(rightArrow)) > 0.9 && (await op(leftArrow)) < 0.1, "with more tabs than fit: the right arrow shows, the left one is hidden at the start");
  const maskNow = await strip.evaluate((el) => getComputedStyle(el).maskImage || getComputedStyle(el).webkitMaskImage || "");
  say(/linear-gradient/.test(maskNow), "the strip fades out on the side that hides tabs");
  const before = await scroller.evaluate((el) => el.scrollLeft);
  await rightArrow.click(); await pg.waitForTimeout(900);
  const afterArrow = await scroller.evaluate((el) => el.scrollLeft);
  say(afterArrow > before + 50 && (await op(leftArrow)) > 0.9, `the right arrow scrolls the strip (${Math.round(before)} -> ${Math.round(afterArrow)}) and the left arrow appears`);
  await pg.screenshot({ path: SHOTS + "dt-narrow.png" });
  const lastTab = tabs.nth((await tabs.count()) - 2);
  await lastTab.click(); await pg.waitForTimeout(1000);
  const lb = await box(lastTab), cb = await box(strip);
  const nearEnd = await scroller.evaluate((el) => el.scrollLeft + el.clientWidth >= el.scrollWidth - 3);
  say(nearEnd || Math.abs((lb.x + lb.width / 2) - (cb.x + cb.width / 2)) < 60, "choosing a far tab slides it into view (centred, or as far as the strip goes)");
  say(await pg.evaluate(() => document.scrollingElement.scrollTop) < 400, "choosing a tab does not make the page jump");
  await pg.setViewportSize({ width: 1366, height: 900 });
} catch (e) {
  say(false, String(e.message).split("\n").slice(0, 3).join(" "));
} finally {
  try { sql(`delete from designations where code = 'QD${RUN}'; delete from departments where code in ('QN${RUN}', 'QO${RUN}')`); } catch (e) { console.log("cleanup:", e.message.slice(0, 160)); }
  await browser.close(); stopServer();
}
const bad = results.filter((r) => !r).length;
console.log(`\n${results.length - bad} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
