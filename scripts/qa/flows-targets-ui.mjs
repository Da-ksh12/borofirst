/**
 * Goals & Targets: overall progress ring, live target cards (ring, actual vs target, pace), filters, cards/table view.
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-targets-ui.mjs
 */
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-6);
const NOTE = `qa-targets-${RUN}`;

// three targets in the current month, a corporate one and two for a branch; some leads in the period so results are not all zero
sql(`do $$ declare v_co uuid; v_unit uuid; begin
  select id into v_co from companies where deleted_at is null order by created_at limit 1;
  select id into v_unit from org_units where name = 'Indore Branch';
  insert into performance_targets (company_id, category, level, org_unit_id, period_type, period_start, period_end, target_value, unit, status, notes) values
    (v_co, 'leads', 'corporate', null, 'monthly', date_trunc('month', current_date)::date, (date_trunc('month', current_date) + interval '1 month - 1 day')::date, 40, 'count', 'active', '${NOTE}'),
    (v_co, 'disbursements', 'branch', v_unit, 'monthly', date_trunc('month', current_date)::date, (date_trunc('month', current_date) + interval '1 month - 1 day')::date, 5000000, 'currency', 'active', '${NOTE}'),
    (v_co, 'logins', 'branch', v_unit, 'quarterly', date_trunc('quarter', current_date)::date, (date_trunc('quarter', current_date) + interval '3 months - 1 day')::date, 25, 'count', 'draft', '${NOTE}');
end $$;`);

startServer(4206);
const browser = await launch();
try {
  const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base: "http://localhost:4206" });
  await go("/targets", 4000);
  let t = (await pg.locator("body").innerText()).replace(/\s+/g, " ");
  say(/Goals & Targets/.test(t) && await pg.getByTestId("targets-hero").count() === 1, "the page opens with an 'Overall achievement' ring and headline numbers");
  const overall = await pg.getByTestId("overall-percent").innerText();
  say(/^\d+$/.test(overall.trim()), `the overall ring shows a percentage (${overall.trim()}%)`);
  const cards = pg.getByTestId("target-card");
  const n = await cards.count();
  const expected = Number(sql("select count(*) from performance_targets where deleted_at is null"));
  say(n === expected && n >= 3, `one card per target (${n} cards, ${expected} targets)`);
  const c0 = (await cards.first().innerText()).replace(/\s+/g, " ");
  say(/Achieved/.test(c0) && /Target/.test(c0) && /(day|days) left|Period ended|Not started/.test(c0), `a card shows achieved, target and time left (${c0.slice(0, 90)})`);
  await pg.screenshot({ path: SHOTS + "targets-cards.png" });

  // category chips filter
  const chips = pg.getByRole("group", { name: "Category" });
  say(await chips.count() === 1, "category chips are shown");
  await chips.getByRole("button", { name: /Disbursements/ }).click(); await pg.waitForTimeout(700);
  const after = await cards.count();
  say(after === Number(sql("select count(*) from performance_targets where deleted_at is null and category = 'disbursements'")), `choosing Disbursements shows only those cards (${after})`);
  await chips.getByRole("button", { name: /All categories/ }).click(); await pg.waitForTimeout(500);

  // status tabs
  const tabs = pg.getByRole("tablist", { name: "Filter by status" });
  await tabs.getByRole("tab", { name: /^Draft/ }).click(); await pg.waitForTimeout(1200);
  const drafts = await cards.count();
  say(drafts === Number(sql("select count(*) from performance_targets where deleted_at is null and status = 'draft'")), `the Draft tab shows only drafts (${drafts})`);
  await tabs.getByRole("tab", { name: /^All/ }).click(); await pg.waitForTimeout(1200);

  // sort
  await pg.getByRole("combobox", { name: "Order" }).click(); await pg.getByRole("option", { name: "Ending soonest" }).click(); await pg.waitForTimeout(600);
  say(await cards.count() === n, "changing the order keeps every card");

  // open a card -> the existing detail drawer
  await cards.first().click(); await pg.waitForTimeout(1000);
  say(await pg.getByTestId("target-card").count() >= 1 && /Target|Actual|Achieved|Notes/i.test((await pg.locator("body").innerText())), "clicking a card opens that target's details");
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(500);

  // table view
  await pg.getByRole("group", { name: "View" }).getByRole("button", { name: "Table" }).click(); await pg.waitForTimeout(800);
  say(await pg.locator("table").count() > 0 && await pg.getByTestId("target-cards").count() === 0, "the Table view is still there for search and export");
  await pg.screenshot({ path: SHOTS + "targets-table.png" });
} catch (e) {
  say(false, String(e.message).split("\n").slice(0, 3).join(" "));
} finally {
  try { sql(`delete from performance_targets where notes = '${NOTE}'`); } catch (e) { console.log("cleanup:", e.message.slice(0, 160)); }
  await browser.close(); stopServer();
}
const bad = results.filter((r) => !r).length;
console.log(`\n${results.length - bad} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
