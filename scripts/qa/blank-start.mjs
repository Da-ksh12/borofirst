// After the fresh-start wipe: can the Super Admin build the system up from nothing?
import { launch, openAs, startServer, stopServer, SHOTS, sql } from "./lib.mjs";
startServer(4185);
const browser = await launch();
const { ctx, pg, log, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 800, base: "http://localhost:4185" });
const dlg = () => pg.locator("[role=dialog]").last();
await go("/roles", 1800);
await pg.screenshot({ path: SHOTS + "blank-roles.png" });
console.log("roles page text:", (await pg.evaluate(() => document.querySelector("main").innerText.replace(/\s+/g, " ").trim())).slice(0, 220));
await pg.getByRole("button", { name: /new role/i }).first().click(); await pg.waitForTimeout(600);
await dlg().getByPlaceholder("regional_auditor").fill("nsm");
await dlg().getByPlaceholder("Regional Auditor").fill("National Sales Manager");
await dlg().getByRole("button", { name: /create role/i }).click(); await pg.waitForTimeout(1500);
console.log("role saved:", sql("select code,name,scope_level,principal_type from roles where code='nsm'"));
console.log("toasts:", JSON.stringify(log.toasts));
await go("/users", 1800);
await pg.screenshot({ path: SHOTS + "blank-users.png" });
console.log("users page text:", (await pg.evaluate(() => document.querySelector("main").innerText.replace(/\s+/g, " ").trim())).slice(0, 260));
const add = pg.getByRole("link", { name: /add user/i }).or(pg.getByRole("button", { name: /add user/i })).first();
if (await add.count()) { await add.click(); await pg.waitForTimeout(900); await pg.screenshot({ path: SHOTS + "blank-add-user.png" }); console.log("add-user opened:", pg.url()); }
console.log("http problems:", JSON.stringify(log.http.map((h) => h.status + " " + h.path + " " + h.resBody.slice(0, 100))));
await browser.close(); stopServer();
