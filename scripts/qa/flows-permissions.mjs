/**
 * Every tick in Roles & Permissions shows or hides the right menu / button, in the real app.
 * Builds throw-away people with exact ticks, signs in as each, and removes them afterwards.
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-permissions.mjs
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

startServer(4195);
const base = "http://localhost:4195";
const browser = await launch();
const as = (email) => openAs(browser, email, { width: 1366, height: 800, base });
const wait = (pg, ms = 900) => pg.waitForTimeout(ms);
const text = async (pg) => (await pg.locator("body").innerText()).replace(/\s+/g, " ");

try {
  // ── A. the Roles window explains every tick ─────────────────────────────────
  {
    const { pg, go } = await as("superadmin@borofirst.test");
    await go("/roles", 2500);
    await pg.locator("tbody tr").first().click();
    await wait(pg, 1500);
    const t = await text(pg);
    say(/Open Analytics page/.test(t) && /Download analytics figures/.test(t) && /Approve payouts/.test(t), "Roles window shows the short description next to every tick");
    await pg.screenshot({ path: SHOTS + "perm-roles-hints.png" });
    await pg.context().close();
  }

  // ── B. a custom role code gets My Tasks ────────────────────────────────────
  {
    const e = person("tasks", ["dashboard.view"], "self");
    const { pg, go } = await as(e);
    await go("/dashboard", 2000);
    say(/My Tasks/.test(await text(pg)), "custom role code sees My Tasks in the menu");
    await pg.context().close();
  }

  // ── C. exports follow the tick ─────────────────────────────────────────────
  {
    const no = person("noexp", ["dashboard.view", "leads.view"]);
    const yes = person("yesexp", ["dashboard.view", "leads.view", "leads.export"]);
    let s = await as(no);
    await s.go("/leads", 2500);
    say(!(await s.pg.getByRole("button", { name: /^export$/i }).count()), "no leads.export -> no Export button on Leads");
    await s.pg.context().close();
    s = await as(yes);
    await s.go("/leads", 2500);
    say((await s.pg.getByRole("button", { name: /export/i }).count()) > 0, "leads.export -> Export button on Leads");
    await s.pg.context().close();
  }

  // ── D. documents: download and print are separate ticks ───────────────────
  {
    const cust = sql(`select id from customers limit 1`);
    sql(`insert into documents (company_id, document_type_id, title, bucket, object_path, file_name, mime_type, file_size_bytes, status, customer_id)
         select c.id, (select id from document_types limit 1), 'WTUI doc ${RUN}', 'customer-documents', 'wt/${RUN}.pdf', '${RUN}.pdf', 'application/pdf', 10, 'uploaded', '${cust}' from companies c limit 1`);
    const none = person("docnone", ["dashboard.view", "documents.view"]);
    const dl = person("docdl", ["dashboard.view", "documents.view", "documents.download", "documents.print"]);
    for (const [e, want, label] of [[none, false, "documents.view alone: no Download / Print"], [dl, true, "download + print ticks: both buttons"]]) {
      const s = await as(e);
      await s.go("/documents", 2500);
      await s.pg.getByText(`WTUI doc ${RUN}`).first().click().catch(() => {});
      await wait(s.pg, 1200);
      const hasDl = (await s.pg.getByRole("button", { name: /^download$/i }).count()) > 0;
      const hasPr = (await s.pg.getByRole("button", { name: /^print$/i }).count()) > 0;
      const opened = (await s.pg.getByText("Private bucket").count()) > 0;
      say(opened && hasDl === want && hasPr === want, `${label} (open=${opened} dl=${hasDl} print=${hasPr})`);
      await s.pg.context().close();
    }
    sql(`delete from documents where title = 'WTUI doc ${RUN}'`);
  }

  // ── E. KYC: start review / approve / reject are separate ticks ─────────────
  {
    const cust = sql(`select id from customers order by created_at limit 1`);
    sql(`delete from customer_kyc where customer_id='${cust}'; insert into customer_kyc (customer_id, status) values ('${cust}', 'submitted')`);
    const view = person("kycview", ["dashboard.view", "kyc.view"]);
    const edit = person("kycedit", ["dashboard.view", "kyc.view", "kyc.edit"]);
    const app = person("kycapp", ["dashboard.view", "kyc.view", "kyc.approve"]);
    let s = await as(view); await s.go("/kyc", 2500);
    say(!(await s.pg.getByRole("button", { name: /approve|reject|start review/i }).count()), "kyc.view alone: no KYC action buttons");
    await s.pg.context().close();
    s = await as(edit); await s.go("/kyc", 2500);
    say((await s.pg.getByRole("button", { name: /start review/i }).count()) > 0 && !(await s.pg.getByRole("button", { name: /^approve$/i }).count()), "kyc.edit: Start review, but not Approve");
    await s.pg.context().close();
    s = await as(app); await s.go("/kyc", 2500);
    const hasApprove = (await s.pg.getByRole("button", { name: /^approve$/i }).count()) > 0;
    say(hasApprove && !(await s.pg.getByRole("button", { name: /^reject$/i }).count()), "kyc.approve: Approve, but not Reject");
    if (hasApprove) { await s.pg.getByRole("button", { name: /^approve$/i }).first().click(); await wait(s.pg, 1800); }
    say(sql(`select status from customer_kyc where customer_id='${cust}'`) === "approved", "Approve really changed the KYC status");
    await s.pg.context().close();
  }

  // ── F. customers: Remove needs customers.delete ───────────────────────────
  {
    sql(`insert into customers (company_id, customer_code, first_name, phone) select id, 'C-WTUI-${RUN}', 'Removable${RUN}', '9000000${RUN.slice(0, 3)}' from companies where deleted_at is null order by created_at limit 1`);
    const edit = person("custedit", ["dashboard.view", "customers.view", "customers.edit"]);
    const del = person("custdel", ["dashboard.view", "customers.view", "customers.delete"]);
    let s = await as(edit); await s.go("/customers/all", 2800);
    say(!(await s.pg.getByRole("button", { name: /^remove$/i }).count()), "customers.edit alone: no Remove button");
    await s.pg.context().close();
    s = await as(del); await s.go("/customers/all", 2800);
    await s.pg.getByPlaceholder("Search…").fill(`Removable${RUN}`).catch(() => {});
    await wait(s.pg, 900);
    const rm = s.pg.getByRole("button", { name: /^remove$/i }).first();
    say((await rm.count()) > 0, "customers.delete: Remove button shown");
    if (await rm.count()) {
      await rm.click(); await wait(s.pg, 500);
      await s.pg.getByRole("alertdialog").getByRole("button", { name: /^remove$/i }).click(); await wait(s.pg, 1800);
    }
    say(sql(`select (deleted_at is not null)::text from customers where customer_code='C-WTUI-${RUN}'`) === "true", "the customer was really removed");
    await s.pg.context().close();
  }

  // ── G. notifications ──────────────────────────────────────────────────────
  {
    const none = person("nview", ["dashboard.view"]);
    const send = person("nsend", ["dashboard.view", "notifications.view", "notifications.create"]);
    let s = await as(none); await s.go("/notifications", 2200);
    say(/alerts are switched off/i.test(await text(s.pg)), "without notifications.view the page says alerts are off");
    await s.pg.context().close();
    s = await as(send); await s.go("/notifications", 2500);
    say((await s.pg.getByRole("button", { name: /send a message/i }).count()) > 0, "notifications.create: Send a message is shown");
    await s.pg.getByRole("button", { name: /send a message/i }).click(); await wait(s.pg, 700);
    const dlg = s.pg.locator("[role='dialog']:has(form)").last();
    await dlg.getByPlaceholder("Holiday on Monday").fill(`WTUI hello ${RUN}`);
    await dlg.getByPlaceholder("What people need to know").fill("Test message");
    await dlg.getByRole("button", { name: /^send$/i }).click(); await wait(s.pg, 2200);
    say(Number(sql(`select count(*) from notifications where title = 'WTUI hello ${RUN}'`)) > 0, "the message reached people's Notifications");
    sql(`delete from notifications where title = 'WTUI hello ${RUN}'`);
    await s.pg.context().close();
  }

  // ── H. ledger ─────────────────────────────────────────────────────────────
  {
    const read = person("ledview", ["dashboard.view", "ledger.view"]);
    const post = person("ledpost", ["dashboard.view", "ledger.view", "ledger.create"]);
    let s = await as(read); await s.go("/ledger", 2500);
    say(/General ledger|Ledger/.test(await text(s.pg)) && !(await s.pg.getByRole("button", { name: /post adjustment/i }).count()), "ledger.view alone: can read, no Post adjustment");
    await s.pg.context().close();
    s = await as(post); await s.go("/ledger", 2500);
    const b = s.pg.getByRole("button", { name: /post adjustment/i });
    say((await b.count()) > 0, "ledger.create: Post adjustment shown");
    if (await b.count()) {
      await b.click(); await wait(s.pg, 800);
      const dlg = s.pg.locator("[role='dialog']:has(form)").last();
      const combos = dlg.locator("[role='combobox']");
      await combos.nth(0).click(); await wait(s.pg, 400); await s.pg.locator("[cmdk-item]").nth(0).click(); await wait(s.pg, 300);
      await combos.nth(1).click(); await wait(s.pg, 400); await s.pg.locator("[cmdk-item]").nth(1).click(); await wait(s.pg, 300);
      await dlg.locator("input[type=number]").fill("125");
      await dlg.locator("textarea").fill(`WTUI ${RUN}`);
      await dlg.getByRole("button", { name: /^post$/i }).click(); await wait(s.pg, 2500);
      say(Number(sql(`select count(*) from journal_entries where narration like 'Adjustment: WTUI ${RUN}%'`)) === 1, "the adjustment was posted to the ledger");
    }
    await s.pg.context().close();
  }

  // ── I. roles: New Role needs roles.create ─────────────────────────────────
  {
    const admin = person("radmin", ["dashboard.view", "roles.view", "settings.configure"]);
    const maker = person("rmaker", ["dashboard.view", "roles.view", "roles.create"]);
    let s = await as(admin); await s.go("/roles", 2500);
    say(!(await s.pg.getByRole("button", { name: /new role/i }).count()), "settings.configure alone: no New Role button");
    await s.pg.context().close();
    s = await as(maker); await s.go("/roles", 2500);
    say((await s.pg.getByRole("button", { name: /new role/i }).count()) > 0, "roles.create: New Role button shown");
    await s.pg.context().close();
  }

  // ── J. a custom finance role gets a finance dashboard, not the employee one ─
  {
    const fin = person("fin", ["dashboard.view", "financials.view", "financials.edit", "commissions.view"]);
    const s = await as(fin); await s.go("/dashboard", 2800);
    const t = await text(s.pg);
    await s.pg.screenshot({ path: SHOTS + "perm-finance-dashboard.png" });
    say(/finance|revenue|payout|commission/i.test(t) && !/My Leads|Assigned Leads/i.test(t.slice(0, 600)), "custom finance role sees a finance-style dashboard");
    await s.pg.context().close();
  }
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
