/**
 * The hand-built screens and in-screen steps added for the remaining PDF items:
 * legal desk, valuation desk, referral review, payout payment, GST, Tally,
 * system configuration, reports and dashboards.
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-batch.mjs
 */
import fs from "node:fs";
import { launch, openAs, startServer, stopServer, sql, userByEmail, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-5);
const admin = userByEmail("superadmin@borofirst.test");
const one = (q) => sql(q).split(/\s+/)[0] ?? "";

// Data the desks need.
sql(`insert into panel_vendors (company_id, vendor_type, vendor_code, full_name, phone) select id, v.t, v.c, v.n, '9876500001' from (select id from companies order by created_at limit 1) c, (values ('advocate','ADV${RUN}','Adv ${RUN}'), ('valuer','VAL${RUN}','Valuer ${RUN}')) v(t,c,n)`);
const fileNo = one("select a.application_number from applications a where a.deleted_at is null and a.stage not in ('closed','rejected','cancelled') and not exists (select 1 from application_properties p where p.application_id=a.id) order by a.created_at desc limit 1");
const partnerId = one("select id from partners where deleted_at is null limit 1");
const source = one("select id from lead_sources where is_active limit 1");
sql(`insert into leads (company_id, lead_number, first_name, phone, lead_source_id, partner_id, consent_confirmed) select id, 'QA-REF-${RUN}', 'Referral', '98${RUN}001', '${source}', '${partnerId}', true from companies order by created_at limit 1`);

// Put the file at the review stages, as Operations would.
const fileId = one(`select id from applications where application_number='${fileNo}'`);
const toStage = (stage) => sql(`update workflow_instances set current_stage_id=(select s.id from workflow_stages s where s.workflow_definition_id=workflow_instances.workflow_definition_id and s.code='${stage}') where entity_type='application' and entity_id='${fileId}' and status='active'; update applications set stage='${stage}' where id='${fileId}'`);

startServer(4191);
const browser = await launch();
const base = "http://localhost:4191";
const { ctx, pg, log, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base });
await ctx.route("**/storage/v1/**", (route) => route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "content-type": "application/json" }, body: JSON.stringify({ Key: "ok", Id: "ok" }) }));
const main = () => pg.locator("main").innerText();
const wait = (ms = 1200) => pg.waitForTimeout(ms);
const btn = (name) => pg.getByRole("button", { name }).first();
const dlg = () => pg.locator("[role='dialog']:has(form)").last();
const choose = async (trigger, text) => {
  await trigger.click(); await wait(350);
  const item = pg.locator("[cmdk-item], [role='option']").filter({ hasText: text }).first();
  await item.click(); await wait(300);
};
let seen = 0;
async function step(name, fn) {
  try { await fn(); } catch (e) {
    say(false, `${name}: ${String(e.message).split("\n").slice(0, 2).join(" ")}`);
    await pg.screenshot({ path: SHOTS + `batch-fail-${name.replace(/\W+/g, "-")}.png` });
    await pg.keyboard.press("Escape").catch(() => {});
  }
  const bad = [...log.http.map((h) => `${h.method} ${h.path} ${h.resBody.slice(0, 160)}`), ...log.errors].slice(seen);
  seen = log.http.length + log.errors.length;
  if (bad.length) say(false, `${name}: ${bad.slice(0, 2).join(" | ")}`);
}

await step("legal desk", async () => {
  toStage("operations_review");
  await go("/legal-desk", 1800);
  await pg.locator("main [data-testid='screen-add']").click(); await wait(900);
  const d = dlg();
  await choose(d.getByRole("combobox").first(), fileNo);
  await wait(900);
  await choose(d.getByRole("combobox", { name: "Property type" }), "Flat");
  await d.getByLabel("Address").fill(`Flat ${RUN}, Vijay Nagar, Indore`);
  await choose(d.getByRole("combobox", { name: "Panel advocate" }), `Adv ${RUN}`);
  await d.getByRole("button", { name: "Open review" }).click(); await wait(3000);
  say(one(`select count(*) from legal_reviews l join applications a on a.id=l.application_id where a.application_number='${fileNo}'`) === "1", "legal review opened with a new property");
  await pg.locator("main").getByText("Title is clear").click();
  await btn("Save checklist").click(); await wait(2000);
  await choose(pg.getByRole("combobox", { name: "Risk grade" }), "L1");
  await pg.getByLabel("Opinion", { exact: true }).fill("Title is clear and marketable.");
  await btn("Save opinion").click(); await wait(2000);
  say(/move it in Loan Applications/.test(await main()), "decision waits until the file is at Legal Review");
  toStage("legal_review");
  await go("/legal-desk", 1800);
  await pg.locator("main ul button").filter({ hasText: fileNo }).first().click(); await wait(900);
  await pg.locator("main").getByRole("button", { name: "Approve", exact: true }).click(); await wait(2500);
  const row = sql(`select l.status, l.risk_grade, l.title_clear from legal_reviews l join applications a on a.id=l.application_id where a.application_number='${fileNo}'`);
  say(/approved\tL1\tt/.test(row), `legal opinion recorded and approved: ${row.replace(/\t/g, " ")}`);
  await pg.screenshot({ path: SHOTS + "batch-legal.png", fullPage: true });
});

