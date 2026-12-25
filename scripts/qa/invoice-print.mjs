// Renders the newest invoice as the browser would print it (A4) and saves a PDF.
//   QA_DB=bf_qa PGRST=http://127.0.0.1:3199 node scripts/qa/invoice-print.mjs
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";
startServer(4195);
const browser = await launch();
const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base: "http://localhost:4195" });
const id = sql("select id from invoices where status = 'raised' order by created_at desc limit 1").split(/\s+/)[0];
await go(`/invoices/${id}`, 2500);
await pg.emulateMedia({ media: "print" });
await pg.pdf({ path: SHOTS + "invoice-print.pdf", format: "A4", margin: { top: "10mm", bottom: "10mm", left: "10mm", right: "10mm" }, printBackground: true });
await browser.close(); stopServer();
console.log("saved");
