/**
 * A branch manager who may CREATE leads but was not ticked "view", page blocking, role-driven form choices,
 * the Users list filters, and Designation on edit.
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-access.mjs
 */
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const q1 = (s) => sql(s).split("\n")[0];
const RUN = String(Date.now()).slice(-6);
const ROLE = `qa_bsm_${RUN}`, EMAIL = `qa.bsm.${RUN}@borofirst.test`;

// a role with exactly what the live Branch Sales Manager had: create + edit leads, no "view"
function fixtures() {
  sql(`do $$ declare v_co uuid; v_role uuid; v_auth uuid := gen_random_uuid(); v_user uuid; begin
    select id into v_co from companies where deleted_at is null order by created_at limit 1;
    insert into roles (company_id, code, name, principal_type, scope_level) values (v_co, '${ROLE}', 'QA Branch Lead Maker', 'employee', 'branch') returning id into v_role;
    insert into role_permissions (role_id, permission_id) select v_role, id from permissions
      where code in ('dashboard.view','followups.view','followups.edit','documents.view','leads.create','leads.edit');
    insert into auth.users (id, email) values (v_auth, '${EMAIL}');
    insert into users (auth_user_id, full_name, principal_type, status, email) values (v_auth, 'QA Lead Maker ${RUN}', 'employee', 'active', '${EMAIL}') returning id into v_user;
    insert into employees (company_id, user_id, employee_code, department_id, org_unit_id, designation_id, joined_on)
      values (v_co, v_user, 'QA-${RUN}', (select id from departments where code = 'SALES'), (select id from org_units where name = 'Indore Branch'),
              (select id from designations where code = 'BRM'), current_date);
    insert into user_roles (user_id, role_id) values (v_user, v_role);
  end $$;`);
}
function cleanup() {
  try {
    sql(`update users set deleted_at = now(), status = 'inactive' where email = '${EMAIL}';
         delete from user_roles where role_id = (select id from roles where code = '${ROLE}');
         delete from role_permissions where role_id = (select id from roles where code = '${ROLE}');
         delete from roles where code = '${ROLE}';`);
  } catch (e) { console.log("cleanup:", e.message.slice(0, 160)); }
}

fixtures();
startServer(4191);
const base = "http://localhost:4191";
const browser = await launch();
const wait = (pg, ms = 900) => pg.waitForTimeout(ms);
const body = async (pg) => (await pg.locator("body").innerText()).replace(/\s+/g, " ");

