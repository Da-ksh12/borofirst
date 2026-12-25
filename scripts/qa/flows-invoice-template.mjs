/**
 * Pop-up scrolling (Record expense) and the invoice laid out like the client's template.
 *
 *   QA_DB=bf_qa PGRST=http://127.0.0.1:3199 node scripts/qa/flows-invoice-template.mjs
 */
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-5);

startServer(4194);
const browser = await launch();
const { pg, log, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1438, height: 730, base: "http://localhost:4194" });
const wait = (ms = 700) => pg.waitForTimeout(ms);
const body = async () => (await pg.locator("main").innerText()).replace(/\s+/g, " ");

try {
  // ── Record expense: the pop-up scrolls and the last box can be read in full ──
  await go("/finance/expenses", 2200);
  await pg.getByRole("button", { name: /record expense/i }).first().click();
  await wait(900);
  const form = pg.locator("[role='dialog'] form").first();
  const ta = form.locator("textarea").first();
  await ta.click();
  await wait(400);
  const m = await pg.evaluate(() => {
    const f = document.querySelector("[role='dialog'] form");
    const t = f.querySelector("textarea").getBoundingClientRect();
    const foot = f.querySelector(".sticky").getBoundingClientRect();
    return { scrolls: f.scrollHeight > f.clientHeight, textBottom: Math.round(t.bottom), footTop: Math.round(foot.top), textTop: Math.round(t.top) };
  });
  say(m.textBottom <= m.footTop + 1, `description box sits fully above the buttons once focused (bottom ${m.textBottom}, buttons start ${m.footTop}, scrolls: ${m.scrolls})`);
  await pg.screenshot({ path: SHOTS + "expense-scroll.png" });
  await pg.keyboard.press("Escape"); await wait(400);

  // ── New invoice ──
  // This test copy's company has its own details; use the ones on the client's template.
  sql(`update companies set gstin='09AAMCB7207K1ZB', pan='AAMCB7207K', registered_address='SFS, Prop. No. 323, Sector 12A', contact_email='borofirstservice@gmail.com' where id=(select id from companies where deleted_at is null order by created_at limit 1)`);
  sql(`update company_bank_accounts set bank_name='Canara Bank', account_number='120035157278', ifsc_code='CNRB0018610', account_name='Borofirst Services Private Limited' where is_primary and deleted_at is null`);
  const bank = sql(`insert into lenders (code, name, legal_name, lender_type) values ('IT${RUN}', 'Template Bank ${RUN}', 'Template Bank Limited ${RUN}', 'bank') returning id`).split(/\s+/)[0];
  await go("/invoices/new", 2200);
  const text = await body();
  say(/Reverse charge applicable/.test(text), "references block is on the form");
  await pg.getByRole("combobox").filter({ hasText: /Select the bank/ }).click(); await wait(400);
  await pg.getByRole("option", { name: new RegExp(`Template Bank ${RUN}`) }).click(); await wait(600);
  await pg.getByLabel("Bank's GSTIN").fill("09AABCL5046R1ZX"); await wait(400);
  await pg.getByRole("button", { name: /add a line by hand/i }).click(); await wait(300);
  await pg.getByLabel("Line description").fill("DSA commission for December");
  await pg.getByLabel("Customer or loan reference").fill("Ravi Kumar / LN-1001");
  await pg.getByLabel("Line amount").fill("10000");
  await pg.getByLabel("Line discount").fill("1000");
  await pg.getByLabel("Bank's billing address").fill("4th Floor, Commerce House, Hazratganj, Lucknow, Uttar Pradesh – 226001");
  await pg.getByLabel("Lender or business unit").fill("Business Loans");
  await pg.getByLabel("Payout advice or settlement reference").fill("SET-77");
  await pg.getByLabel("Lender application or batch reference").fill("BATCH-9");
  await pg.getByLabel("DSA or channel partner code").fill("DSA-4455");
  await wait(500);
  const summary = (await pg.getByLabel("Tax summary").innerText()).replace(/\s+/g, " ");
  say(/Taxable value ₹9,000\.00/.test(summary) && /CGST @ 9% ₹810\.00/.test(summary) && /SGST \/ UTGST @ 9% ₹810\.00/.test(summary) && /IGST @ 0% —/.test(summary) && /Total tax amount ₹1,620\.00/.test(summary) && /₹10,620\.00/.test(summary),
    `same state: CGST + SGST shown, IGST nil — ${summary}`);
  await pg.screenshot({ path: SHOTS + "invoice-form-1.png", fullPage: false });

  // Another state switches to IGST on its own.
  await pg.getByLabel("Bank's GSTIN").fill("27AABCL5046R1Z5"); await wait(500);
  const igst = (await pg.getByLabel("Tax summary").innerText()).replace(/\s+/g, " ");
  say(/CGST @ 0% —/.test(igst) && /IGST @ 18% ₹1,620\.00/.test(igst), `another state: IGST — ${igst}`);
  await pg.getByLabel("Bank's GSTIN").fill("09AABCL5046R1ZX"); await wait(400);

  await pg.getByRole("button", { name: /save draft/i }).click(); await wait(3500);
  say(/\/invoices\/[0-9a-f-]{36}$/.test(pg.url()), `draft saved: ${pg.url()}`);
  const row = sql(`select business_unit||'|'||payout_cycle||'|'||settlement_ref||'|'||batch_ref||'|'||partner_code||'|'||reverse_charge||'|'||taxable_amount||'|'||cgst_amount||'|'||sgst_amount||'|'||igst_amount from invoices where lender_id='${bank}'`);
  say(/^Business Loans\|.+\|SET-77\|BATCH-9\|DSA-4455\|false\|9000\.00\|810\.00\|810\.00\|0\.00$/.test(row), `references and tax saved: ${row}`);
  const line = sql(`select loan_reference||'|'||gross_amount||'|'||adjustment||'|'||amount from invoice_lines where invoice_id=(select id from invoices where lender_id='${bank}')`);
  say(line === "Ravi Kumar / LN-1001|10000.00|1000.00|9000.00", `line saved with gross, discount and reference: ${line}`);

  // ── The paper ──
  await wait(800);
  const paper = (await pg.locator("article").first().innerText()).replace(/\s+/g, " ").toLowerCase();
  say((await pg.locator("article img[src='/borofirst-logo.png']").count()) >= 1, "logo is on the invoice");
  for (const part of ["DRAFT INVOICE", "01 | BILLING PARTIES", "SUPPLIER / SERVICE PROVIDER", "RECIPIENT / LENDER", "02 | INVOICE & PAYOUT REFERENCES", "DSA / channel partner code", "DSA-4455",
    "03 | DSA SERVICE & PAYOUT PARTICULARS", "Customer / Loan reference", "Ravi Kumar / LN-1001", "Gross amount", "Discount / adj.", "04 | TAX SUMMARY & DECLARATION",
    "CGST @ 9%", "SGST / UTGST @ 9%", "IGST @ 0%", "Total tax amount", "TOTAL INVOICE VALUE", "AMOUNT IN WORDS Rupees Ten Thousand Six Hundred Twenty only.",
    "BENEFICIARY BANK DETAILS", "Canara Bank", "120035157278", "CNRB0018610", "PAYMENT TERMS & NOTES", "Within", "09AAMCB7207K1ZB"]) {
    say(paper.includes(part.toLowerCase()), `sheet shows "${part}"`);
  }
  await pg.locator("article").first().scrollIntoViewIfNeeded();
  await pg.locator("article").first().screenshot({ path: SHOTS + "invoice-sheet.png" });

  // Approve, then it is a tax invoice with a number.
  await pg.getByRole("button", { name: /^approve$/i }).click(); await wait(500);
  await pg.getByRole("dialog").getByRole("button", { name: /^approve$/i }).click(); await wait(3000);
  const num = sql(`select invoice_number from invoices where lender_id='${bank}'`);
  say(/^BFS\/\d{4}\/\d{4}$/.test(num) && num.split("/")[1] === sql("select invoice_financial_year(current_date)"), `approved as ${num} (BFS / this financial year / count)`);
  await wait(800);
  const after = (await pg.locator("article").first().innerText()).replace(/\s+/g, " ");
  say(after.includes("TAX INVOICE") && !after.includes("DRAFT INVOICE") && after.includes(num) && !after.includes("*HSN/SAC"), "after approval it is a tax invoice with its number, without the draft footnote");
  await pg.locator("article").first().screenshot({ path: SHOTS + "invoice-sheet-approved.png" });
  // ── Billing details: the series ──
  await go("/invoices", 2200);
  await pg.getByRole("button", { name: /billing details/i }).click(); await wait(1200);
  const series = pg.getByLabel("Invoice series");
  say((await series.inputValue()) === "BFS", "Billing details shows the series: BFS");
  say(/^BFS\/\d{4}\/\d{4}$/.test((await pg.getByLabel("Next invoice number").innerText()).trim()), "and the next invoice number");
  await series.fill(""); await series.pressSequentially("te/st-9x"); await wait(200);
  say((await series.inputValue()) === "TEST-9", `typing is cleaned and limited to 6 characters: ${await series.inputValue()}`);
  await pg.getByRole("dialog").getByRole("button", { name: /^save$/i }).click(); await wait(2500);
  const prefix = sql("select prefix from number_series where series_type='invoice' and financial_year is null");
  say(prefix === "TEST-9", `series saved: ${prefix}`);
  await pg.getByRole("button", { name: /billing details/i }).click(); await wait(1200);
  say(/^TEST-9\/\d{4}\/\d{4}$/.test((await pg.getByLabel("Next invoice number").innerText()).trim()), "next number follows the new series");
  await pg.getByLabel("Invoice series").fill("BFS"); await wait(200);
  await pg.getByRole("dialog").getByRole("button", { name: /^save$/i }).click(); await wait(2500);
  say(sql("select prefix from number_series where series_type='invoice' and financial_year is null") === "BFS", "series put back to BFS");
  say(log.http.length === 0 && log.errors.length === 0, `no errors${log.http[0] ? ": " + log.http[0].path + " " + log.http[0].resBody.slice(0, 160) : log.errors[0] ?? ""}`);
} catch (e) {
  say(false, String(e.message).split("\n").slice(0, 3).join(" "));
  await pg.screenshot({ path: SHOTS + "invoice-template-fail.png" });
}
await browser.close(); stopServer();
console.log(`\n${results.filter(Boolean).length} passed, ${results.filter((r) => !r).length} failed`);
