/**
 * "Reports to" must show the person's manager even when that manager sits at another office
 * (a branch employee whose manager is at Head Office could not read the manager's record, so it was blank).
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-reports-to.mjs
 */
import { launch, openAs, startServer, stopServer, sql } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-6);
const ROLE = `qa_rep_${RUN}`, EMAIL = `qa.rep.${RUN}@borofirst.test`, NAME = `QA Reporter ${RUN}`;
const boss = sql("select u.full_name from users u where u.email = 'superadmin@borofirst.test'");

sql(`do $$ declare v_co uuid; v_role uuid; v_auth uuid := gen_random_uuid(); v_user uuid; v_boss uuid; begin
  select id into v_co from companies where deleted_at is null order by created_at limit 1;
  select e.id into v_boss from employees e join users u on u.id = e.user_id where u.email = 'superadmin@borofirst.test';
  insert into roles (company_id, code, name, principal_type, scope_level) values (v_co, '${ROLE}', 'QA Self Only', 'employee', 'self') returning id into v_role;
  insert into role_permissions (role_id, permission_id) select v_role, id from permissions where code in ('dashboard.view');
  insert into auth.users (id, email) values (v_auth, '${EMAIL}');
  insert into users (auth_user_id, full_name, principal_type, status, email) values (v_auth, '${NAME}', 'employee', 'active', '${EMAIL}') returning id into v_user;
  insert into employees (company_id, user_id, employee_code, department_id, org_unit_id, designation_id, reporting_manager_id, joined_on)
    values (v_co, v_user, 'QA-${RUN}', (select id from departments where deleted_at is null order by name limit 1), (select id from org_units where name = 'Indore Branch'),
            (select id from designations where deleted_at is null order by name limit 1), v_boss, current_date);
  insert into user_roles (user_id, role_id) values (v_user, v_role);
end $$;`);

startServer(4201);
const browser = await launch();
try {
  const { pg, go } = await openAs(browser, EMAIL, { width: 1366, height: 900, base: "http://localhost:4201" });
  await go("/profile", 3500);
  const t = (await pg.locator("body").innerText()).replace(/\s+/g, " ");
  const m = t.match(/Reports to\s*(.*?)\s*(What I can access|$)/);
  say(t.includes(boss) && /Reports to/.test(t) && new RegExp(`Reports to\\s*${boss.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(t), `a branch employee's profile shows who they report to (${boss}) — page says: "${(m?.[1] ?? "").slice(0, 60)}"`);

  say(!/Permissions\s*\d+ in total/.test(t) && /What I can access/.test(t) && /Roles/.test(t), "a person who is not Super Admin does not see the 'Permissions … in total' line");

  // the top of the line says so plainly
  const { pg: pa, go: goa } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base: "http://localhost:4201" });
  await goa("/profile", 3500);
  const ta = (await pa.locator("body").innerText()).replace(/\s+/g, " ");
  say(/Reports to\s*No one — top of the reporting line/.test(ta), "the person at the top of the line sees 'No one — top of the reporting line' instead of a blank");
  say(/Permissions\s*\d+ in total/.test(ta), "Super Admin still sees the permissions count");
} catch (e) {
  say(false, String(e.message).split("\n").slice(0, 3).join(" "));
} finally {
  try {
    sql(`update users set deleted_at = now(), status = 'inactive' where email = '${EMAIL}';
         update employees set deleted_at = now() where employee_code = 'QA-${RUN}';
         delete from user_roles where role_id = (select id from roles where code = '${ROLE}');
         delete from role_permissions where role_id = (select id from roles where code = '${ROLE}');
         delete from roles where code = '${ROLE}';`);
  } catch (e) { console.log("cleanup:", e.message.slice(0, 160)); }
  await browser.close(); stopServer();
}
const bad = results.filter((r) => !r).length;
console.log(`\n${results.length - bad} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
