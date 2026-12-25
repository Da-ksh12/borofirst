/** Before 15-ADMIN-TOOLS.sql: the new screens must still open and nothing breaks.
 *  QA_DB=bf_pre PGRST=http://127.0.0.1:3197 node scripts/qa/flows-admin-legacy.mjs */
import { launch, openAs, startServer, stopServer, sql } from "./lib.mjs";
const results = []; const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-6);
sql(`do $$ declare v_co uuid; v_src uuid; v_emp uuid; begin
  select id into v_co from companies where deleted_at is null order by created_at limit 1; select id into v_src from lead_sources limit 1; select id into v_emp from employees limit 1;
  alter table leads disable trigger user;
  insert into leads (company_id, lead_number, first_name, phone, lead_source_id, assigned_to_id, assigned_at, status, org_unit_id)
    values (v_co, 'L-LG-${RUN}', 'Legacy${RUN}', '9000000011', v_src, v_emp, now(), 'new', (select org_unit_id from employees where id = v_emp));
  alter table leads enable trigger user;
end $$;`, "bf_pre");
startServer(4198);
const browser = await launch();
const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 860, base: "http://localhost:4198" });
const body = async () => (await pg.locator("body").innerText()).replace(/\s+/g, " ");
try {
  await go("/leads", 3000);
  await pg.getByPlaceholder(/search/i).first().fill(`Legacy${RUN}`); await pg.waitForTimeout(1500);
  const row = pg.locator("tbody tr").first();
  say(/Assigned/.test(await row.innerText()) && !/\bNew\b/.test(await row.innerText()), "an assigned lead still marked new shows as Assigned (database not updated yet)");
  await row.click(); await pg.waitForTimeout(1200);
  say(/Current stage/.test(await body()), "its journey shows the Assigned stage as current");
  await pg.keyboard.press("Escape");
  await go("/partners", 3000);
  say(/Channel Partners/.test(await body()) && (await pg.locator("tbody tr").count()) > 0, "Channel Partners opens before the update");
  await pg.locator("tbody tr").first().click(); await pg.waitForTimeout(1800);
  say(/Edit details/.test(await body()), "the partner profile opens before the update");
  await pg.keyboard.press("Escape");
  await go("/profile", 2500); say(/What I can access/.test(await body()), "My Profile opens");
  await go("/settings", 2500); say(/Password & devices/.test(await body()), "Settings opens");
} catch (e) { say(false, "script error: " + e.message.split("\n")[0]); }
finally { try { sql(`delete from leads where lead_number = 'L-LG-${RUN}'`, "bf_pre"); } catch {} stopServer(); await browser.close(); }
const failed = results.filter((x) => !x).length; console.log(`\n${results.length - failed}/${results.length} checks passed`); process.exit(failed ? 1 : 0);