try {
  // ── 1. a blocked page goes to the dashboard; "create" is enough to make leads ──
  {
    const { pg, go } = await openAs(browser, EMAIL, { width: 1366, height: 900, base });
    await go("/roles", 3500);
    say(new URL(pg.url()).pathname === "/dashboard", `opening Roles & Permissions without the right lands on the dashboard (${new URL(pg.url()).pathname})`);
    say(!/Access restricted/i.test(await body(pg)), "no 'Access restricted' screen");
    say(await pg.locator("aside a[href='/leads'], nav a[href='/leads']").count() > 0, "the Leads menu shows for a role that may create leads");
    const dashNew = pg.getByRole("button", { name: /new lead/i }).first();
    say(await dashNew.count() > 0, "the dashboard has a New Lead button");
    await dashNew.click(); await wait(pg, 900);
    say(new URL(pg.url()).pathname === "/dashboard" && /Assign to/.test(await body(pg)), "it opens the New Lead form right there");
    const f = pg.locator("[role=dialog], div.fixed").filter({ hasText: "Assign to" }).last();
    await f.getByPlaceholder("Rahul").first().fill(`Lead${RUN}`).catch(async () => { await f.locator("input").first().fill(`Lead${RUN}`); });
    await pg.screenshot({ path: SHOTS + "acc-dashboard-newlead.png" });
    await pg.keyboard.press("Escape"); await wait(pg, 600);

    await go("/leads", 3000);
    say(new URL(pg.url()).pathname === "/leads", "the Leads page opens (" + new URL(pg.url()).pathname + ")");
    await pg.screenshot({ path: SHOTS + "acc-leads.png" });
    await pg.getByRole("button", { name: /new lead/i }).first().click(); await wait(pg, 900);
    const d = pg.locator("[role=dialog], div.fixed").filter({ hasText: "Assign to" }).last();
    const under = (label) => d.locator(`xpath=.//label[starts-with(normalize-space(.), "${label}")]/following-sibling::*[1]`).first();
    const typeIn = async (label, value) => under(label).locator("xpath=self::input | .//input").first().fill(value);
    await typeIn("First name", `Lead${RUN}`);
    await typeIn("Last name", "Tester");
    await typeIn("Mobile number", "9876501234");
    await under("Source").locator("xpath=self::button | .//button").first().click(); await wait(pg, 400);
    await pg.getByRole("option").first().click(); await wait(pg, 300);
    await d.locator("button[role=checkbox], input[type=checkbox]").last().click(); await wait(pg, 300);
    await d.getByRole("button", { name: /create lead|save|add lead/i }).last().click(); await wait(pg, 2500);
    const row = q1(`select first_name || '|' || coalesce((select u.full_name from employees e join users u on u.id = e.user_id where e.id = l.assigned_to_id), '-') from leads l where first_name = 'Lead${RUN}'`);
    say(row === `Lead${RUN}|QA Lead Maker ${RUN}`, `the lead is created and owned by the person who made it: ${row || "nothing saved"}`);
    await pg.context().close();
  }

  // ── 2. ticking a lead action also ticks "view" ──
  {
    const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base });
    await go("/roles", 3000);
    await pg.getByPlaceholder(/search/i).first().fill("QA Branch Lead Maker"); await wait(pg);
    await pg.getByText("QA Branch Lead Maker").first().click(); await wait(pg, 1500);
    const box = pg.locator("label", { hasText: /^assign — Give leads to staff/ }).locator("input");
    await box.first().click(); await wait(pg, 2200);
    say(Number(q1(`select count(*) from role_permissions rp join permissions p on p.id = rp.permission_id where rp.role_id = (select id from roles where code = '${ROLE}') and p.code = 'leads.view'`)) === 1, "ticking a lead permission ticks 'view' leads too");
    await pg.context().close();
  }

  // ── 3. the Create User form follows the role ──
  {
    const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base });
    await go("/users", 3500);
    await pg.getByRole("button", { name: /create user/i }).first().click(); await wait(pg);
    const f = pg.locator("[role=dialog]").last();
    const box = (label) => f.locator(`xpath=.//label[starts-with(normalize-space(.),'${label}')]/following-sibling::*[1]`).first();
    const open = async (label) => { await box(label).click(); await wait(pg, 350); const o = (await pg.locator("[cmdk-item]").allInnerTexts()).map((s) => s.split("\n")[0].trim()); return o; };
    const roles = await open("Role");
    say(!roles.some((r) => /^(Customer|Partner|Partner Applicant)$/.test(r)), "the Role list has no customer or partner roles");
    await pg.locator("[cmdk-item]", { hasText: "Branch Sales Manager" }).first().click(); await wait(pg, 500);
    say(/Sales/.test(await box("Department").innerText()), "choosing the role fills the Department (Sales)");
    say(/Branch Sales Manager/.test(await box("Designation").innerText()), "...and the Designation (Branch Sales Manager)");
    const depts = await open("Department"); await pg.keyboard.press("Escape");
    say(depts.length === 1 && depts[0] === "Sales", `only the fitting department is offered: ${depts.join(", ")}`);
    const desigs = await open("Designation"); await pg.keyboard.press("Escape");
    say(desigs.length >= 1 && desigs.every((d) => /Branch Sales Manager/i.test(d)), `only that role's designations are offered: ${desigs.join(", ")}`);
    const branches = await open("Branch"); await pg.keyboard.press("Escape");
    say(branches.length > 0 && !branches.some((b) => /Zone|Region/i.test(b)), `a branch role is offered branches, not zones or regions: ${branches.join(", ")}`);
    await f.getByText("Show all departments").click(); await wait(pg, 300);
    const all = await open("Department"); await pg.keyboard.press("Escape");
    say(all.length > 5, `'Show all departments' brings the rest back (${all.length})`);
    await open("Role"); await pg.locator("[cmdk-item]", { hasText: "Relationship Manager" }).first().click(); await wait(pg, 500);
    say(/Relationship Manager/.test(await box("Designation").innerText()), "changing the role changes the designation with it");
    // a department made after the designations were (so it owns none): all designations are still offered
    sql(`insert into departments (company_id, code, name) select id, 'QA-EMPTY', 'QA Empty Dept' from companies where deleted_at is null order by created_at limit 1 on conflict do nothing`);
    await pg.keyboard.press("Escape"); await wait(pg, 400);
    await pg.reload(); await wait(pg, 3000);
    await pg.getByRole("button", { name: /create user/i }).first().click(); await wait(pg);
    const g = pg.locator("[role=dialog]").last();
    const boxG = (label) => g.locator(`xpath=.//label[starts-with(normalize-space(.),'${label}')]/following-sibling::*[1]`).first();
    await boxG("Role").click(); await wait(pg, 350); await pg.locator("[cmdk-item]", { hasText: "Relationship Manager" }).first().click(); await wait(pg, 400);
    await g.getByText("Show all departments").click(); await wait(pg, 300);
    await boxG("Department").click(); await wait(pg, 350); await pg.locator("[cmdk-item]", { hasText: "QA Empty Dept" }).first().click(); await wait(pg, 500);
    const formText = (await g.innerText()).replace(/\s+/g, " ");
    await boxG("Designation").click(); await wait(pg, 350);
    const fb = (await pg.locator("[cmdk-item]").allInnerTexts()).map((s) => s.split("\n")[0].trim());
    say(fb.includes("Relationship Manager") && /no designations of its own/.test(formText), `a department with no designations of its own still offers the role's designation and says so: ${fb.join(", ")}`);
    await pg.keyboard.press("Escape"); await g.getByText("Show all designations").click(); await boxG("Designation").click(); await wait(pg, 350);
    say((await pg.locator("[cmdk-item]").count()) > 5, "'Show all designations' lists every designation");
    await pg.keyboard.press("Escape");
    sql(`delete from departments where code = 'QA-EMPTY'`);
    await pg.screenshot({ path: SHOTS + "acc-create-user.png" });
    await pg.keyboard.press("Escape"); await wait(pg, 500);

    // ── 4. the list filters depend on each other ──
    await go("/users", 3000);
    await pg.getByRole("button", { name: "Internal Staff" }).click(); await wait(pg);
    let t = await body(pg);
    say(/branch\.indore@borofirst\.test/.test(t) && !/customer@borofirst\.test/.test(t), "Internal Staff now holds every staff role, and no customers");
    const chips = (await pg.locator("button[aria-pressed]").allInnerTexts()).join(" | ");
    say(!/Customer(?! Success)|^Partner| Partner Applicant/.test(chips) && /Relationship Manager/.test(chips), "the role chips on that tab have no customer or partner roles");
    await pg.locator("button[aria-pressed]", { hasText: "Accounts Executive" }).first().click(); await wait(pg);
    await pg.getByRole("combobox", { name: "All designations" }).click(); await wait(pg, 400);
    const opts = (await pg.getByRole("option").allInnerTexts()).map((s) => s.trim());
    say(opts.length <= 3 && opts.some((o) => /Accounts Executive/.test(o)) && !opts.some((o) => /Branch Sales Manager/.test(o)), `after choosing a role, the designation filter offers only its designations: ${opts.join(", ")}`);
    await pg.keyboard.press("Escape");
    await pg.getByRole("button", { name: "Customers" }).click(); await wait(pg);
    say(await pg.getByRole("combobox", { name: "All departments" }).count() === 0, "the Customers tab offers no department filter");
    await pg.screenshot({ path: SHOTS + "acc-users-filters.png" });

    // ── 5. designation on edit is saved ──
    await pg.getByRole("button", { name: "All Users" }).click(); await wait(pg);
    await pg.getByPlaceholder(/search name/i).fill(EMAIL); await wait(pg);
    await pg.getByText(`QA Lead Maker ${RUN}`).first().click(); await wait(pg, 1200);
    say(/Designation/.test(await body(pg)), "the person's window shows their Designation");
    await pg.getByRole("button", { name: /^edit/i }).first().click(); await wait(pg, 700);
    const ed = pg.locator("[role=dialog]").last();
    const desigBox = ed.locator(`xpath=.//label[starts-with(normalize-space(.),'Designation')]/following-sibling::*[1]`).first();
    say(/Branch Sales Manager/.test(await desigBox.innerText()), "Edit opens with the designation filled in");
    await desigBox.click(); await wait(pg, 350);
    if (await ed.getByText(/Show all in/).count()) { await pg.keyboard.press("Escape"); await ed.getByText(/Show all in/).click(); await desigBox.click(); await wait(pg, 350); }
    await pg.locator("[cmdk-item]", { hasText: "Team Leader" }).first().click(); await wait(pg, 400);
    await ed.getByRole("button", { name: /save changes/i }).click(); await wait(pg, 2000);
    say(q1(`select d.name from employees e join users u on u.id = e.user_id join designations d on d.id = e.designation_id where u.email = '${EMAIL}'`) === "Team Leader", "the new designation is saved");
    await pg.context().close();
  }
} catch (e) {
  say(false, "flow crashed: " + String(e).slice(0, 500));
} finally {
  cleanup();
  await browser.close();
  stopServer();
}
const bad = results.filter((r) => !r).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad ? 1 : 0);
