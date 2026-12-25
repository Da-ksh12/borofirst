// Usage: node scripts/qa/explore.mjs <email> <path> [width] [height]
// Lists every visible button/link/input on a page and takes a screenshot.
import { launch, openAs, startServer, stopServer, SHOTS } from "./lib.mjs";
const [email, rawPath, w = "1366", h = "768"] = process.argv.slice(2);
const path = rawPath.startsWith("/") && !rawPath.includes(":") ? rawPath : "/" + rawPath.split(/[\\/]/).pop();
startServer(4181);
const browser = await launch();
const { pg, go, log } = await openAs(browser, email, { width: +w, height: +h, base: "http://localhost:4181" });
await go(path, 2000);
const items = await pg.evaluate(() => [...document.querySelectorAll("main button, main a, main input, main select, main textarea, [role=tab]")]
  .filter((e) => e.offsetParent !== null)
  .map((e) => `${e.tagName.toLowerCase()}${e.type ? "[" + e.type + "]" : ""} "${(e.innerText || e.placeholder || e.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 50)}"${e.disabled ? " DISABLED" : ""}`));
console.log(items.join("\n"));
await pg.screenshot({ path: SHOTS + `explore-${path.replace(/\W+/g, "_")}.png` });
console.log("HTTP problems:", JSON.stringify(log.http.map((x) => x.status + " " + x.path)), "errors:", log.errors);
await browser.close(); stopServer();
