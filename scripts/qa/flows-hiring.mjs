/**
 * Raise a manpower request from the screen and check where it goes.
 *
 *   QA_DB=bf_onb PGRST=http://127.0.0.1:3198 node scripts/qa/flows-hiring.mjs
 */
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const why = `Screen test ${Date.now()}`;

startServer(4192);
const browser = await launch();
const { pg, log, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 850, base: "http://localhost:4192" });
try {
  await go("/hr/recruitment", 2200);
  await pg.getByRole("button", { name: /new manpower request/i }).click();
  await pg.waitForTimeout(900);
  const d = pg.getByRole("dialog");
  say((await d.getByRole("button", { name: "Submit", exact: true }).count()) === 1 && (await d.getByRole("button", { name: /to RSM/i }).count()) === 0, "the button says just Submit");
  await d.locator("#nr-branch").click();
  await pg.getByRole("option").first().click();
  await d.locator("textarea").fill(why);
  await d.getByRole("button", { name: "Submit", exact: true }).click();
  await pg.waitForTimeout(3000);
  const status = sql(`select status from hr_manpower_requests where justification='${why}'`);
  say(status === "pending_head_office", `with no RSM or NSM it goes to Head Office: ${status}`);
  say(log.toasts.some((t) => /Request submitted.*Pending Head Office/i.test(t)), `message shows where it went: ${log.toasts.at(-1)}`);
  await pg.screenshot({ path: SHOTS + "hiring-submit.png" });
  say(log.http.length === 0 && log.errors.length === 0, `no errors${log.http[0] ? ": " + log.http[0].resBody.slice(0, 200) : log.errors[0] ?? ""}`);
} catch (e) {
  say(false, String(e.message).split("\n").slice(0, 2).join(" "));
  await pg.screenshot({ path: SHOTS + "hiring-fail.png" });
}
await browser.close(); stopServer();
console.log(`\n${results.filter(Boolean).length} passed, ${results.filter((r) => !r).length} failed`);
