/**
 * Every tick in Roles & Permissions shows or hides the right menu / button, in the real app.
 * Builds throw-away people with exact ticks, signs in as each, and removes them afterwards.
 *
 *   QA_DB=bf_pre PGRST=http://127.0.0.1:3197 node scripts/qa/flows-permissions-legacy.mjs
 */
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-5);

/** A signed-in-able person who holds exactly `perms` under a role code the portal has never heard of. */
function person(tag, perms, scope = "company") {
  const email = `${tag}${RUN}@wt.test`;
  sql(`do $$ declare v_co uuid; v_role uuid; v_user uuid; v_auth uuid := gen_random_uuid(); begin
    select id into v_co from companies where deleted_at is null order by created_at limit 1;
    insert into roles (company_id, code, name, principal_type, scope_level) values (v_co, 'wtui_${tag}${RUN}', 'WT ${tag}', 'employee', '${scope}') returning id into v_role;
    insert into role_permissions (role_id, permission_id) select v_role, id from permissions where code = any (string_to_array('${perms.join(",")}', ','));
    insert into auth.users (id, email) values (v_auth, '${email}');
    insert into users (auth_user_id, full_name, principal_type, status, email) values (v_auth, 'WT ${tag}', 'employee', 'active', '${email}') returning id into v_user;
    insert into employees (company_id, user_id, employee_code, department_id, org_unit_id, designation_id, joined_on)
      values (v_co, v_user, 'WTU-${tag}${RUN}', (select id from departments order by created_at limit 1), (select id from org_units where name = 'Indore Branch'), (select id from designations order by created_at limit 1), current_date);
    insert into user_roles (user_id, role_id) values (v_user, v_role);
  end $$;`);
  return email;
}
function cleanup() {
  // People who posted a journal entry cannot be erased (the books are immutable), so they are switched off instead.
  try {
    sql(`update users set deleted_at = now(), status = 'inactive' where email like '%${RUN}@wt.test';
         delete from user_roles where user_id in (select id from users where email like '%${RUN}@wt.test');
         delete from notifications where recipient_user_id in (select id from users where email like '%${RUN}@wt.test');
         delete from role_permissions where role_id in (select id from roles where code like 'wtui\\_%${RUN}');
         delete from roles where code like 'wtui\\_%${RUN}';
         delete from customers where customer_code like 'C-WTUI-${RUN}%';`);
  } catch (err) { console.log("cleanup:", err.message.slice(0, 200)); }
}

startServer(4196);
const base = "http://localhost:4196";
const browser = await launch();
const as = (email) => openAs(browser, email, { width: 1366, height: 800, base });
const wait = (pg, ms = 900) => pg.waitForTimeout(ms);
const text = async (pg) => (await pg.locator("body").innerText()).replace(/\s+/g, " ");

try {
  // The database has NOT been updated yet: everything people can do today must still be there.
  const lead = person("lgleads", ["dashboard.view", "leads.view"]);
  let s = await as(lead); await s.go("/leads", 2500);
  say((await s.pg.getByRole("button", { name: /export/i }).count()) > 0, "before the SQL update: Export still shown to a person without the new tick");
  await s.go("/notifications", 2200);
  say(!/alerts are switched off/i.test(await text(s.pg)), "before the SQL update: Notifications still open");
  await s.pg.context().close();

  const kyc = person("lgkyc", ["dashboard.view", "kyc.view", "kyc.edit"]);
  s = await as(kyc); await s.go("/kyc", 2500);
  say((await s.pg.getByRole("button", { name: /^approve$/i }).count()) > 0 || Number(sql("select count(*) from customer_kyc where status in ('submitted','under_review','in_progress')")) === 0, "before the SQL update: kyc.edit can still approve");
  await s.pg.context().close();

  const cfg = person("lgcfg", ["dashboard.view", "roles.view", "settings.configure"]);
  s = await as(cfg); await s.go("/roles", 2500);
  say((await s.pg.getByRole("button", { name: /new role/i }).count()) > 0, "before the SQL update: settings.configure can still create roles");
  await s.pg.context().close();

  const cust = person("lgcust", ["dashboard.view", "customers.view", "customers.edit"]);
  s = await as(cust); await s.go("/customers/all", 2800);
  say(!(await s.pg.getByRole("button", { name: /^remove$/i }).count()), "before the SQL update: no new Remove button appears for customer editors");
  await s.pg.context().close();

  const pay = person("lgpay", ["dashboard.view", "payroll.view", "hr.view", "hr.edit"]);
  s = await as(pay); await s.go("/hr/payroll", 2800);
  say((await s.pg.getByRole("button", { name: /new payroll run|add salary structure/i }).count()) > 0, "before the SQL update: hr.edit still runs payroll");
  await s.pg.context().close();
} catch (e) {
  say(false, "script error: " + (e.stack || e.message).split("\n").slice(0, 3).join(" | "));
} finally {
  cleanup();
  stopServer();
  await browser.close();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
