/**
 * Creating a user: what the browser sends to the account-creating function, and what is shown when the
 * sign-in has been ended on the server ("session expired") — the failure seen on the live site.
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-user-create.mjs
 */
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-6);

startServer(4193);
const base = "http://localhost:4193";
const browser = await launch();
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const body = async (pg) => (await pg.locator("body").innerText()).replace(/\s+/g, " ");

async function fillForm(pg) {
  await pg.getByRole("button", { name: /create user/i }).first().click(); await pg.waitForTimeout(800);
  const f = pg.locator("[role=dialog]").last();
  await f.getByPlaceholder("John Smith").fill(`Qa Person ${RUN}`);
  await f.getByPlaceholder("john.smith@borofirst.in").fill(`qa.person.${RUN}@borofirst.test`);
  await f.getByPlaceholder("EMP-1042").fill(`EMP-${RUN}`);
  const pick = async (label, text) => {
    await f.locator(`xpath=.//label[starts-with(normalize-space(.),'${label}')]/following-sibling::*[1]`).first().click();
    await pg.waitForTimeout(300);
    const items = pg.locator("[cmdk-item]");
    for (let i = 0; i < await items.count(); i++) {
      if ((await items.nth(i).innerText()).split("\n")[0].trim() === text) { await items.nth(i).click(); break; }
    }
    await pg.waitForTimeout(300);
  };
  await pick("Role", "Branch Sales Manager");
  await pick("Department", "Sales");
  await pick("Branch", "Indore Branch");
  return f;
}

try {
  // ── 1. a healthy sign-in: the request carries a real token and a valid hidden designation ─────
  {
    const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base });
    let sent = null;
    await pg.route("**/functions/v1/admin-create-user", async (route) => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      sent = { auth: route.request().headers()["authorization"], body: JSON.parse(route.request().postData() ?? "{}") };
      return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ data: { userId: "x", email: `qa.person.${RUN}@borofirst.test`, status: "active" } }) });
    });
    await go("/users", 3500);
    const f = await fillForm(pg);
    await f.getByRole("button", { name: /^create/i }).last().click(); await pg.waitForTimeout(1800);
    say(!!sent && /^Bearer ey/.test(sent.auth ?? ""), "the function call carries the signed-in person's token");
    const desigs = sql("select string_agg(code, ',') from designations where deleted_at is null").split(",");
    say(!!sent && desigs.includes(sent.body.designationCode), `a real designation is chosen for the person without asking: ${sent?.body.designationCode}`);
    say(sent?.body.roleCode === "branch_manager" && sent?.body.orgUnitCode && sent?.body.departmentCode, `role, department and branch are sent: ${sent?.body.roleCode} / ${sent?.body.departmentCode} / ${sent?.body.orgUnitCode}`);
    say(/Account created/.test(await body(pg)), "the credentials screen appears after success");
    await pg.context().close();
  }

  // ── 2. the server has ended this sign-in: a clear message and a way out ───────────────────────
  {
    const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base });
    let functionCalled = false;
    await pg.route("**/auth/v1/user**", (route) => route.fulfill({ status: 403, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ code: 403, error_code: "session_not_found", msg: "Session from session_id claim in JWT does not exist" }) }));
    await pg.route("**/auth/v1/token**", (route) => route.fulfill({ status: 400, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ error: "invalid_grant", error_description: "Invalid Refresh Token: Session Expired" }) }));
    await pg.route("**/functions/v1/admin-create-user", (route) => { functionCalled = true; return route.fulfill({ status: 401, headers: CORS, body: "{}" }); });
    await go("/users", 3500);
    const f = await fillForm(pg);
    await f.getByRole("button", { name: /^create/i }).last().click(); await pg.waitForTimeout(1800);
    const t = await body(pg);
    say(/sign-in is no longer active on the server/.test(t) && /sign out and sign in again/i.test(t), "an ended sign-in is explained in plain words");
    say(!functionCalled, "...before anything is sent to the account-creating function");
    say(await pg.getByRole("button", { name: /sign in again/i }).count() > 0, "the message has a 'Sign in again' button");
    say(await pg.getByRole("button", { name: /^sign in$/i }).count() > 0 || /Sign in to continue/.test(await body(pg)), "the app returns to the Sign in screen, where signing in again fixes it");
    await pg.screenshot({ path: SHOTS + "uc-session-gone.png" });
    await pg.context().close();
  }

  // ── 3. the function itself answers 401 (token refused): same plain message ────────────────────
  {
    const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base });
    await pg.route("**/functions/v1/admin-create-user", (route) => route.request().method() === "OPTIONS"
      ? route.fulfill({ status: 204, headers: CORS })
      : route.fulfill({ status: 401, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ error: { code: "UNAUTHENTICATED", message: "A valid session is required." } }) }));
    await go("/users", 3500);
    const f = await fillForm(pg);
    await f.getByRole("button", { name: /^create/i }).last().click(); await pg.waitForTimeout(1500);
    say(/sign-in is no longer active on the server/.test(await body(pg)), "a refused token is explained the same way (not the raw server text)");
    await pg.context().close();
  }

  // ── 4. permission and profile refusals are explained too ──────────────────────────────────────
  {
    const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base });
    await pg.route("**/functions/v1/admin-create-user", (route) => route.request().method() === "OPTIONS"
      ? route.fulfill({ status: 204, headers: CORS })
      : route.fulfill({ status: 403, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ error: { code: "FORBIDDEN", message: "Missing permission: users.create" } }) }));
    await go("/users", 3500);
    const f = await fillForm(pg);
    await f.getByRole("button", { name: /^create/i }).last().click(); await pg.waitForTimeout(1500);
    say(/does not have the 'create users' permission/.test(await body(pg)), "a missing 'create users' tick is explained");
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
