/**
 * My Team: the person looking at the page is shown first as a profile card, the rest of the team follows as before.
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-team-you.mjs
 */
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-6);
const ROLE = `qa_tl_${RUN}`, MGR = `qa.mgr.${RUN}@borofirst.test`, MGR_NAME = `QA Manager ${RUN}`, SUBS = [`QA Teammate A ${RUN}`, `QA Teammate B ${RUN}`];

sql(`do $$ declare v_co uuid; v_role uuid; v_mgr_emp uuid; v_unit uuid; v_dept uuid; v_des uuid; v_auth uuid; v_user uuid; i int; begin
  select id into v_co from companies where deleted_at is null order by created_at limit 1;
  select id into v_unit from org_units where name = 'Indore Branch';
  select id into v_dept from departments where deleted_at is null order by name limit 1;
  select id into v_des from designations where deleted_at is null order by name limit 1;
  insert into roles (company_id, code, name, principal_type, scope_level) values (v_co, '${ROLE}', 'QA Team Lead', 'employee', 'branch') returning id into v_role;
  insert into role_permissions (role_id, permission_id) select v_role, id from permissions where code in ('dashboard.view','leads.view');
  v_auth := gen_random_uuid();
  insert into auth.users (id, email) values (v_auth, '${MGR}');
  insert into users (auth_user_id, full_name, phone, principal_type, status, email) values (v_auth, '${MGR_NAME}', '9876500001', 'employee', 'active', '${MGR}') returning id into v_user;
  insert into employees (company_id, user_id, employee_code, department_id, org_unit_id, designation_id, joined_on) values (v_co, v_user, 'QM-${RUN}', v_dept, v_unit, v_des, current_date - 40) returning id into v_mgr_emp;
  insert into user_roles (user_id, role_id) values (v_user, v_role);
  i := 0;
  foreach v_auth in array array[gen_random_uuid(), gen_random_uuid()] loop
    i := i + 1;
    insert into auth.users (id, email) values (v_auth, 'qa.sub' || i || '.${RUN}@borofirst.test');
    insert into users (auth_user_id, full_name, principal_type, status, email) values (v_auth, case i when 1 then '${SUBS[0]}' else '${SUBS[1]}' end, 'employee', 'active', 'qa.sub' || i || '.${RUN}@borofirst.test') returning id into v_user;
    insert into employees (company_id, user_id, employee_code, department_id, org_unit_id, designation_id, reporting_manager_id, joined_on) values (v_co, v_user, 'QS' || i || '-${RUN}', v_dept, v_unit, v_des, v_mgr_emp, current_date - 5);
  end loop;
end $$;`);

startServer(4202);
const browser = await launch();
try {
  const { pg, go } = await openAs(browser, MGR, { width: 1366, height: 900, base: "http://localhost:4202" });
  await go("/manager/team", 4000);
  const card = pg.getByTestId("my-card");
  say(await card.count() === 1, "My Team opens with a profile card for the person looking at the page");
  const c = (await card.innerText()).replace(/\s+/g, " ");
  say(c.includes(MGR_NAME) && /\byou\b/i.test(c) && c.includes("QA Team Lead") && c.includes("Indore Branch") && c.includes(`QM-${RUN}`), `the card shows my name, 'You', my full role name, branch and employee code (${c.slice(0, 110)}…)`);
  say(/\d+ (people|person) below you/.test(c), `the card shows how many people are in my team (${(c.match(/\d+ (people|person) below you/) ?? [])[0]})`);
  const box = await card.boundingBox();
  const firstTable = await pg.locator("table").first().boundingBox();
  say(box && firstTable && box.y < firstTable.y, "the card sits above the team list");
  const rows = (await pg.locator("tbody").first().innerText()).replace(/\s+/g, " ");
  say(SUBS.every((n) => rows.includes(n)), "the team list still shows the other people as before");
  say(new RegExp(`${MGR_NAME}\\s*You`, "i").test(rows), "my own row in the list carries a small 'You' mark");
  const others = (await pg.locator("tbody tr").filter({ hasText: SUBS[0] }).innerText()).replace(/\s+/g, " ");
  say(!/\byou\b/i.test(others), "other people's rows have no 'You' mark");
  await pg.screenshot({ path: SHOTS + "team-you.png" });
} catch (e) {
  say(false, String(e.message).split("\n").slice(0, 3).join(" "));
} finally {
  try {
    sql(`update users set deleted_at = now(), status = 'inactive' where email like 'qa.%.${RUN}@borofirst.test' or email = '${MGR}';
         update employees set deleted_at = now() where employee_code in ('QM-${RUN}', 'QS1-${RUN}', 'QS2-${RUN}');
         delete from user_roles where role_id = (select id from roles where code = '${ROLE}');
         delete from role_permissions where role_id = (select id from roles where code = '${ROLE}');
         delete from roles where code = '${ROLE}';`);
  } catch (e) { console.log("cleanup:", e.message.slice(0, 160)); }
  await browser.close(); stopServer();
}
const bad = results.filter((r) => !r).length;
console.log(`\n${results.length - bad} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