await step("valuation desk", async () => {
  await go("/valuation-desk", 1800);
  await pg.locator("main [data-testid='screen-add']").click(); await wait(900);
  const d = dlg();
  await choose(d.getByRole("combobox").first(), fileNo);
  await wait(900);
  await choose(d.getByRole("combobox", { name: "Panel valuer" }), `Valuer ${RUN}`);
  await d.getByRole("button", { name: "Open review" }).click(); await wait(3000);
  toStage("technical_review");
  await go("/valuation-desk", 1800);
  await pg.locator("main ul button").filter({ hasText: fileNo }).first().click(); await wait(900);
  await pg.getByLabel("Visit date and time").fill("2026-12-10T11:00");
  await btn("Schedule").click(); await wait(1800);
  await pg.locator("main").getByText("Address matches").click();
  await btn("Save inspection").click(); await wait(2000);
  const photos = pg.locator("main input[type=file]");
  for (let i = 0; i < (await photos.count()); i++) {
    await photos.nth(i).setInputFiles({ name: "p.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) });
    await wait(900);
  }
  await wait(1500);
  say(/12 of 12/.test(await main()), "all twelve photographs recorded");
  await pg.getByLabel("Market value (₹)").fill("4500000");
  await btn("Save valuation").click(); await wait(2000);
  await choose(pg.getByRole("combobox", { name: "Risk grade" }), "T1");
  await pg.locator("main").getByRole("button", { name: "Approve", exact: true }).click(); await wait(2500);
  const row = sql(`select t.status, t.market_value::int, t.risk_grade from technical_reviews t join applications a on a.id=t.application_id where a.application_number='${fileNo}'`);
  say(/approved\t4500000\tT1/.test(row), `valuation recorded and approved: ${row.replace(/\t/g, " ")}`);
});

await step("referral review", async () => {
  await go("/referrals/review", 1800);
  const row = pg.locator("main tr").filter({ hasText: `QA-REF-${RUN}` });
  await row.getByRole("button", { name: "Return" }).click(); await wait(700);
  await dlg().locator("textarea").first().fill("Mobile number is not reachable");
  await dlg().getByRole("button", { name: "Return" }).click(); await wait(2000);
  say(sql(`select referral_decision from leads where lead_number='QA-REF-${RUN}'`) === "returned", "partner lead returned with a reason");
});

await step("payout payment", async () => {
  const company = one("select id from companies order by created_at limit 1");
  sql(`insert into payouts (company_id, payout_number, beneficiary_type, partner_id, gross_amount, net_amount, status, approved_at) values ('${company}', 'QA-PO-${RUN}', 'partner', '${partnerId}', 1000, 1000, 'approved', now())`);
  await go("/payouts", 2000);
  const row = pg.locator("main tr").filter({ hasText: `QA-PO-${RUN}` });
  await row.getByRole("button", { name: "Record payment" }).click(); await wait(700);
  await dlg().getByLabel("Bank reference (UTR)").fill(`UTRPO${RUN}`);
  await dlg().getByRole("button", { name: "Record payment" }).click(); await wait(2500);
  const got = sql(`select status, utr_reference from payouts where payout_number='QA-PO-${RUN}'`);
  say(got === `completed\tUTRPO${RUN}`, `payout paid with its reference: ${got.replace("\t", " ")}`);
});

await step("GST and Tally", async () => {
  await go("/finance/gst", 2500);
  say(/Summary for review/.test(await main()), "GST summary shows");
  await pg.getByLabel("Amount (₹)").fill("1234");
  await pg.getByLabel("Challan number").fill(`CH${RUN}`);
  await btn("Record").click(); await wait(2000);
  say(one(`select count(*) from tax_registers where challan_reference='CH${RUN}'`) === "1", "challan recorded");
  await go("/finance/tally", 2500);
  await pg.getByLabel("From").fill("2026-01-01"); await wait(1800);
  const [file] = await Promise.all([pg.waitForEvent("download"), btn("Download Tally XML").click()]);
  const xml = fs.readFileSync(await file.path(), "utf8");
  say(xml.startsWith("<?xml") && xml.includes("<VOUCHER") && xml.includes("<LEDGER NAME="), `Tally file downloads (${(xml.match(/<VOUCHER /g) ?? []).length} vouchers)`);
});

await step("system configuration", async () => {
  await go("/admin/system", 2500);
  await pg.getByLabel("Trading name").fill("Borofirst Finance");
  await btn("Save").click(); await wait(2000);
  say(sql("select trade_name from companies order by created_at limit 1") === "Borofirst Finance", "company settings saved");
});

await step("reports and dashboards", async () => {
  for (const [path, expect] of [["/finance/reports", "Profit and loss"], ["/team/performance", "Lead acceptance"], ["/ops/overview", "Leads without an owner"], ["/ops/reports", "Pending cases"], ["/reports", ""], ["/dashboard", ""], ["/financials", ""]]) {
    await go(path, 2200);
    const t = await main();
    say(!/something went wrong|access restricted|do not have permission/i.test(t) && (!expect || t.includes(expect)), `${path} loads`);
  }
  await pg.screenshot({ path: SHOTS + "batch-ops.png" });
});

void admin;
await browser.close(); stopServer();
console.log(`\n${results.filter(Boolean).length} passed, ${results.filter((r) => !r).length} failed`);
