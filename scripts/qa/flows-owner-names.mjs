/**
 * Lead Operations (and every list that shows an owner): the person's NAME is shown, not their employee code,
 * even when the viewer is not allowed to open that person's user record.
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-owner-names.mjs
 */
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-6);
const ROLE = `qa_bv_${RUN}`, VIEWER = `qa.viewer.${RUN}@borofirst.test`, OWNER_NAME = `QA Lead Owner ${RUN}`, OWNER_CODE = `QO-${RUN}`, LEAD = `QA-ON-${RUN}`;

sql(`do $$ declare v_co uuid; v_role uuid; v_unit uuid; v_dept uuid; v_des uuid; v_auth uuid; v_user uuid; v_owner_emp uuid; v_src uuid; begin
  select id into v_co from companies where deleted_at is null order by created_at limit 1;
  select id into v_unit from org_units where name = 'Indore Branch';
  select id into v_dept from departments where deleted_at is null order by name limit 1;
  select id into v_des from designations where deleted_at is null order by name limit 1;
  select id into v_src from lead_sources order by created_at limit 1;
  insert into roles (company_id, code, name, principal_type, scope_level) values (v_co, '${ROLE}', 'QA Branch Viewer', 'employee', 'branch') returning id into v_role;
  insert into role_permissions (role_id, permission_id) select v_role, id from permissions where code in ('dashboard.view','leads.view');
  -- the viewer
  v_auth := gen_random_uuid();
  insert into auth.users (id, email) values (v_auth, '${VIEWER}');
  insert into users (auth_user_id, full_name, principal_type, status, email) values (v_auth, 'QA Viewer ${RUN}', 'employee', 'active', '${VIEWER}') returning id into v_user;
  insert into employees (company_id, user_id, employee_code, department_id, org_unit_id, designation_id, joined_on) values (v_co, v_user, 'QV-${RUN}', v_dept, v_unit, v_des, current_date);
  insert into user_roles (user_id, role_id) values (v_user, v_role);
  -- the owner: same branch, NOT in the viewer's reporting line (so the viewer cannot read the owner's user record)
  v_auth := gen_random_uuid();
  insert into auth.users (id, email) values (v_auth, 'qa.owner.${RUN}@borofirst.test');
  insert into users (auth_user_id, full_name, principal_type, status, email) values (v_auth, '${OWNER_NAME}', 'employee', 'active', 'qa.owner.${RUN}@borofirst.test') returning id into v_user;
  insert into employees (company_id, user_id, employee_code, department_id, org_unit_id, designation_id, joined_on) values (v_co, v_user, '${OWNER_CODE}', v_dept, v_unit, v_des, current_date) returning id into v_owner_emp;
  alter table leads disable trigger user;
  insert into leads (company_id, lead_number, first_name, phone, lead_source_id, consent_confirmed, assigned_to_id, assigned_at, status, org_unit_id)
    values (v_co, '${LEAD}', 'Owned${RUN}', '97${RUN}01', v_src, true, v_owner_emp, now(), 'assigned', v_unit);
  alter table leads enable trigger user;
end $$;`);

startServer(4204);
const browser = await launch();
try {
  const { pg, go } = await openAs(browser, VIEWER, { width: 1366, height: 900, base: "http://localhost:4204" });
  await go("/ops/leads", 4000);
  const row = pg.locator("tbody tr").filter({ hasText: LEAD }).first();
  say(await row.count() > 0, "the viewer can see the test lead on Lead Operations");
  const text = (await row.innerText()).replace(/\s+/g, " ");
  say(text.includes(OWNER_NAME), `the Owner column shows the person's name (${text})`);
  say(!text.includes(OWNER_CODE), "…and not the employee code");
  await pg.screenshot({ path: SHOTS + "owner-names.png" });
} catch (e) {
  say(false, String(e.message).split("\n").slice(0, 3).join(" "));
} finally {
  try {
    sql(`delete from leads where lead_number = '${LEAD}';
         update users set deleted_at = now(), status = 'inactive' where email in ('${VIEWER}', 'qa.owner.${RUN}@borofirst.test');
         update employees set deleted_at = now() where employee_code in ('QV-${RUN}', '${OWNER_CODE}');
         delete from user_roles where role_id = (select id from roles where code = '${ROLE}');
         delete from role_permissions where role_id = (select id from roles where code = '${ROLE}');
         delete from roles where code = '${ROLE}';`);
  } catch (e) { console.log("cleanup:", e.message.slice(0, 160)); }
  await browser.close(); stopServer();
}
const bad = results.filter((r) => !r).length;
console.log(`\n${results.length - bad} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
