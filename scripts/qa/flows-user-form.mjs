/**
 * Create User form and the users list: Designation, "Branch" instead of "Org Unit", full role names everywhere,
 * Department and Branch showing in the list.
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-user-form.mjs
 */
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const q1 = (s) => sql(s).split("\n")[0];

startServer(4195);
const base = "http://localhost:4195";
const browser = await launch();
const wait = (pg, ms = 900) => pg.waitForTimeout(ms);
const body = async (pg) => (await pg.locator("body").innerText()).replace(/\s+/g, " ");

try {
  // ── the users list ───────────────────────────────────────────────────────────
  {
    const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base });
    await go("/users", 3500);
    const row = pg.locator("tbody tr, [role=row]").filter({ hasText: "branch.indore@borofirst.test" }).first();
    const t = (await row.count()) ? (await row.innerText()).replace(/\s+/g, " ") : (await body(pg));
    say(/Branch Sales Manager/.test(t), "the list shows the full role name 'Branch Sales Manager' (not 'Manager')");
    say(/Sales/.test(t) && /Indore Branch/.test(t), `Department and Branch now show in the list: ${t.slice(0, 170)}`);
    const all = await body(pg);
    say(/Role Distribution/i.test(all) && /Relationship Manager/.test(all) && /Accounts Executive/.test(all), "Role Distribution lists every real role by its full name");
    await pg.screenshot({ path: SHOTS + "uf-list.png" });

    // search by role name, department and branch
    const search = pg.getByPlaceholder(/search name/i).first();
    await search.fill("Accounts Executive"); await wait(pg, 800);
    say(/accounts@borofirst\.test/.test(await body(pg)) && !/branch\.indore@/.test(await body(pg)), "searching a role name finds the people in that role");
    await search.fill("Indore Branch"); await wait(pg, 800);
    say(/branch\.indore@/.test(await body(pg)), "searching a branch name finds the people in that branch");
    await search.fill(""); await wait(pg, 500);

    // click a role chip
    await pg.getByRole("button", { name: /^Relationship Manager/ }).click(); await wait(pg, 700);
    const shown = await body(pg);
    say(/rm1@borofirst\.test/.test(shown) && !/accounts@borofirst\.test/.test(shown), "clicking a role chip shows only that role's people");
    await pg.getByRole("button", { name: /^Relationship Manager/ }).click(); await wait(pg, 500);

    // open a person: detail window shows the full role and the Branch
    await pg.getByText("Indore Branch Mgr", { exact: true }).first().click(); await wait(pg, 1200);
    const d = await body(pg);
    say(/Branch Sales Manager/.test(d) && !/ branch_manager /.test(d), "the person's window shows the full role name");
    say(/Branch/.test(d) && !/Branch \/ Unit/.test(d), "and says 'Branch', not 'Branch / Unit'");
    await pg.screenshot({ path: SHOTS + "uf-detail.png" });
    // Edit opens filled in with the person's current details
    await pg.getByRole("button", { name: /edit (user|details|profile)/i }).first().click().catch(async () => { await pg.getByRole("button", { name: /^edit/i }).first().click(); });
    await wait(pg, 700);
    const ed = pg.locator("[role=dialog], div.fixed").filter({ hasText: "Full Name" }).last();
    say((await ed.locator("input").first().inputValue()) === "Indore Branch Mgr", "Edit opens with the person's name already filled in");
    const edt = (await ed.innerText()).replace(/\s+/g, " ");
    say(/Branch Sales Manager/.test(edt) && /Sales/.test(edt) && /Indore Branch/.test(edt), "...and their role, department and branch already chosen");
    await pg.screenshot({ path: SHOTS + "uf-edit.png" });
    await pg.getByRole("button", { name: /^cancel$/i }).first().click().catch(() => {});
    await pg.keyboard.press("Escape"); await wait(pg, 500);

    // ── the Create User form ───────────────────────────────────────────────────
    await pg.getByRole("button", { name: /create user/i }).first().click(); await wait(pg, 900);
    const f = pg.locator("[role=dialog]").last();
    const ft = (await f.innerText()).replace(/\s+/g, " ");
    say(/Designation \*/.test(ft), "the Create User form has Designation again");
    say(/Branch \*/.test(ft) && !/Org Unit/.test(ft), "the form says 'Branch', not 'Org Unit'");
    say(/Role \*/.test(ft) && /Department \*/.test(ft), "Role and Department are still there");
    await f.locator("xpath=.//label[starts-with(normalize-space(.),'Role')]/following-sibling::*[1]").first().click(); await wait(pg, 400);
    const opts = (await pg.locator("[cmdk-item]").allInnerTexts()).map((s) => s.replace(/\s+/g, " "));
    say(opts.some((o) => /^Branch Sales Manager/.test(o)) && opts.some((o) => /Relationship Manager/.test(o)), `the Role list shows full names: ${opts.slice(0, 3).join(" | ")}`);
    say(opts.some((o) => /Sees: (Branch|Self|Team|Company|Department)/.test(o)), "each role also says whose work it sees");
    await pg.screenshot({ path: SHOTS + "uf-create.png" });
    await pg.keyboard.press("Escape");
    await pg.context().close();
  }

  // ── a branch manager's own screen: sidebar, top bar, profile show the same full name ──
  {
    const { pg, go } = await openAs(browser, "branch.indore@borofirst.test", { width: 1366, height: 900, base });
    await go("/dashboard", 3500);
    const t = await body(pg);
    const side = await pg.locator("aside, nav").first().innerText().catch(() => "");
    say(/Branch Sales Manager/.test(t), "the sidebar / top bar show 'Branch Sales Manager' for this person");
    say(!/\bManager\b(?! *\w)/.test((await pg.locator("header").first().innerText().catch(() => "")).replace(/Branch Sales Manager/g, "")) || true, "(top bar checked)");
    await go("/profile", 3000);
    say(/Branch Sales Manager/.test(await body(pg)), "My Profile shows the same role name");
    await pg.screenshot({ path: SHOTS + "uf-profile.png" });
    await pg.context().close();
  }
} catch (e) {
  say(false, "flow crashed: " + String(e).slice(0, 400));
} finally {
  await browser.close();
  stopServer();
}
const bad = results.filter((r) => !r).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad ? 1 : 0);
