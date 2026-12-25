import { launch, openAs, startServer, stopServer, SHOTS } from "./lib.mjs";
const [email, ...paths] = process.argv.slice(2);
startServer(4188);
const browser = await launch();
const { pg, go, log } = await openAs(browser, email, { width: 1366, height: 768, base: "http://localhost:4188" });
for (const p of paths) {
  await go(p, 2500);
  const t = await pg.evaluate(() => (document.querySelector("main") ?? document.body).innerText.replace(/\s+/g, " ").trim().slice(0, 260));
  console.log(p, "→", new URL(pg.url()).pathname, "|", t);
}
console.log("http:", JSON.stringify(log.http.map((h) => h.status + " " + h.path + " " + h.resBody.slice(0, 120))), "errors:", log.errors);
await pg.screenshot({ path: SHOTS + "probe.png" });
await browser.close(); stopServer();
