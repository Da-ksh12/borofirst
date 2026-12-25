/**
 * Master Data Management: a Delete option next to Edit. An unused entry is deleted; one that is in use is refused with a hint.
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-master-delete.mjs
 */
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-6);
const FREE = `QA Free Source ${RUN}`, BUSY = `QA Busy Source ${RUN}`;
sql(`insert into lead_sources (code, name, channel_group, is_active, sort_order) values ('QAF${RUN}', '${FREE}', 'digital', true, 900), ('QAB${RUN}', '${BUSY}', 'digital', true, 901)`);
const busyId = sql(`select id from lead_sources where code = 'QAB${RUN}'`);
sql(`insert into leads (company_id, lead_number, first_name, phone, lead_source_id, consent_confirmed, status)
     select id, 'QA-MD-${RUN}', 'Busy${RUN}', '97${RUN}01', '${busyId}', true, 'new' from companies where deleted_at is null order by created_at limit 1`);

startServer(4197);
const browser = await launch();
try {
  const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base: "http://localhost:4197" });
  await go("/admin/masters", 3500);
  const row = (name) => pg.locator("tbody tr").filter({ hasText: name }).first();
  const search = pg.getByPlaceholder("Search…").first();

  await search.fill(FREE); await pg.waitForTimeout(700);
  say(await row(FREE).getByRole("button", { name: "Remove" }).count() > 0 && await row(FREE).getByRole("button", { name: "Edit" }).count() > 0, "each row has a Delete (trash) button as well as Edit");
  await pg.screenshot({ path: SHOTS + "md-delete-row.png" });
  await row(FREE).getByRole("button", { name: "Remove" }).click(); await pg.waitForTimeout(500);
  say(await pg.getByRole("alertdialog").count() > 0, "Delete asks for confirmation first");
  await pg.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click(); await pg.waitForTimeout(1500);
  say(sql(`select count(*) from lead_sources where code = 'QAF${RUN}'`) === "0", "an unused entry is deleted");

  await search.fill(BUSY); await pg.waitForTimeout(700);
  await row(BUSY).getByRole("button", { name: "Remove" }).click(); await pg.waitForTimeout(500);
  await pg.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click(); await pg.waitForTimeout(1800);
  const t = (await pg.locator("body").innerText()).replace(/\s+/g, " ");
  say(sql(`select count(*) from lead_sources where code = 'QAB${RUN}'`) === "1", "an entry that leads already use is kept");
  say(/can't be removed because other records still use it/i.test(t) && /switch Active off/i.test(t), "…and the message says why and offers 'switch Active off' instead");
  await pg.screenshot({ path: SHOTS + "md-delete-busy.png" });
} catch (e) {
  say(false, String(e.message).split("\n").slice(0, 3).join(" "));
} finally {
  try { sql(`delete from leads where lead_number = 'QA-MD-${RUN}'; delete from lead_sources where code in ('QAF${RUN}', 'QAB${RUN}')`); } catch (e) { console.log("cleanup:", e.message.slice(0, 160)); }
  await browser.close(); stopServer();
}
const bad = results.filter((r) => !r).length;
console.log(`\n${results.length - bad} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
