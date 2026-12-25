/**
 * Clicking a lead on My Leads / Lead Pipeline / Lead Assignment opens that lead's profile.
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-lead-profile.mjs
 */
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-6);
const NAME = `Profile${RUN}`;

sql(`insert into leads (company_id, lead_number, first_name, last_name, phone, lead_source_id, consent_confirmed, requested_amount, status)
     select id, 'QA-LP-${RUN}', '${NAME}', 'Tester', '97${RUN}01', (select id from lead_sources order by created_at limit 1), true, 750000, 'new'
     from companies where deleted_at is null order by created_at limit 1`);

startServer(4192);
const base = "http://localhost:4192";
const browser = await launch();
const body = async (pg) => (await pg.locator("body").innerText()).replace(/\s+/g, " ");

try {
  const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base });
  for (const [path, label, shot] of [
    ["/employee/leads", "My Leads", "lp-my-leads.png"],
    ["/manager/pipeline", "Lead Pipeline", "lp-pipeline.png"],
    ["/admin/assignments", "Lead Assignment", "lp-assign.png"],
  ]) {
    await go(path, 3500);
    const search = pg.getByPlaceholder(/^Search (assigned leads|pipeline|unassigned leads)/).first();
    await search.fill(NAME);
    await pg.waitForTimeout(900);
    const row = pg.locator("tbody tr").filter({ hasText: NAME }).first();
    say(await row.count() > 0, `${label}: the test lead is listed`);
    const before = await pg.locator("text=" + NAME).count();
    await row.locator("td").first().click();
    await pg.waitForTimeout(1200);
    const t = await body(pg);
    const opened = t.includes(`QA-LP-${RUN}`) && /(Update Status|Lead Details|Contact|Requested|Timeline)/i.test(t)
      && (await pg.locator("text=" + NAME).count()) > before;
    say(opened, `${label}: clicking the lead opens its profile`);
    await pg.screenshot({ path: SHOTS + shot });
    await pg.keyboard.press("Escape");
    await pg.waitForTimeout(700);
    say((await pg.locator("text=" + NAME).count()) <= before, `${label}: the profile closes again`);
  }

  // ── My Team: filter people by role ──
  {
    await go("/manager/team", 3500);
    const tabs = pg.getByRole("tab");
    const labels = (await tabs.allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
    say(labels.length > 2 && /^All roles/.test(labels[0]), `My Team shows role filter tabs (${labels.slice(0, 5).join(" | ")})`);
    const total = await pg.locator("tbody tr").count();
    await tabs.nth(1).click();
    await pg.waitForTimeout(700);
    const after = await pg.locator("tbody tr").count();
    const n = Number((labels[1].match(/(\d+)\s*$/) ?? [])[1]);
    say(after >= 1 && after <= total && (!n || after === n), `choosing "${labels[1]}" narrows the list (${total} -> ${after})`);
    await pg.screenshot({ path: SHOTS + "lp-team-role.png" });
    await tabs.nth(0).click();
    await pg.waitForTimeout(600);
    say((await pg.locator("tbody tr").count()) === total, "All roles brings everyone back");
  }
} finally {
  try { sql(`delete from leads where lead_number = 'QA-LP-${RUN}'`); } catch (e) { console.log("cleanup:", e.message.slice(0, 160)); }
  await browser.close(); stopServer();
}
const bad = results.filter((r) => !r).length;
console.log(`\n${results.length - bad} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
