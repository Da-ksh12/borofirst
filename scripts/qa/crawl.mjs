/**
 * Crawl every menu page a role can see, against the real QA backend, and report
 * anything that is broken: failed database calls (with the exact PostgREST
 * message), uncaught JS errors, error screens, and pages that stay on a skeleton.
 *
 *   node scripts/qa/crawl.mjs superadmin@borofirst.test rm1@borofirst.test ...
 */
import { launch, openAs, startServer, stopServer, mainText, mark, SHOTS } from "./lib.mjs";

const emails = process.argv.slice(2);
if (!emails.length) { console.log("usage: node scripts/qa/crawl.mjs <email> [email...]"); process.exit(2); }

startServer();
const browser = await launch();
const summary = [];

for (const email of emails) {
  const { ctx, pg, log, go } = await openAs(browser, email);
  await go("/dashboard", 2500);
  const links = await pg.$$eval("nav[aria-label='Main'] a", (as) => [...new Set(as.map((a) => a.getAttribute("href")))]);
  console.log(`\n══ ${email} — ${links.length} menu pages`);
  const dashProblems = log.http.length + log.errors.length;
  if (dashProblems) console.log(`   /dashboard: ${log.http.length} http problem(s), ${log.errors.length} js error(s)`);

  for (const href of links) {
    const m = mark(log);
    await go(href, 1400);
    const at = new URL(pg.url()).pathname;
    const txt = await mainText(pg, 90);
    const alerts = await pg.$$eval("[role='alert']", (e) => e.map((x) => x.innerText.replace(/\s+/g, " ").trim().slice(0, 90)));
    const stuck = await pg.evaluate(() => document.querySelectorAll("[data-slot='skeleton']").length);
    const http = log.http.slice(m.http);
    const errs = log.errors.slice(m.errors);
    const bad = http.length || errs.length || alerts.length || stuck > 2 || /something went wrong|access restricted|page not found/i.test(txt);
    if (bad || at !== href) {
      console.log(`  ✗ ${href}${at !== href ? ` → ${at}` : ""}`);
      if (/something went wrong|access restricted|page not found/i.test(txt)) console.log(`      screen: ${txt}`);
      for (const h of http) console.log(`      HTTP ${h.status} ${h.method} ${h.path}${h.query.slice(0, 70)}\n           ${h.resBody.slice(0, 200)}`);
      for (const e of errs) console.log(`      ${e}`);
      for (const a of alerts) console.log(`      alert: ${a}`);
      if (stuck > 2) console.log(`      still showing ${stuck} skeleton blocks`);
      summary.push({ email, href, at, http: http.length, errs: errs.length });
    }
  }
  if (!summary.some((s) => s.email === email)) console.log("  ✓ all pages clean");
  await ctx.close();
}
await browser.close(); stopServer();
console.log(`\nSUMMARY: ${summary.length} page(s) with problems across ${emails.length} role(s)`);
