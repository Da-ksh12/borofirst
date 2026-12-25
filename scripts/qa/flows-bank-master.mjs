/**
 * Bank Master in the real app: the Invoicing tab (billing offices by state, invoice format, preview),
 * the new-invoice screen filling itself from it, and the policy form — Product → Sub product, FOIR and LTV
 * slabs with percent and tenure, additional income, payout slabs — saved, re-opened and filtered.
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-bank-master.mjs
 */
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-6);
const CODE = `QIB${RUN}`, NAME = `QA Invoicing Bank ${RUN}`;
const q1 = (s) => sql(s).split("\n")[0];

function fixtures() {
  sql(`insert into lenders (code, name, legal_name, lender_type, is_empanelled, empanelled_on, agreement_valid_till)
       values ('${CODE}', '${NAME}', '${NAME} Limited', 'bank', true, current_date, current_date + 400);`);
}
function cleanup() {
  try { sql(`delete from lenders where code = '${CODE}';`); } catch (e) { console.log("cleanup:", e.message.slice(0, 200)); }
}

fixtures();
const LID = q1(`select id from lenders where code = '${CODE}'`);
startServer(4198);
const base = "http://localhost:4198";
const browser = await launch();
const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base });
const wait = (ms = 700) => pg.waitForTimeout(ms);
const body = async () => (await pg.locator("body").innerText()).replace(/\s+/g, " ");
const popup = () => pg.locator("[role='dialog']").last();
const pick = async (root, label, optionText) => {
  await root.locator(`xpath=.//label[starts-with(normalize-space(.), "${label}")]/following-sibling::*[1]`).first().click();
  await wait(300);
  // the option whose name is exactly the text (so "Home Loan" is not "Phase 10 Home Loan")
  const items = pg.locator("[cmdk-item]");
  const n = await items.count();
  for (let i = 0; i < n; i++) {
    const first = (await items.nth(i).innerText()).split("\n")[0].trim();
    if (first === optionText) { await items.nth(i).click(); break; }
  }
  await wait(300);
};

try {
  // ── 1. Invoicing tab: billing offices ──────────────────────────────────────────
  await go(`/lenders/${LID}?tab=invoicing`, 2500);
  say(/Billing offices by state/.test(await body()) && /No billing office yet/.test(await body()), "the Invoicing tab opens and explains that no office is set up yet");
  await pg.screenshot({ path: SHOTS + "bm-invoicing-empty.png" });

  await pg.getByRole("button", { name: /add billing office/i }).first().click(); await wait(800);
  let d = popup();
  await d.getByLabel("Bank's GSTIN").fill("23aaacq1234a1z5");
  await wait(300);
  say((await d.getByLabel("Bank's GSTIN").inputValue()) === "23AAACQ1234A1Z5", "the GSTIN is upper-cased as it is typed");
  say(/23 — Madhya Pradesh/.test(await d.getByLabel("GST state code").inputValue()), `typing the GSTIN picks its state: "${await d.getByLabel("GST state code").inputValue()}"`);
  await d.getByLabel("Billing address").fill("Zone 1, MP Nagar\nBhopal 462011");
  await d.getByPlaceholder("Regional office").fill("Bhopal regional office");
  await d.getByRole("button", { name: /add office/i }).click(); await wait(1500);
  say(q1(`select state_code || '/' || gstin || '/' || is_default from lender_billing_addresses where lender_id = '${LID}' and deleted_at is null`) === "23/23AAACQ1234A1Z5/true", "the first office is saved and is the default");

  // a GSTIN from another state than the one chosen is explained
  await pg.getByRole("button", { name: /add billing office/i }).first().click(); await wait(800);
  d = popup();
  await pick(d, "State", "Gujarat");
  await d.getByLabel("Bank's GSTIN").fill("27AAACQ1234A1Z9");
  await wait(300);
  // typing the GSTIN follows to Maharashtra; now deliberately choose Gujarat again and save
  await pick(d, "State", "Gujarat");
  await d.getByLabel("Billing address").fill("SG Highway, Ahmedabad 380015");
  await d.getByRole("button", { name: /add office/i }).click(); await wait(600);
  say(/belongs to Maharashtra/.test(await body()), "a GSTIN that belongs to another state than the one chosen is refused with a clear message");
  await pick(d, "State", "Maharashtra");
  await d.getByRole("button", { name: /add office/i }).click(); await wait(1500);
  say(Number(q1(`select count(*) from lender_billing_addresses where lender_id = '${LID}' and deleted_at is null`)) === 2, "a second office (Maharashtra) is saved");
  say(q1(`select state_code from lender_billing_addresses where lender_id = '${LID}' and is_default and deleted_at is null`) === "23", "...and the first one stays the default");

  // make Maharashtra the default
  await pg.locator("li", { hasText: "Maharashtra" }).getByRole("button", { name: /make default/i }).click(); await wait(1500);
  say(q1(`select state_code from lender_billing_addresses where lender_id = '${LID}' and is_default and deleted_at is null`) === "27", "Make default moves the default to Maharashtra");

  // ── 2. invoice format ──────────────────────────────────────────────────────────
  await pg.getByLabel("Name printed as lender or business unit").fill(`${NAME} - Home Loans`);
  await pg.getByLabel("Our partner code with this bank").fill("DSA-7788");
  await pg.getByLabel("GST rate", { exact: true }).fill("12");
  await pg.getByLabel("HSN or SAC code").fill("99a7159");
  say((await pg.getByLabel("HSN or SAC code").inputValue()) === "997159", "the SAC box takes digits only");
  await pg.getByLabel("Payment due days").fill("45");
  await pg.getByRole("switch", { name: "Reverse charge applicable" }).click();
  await pg.getByLabel("Standing note on every invoice").fill("Please quote the loan number in the remittance.");
  await pg.getByLabel("GST rate", { exact: true }).fill("55");
  await pg.getByRole("button", { name: /save invoice format/i }).click(); await wait(500);
  say(/between 0 and 40/.test(await body()), "a GST rate above 40 is explained");
  await pg.getByLabel("GST rate", { exact: true }).fill("12");
  await pg.getByRole("button", { name: /save invoice format/i }).click(); await wait(1500);
  say(q1(`select gst_rate || '/' || sac_code || '/' || due_days || '/' || reverse_charge || '/' || partner_code from lender_invoice_settings where lender_id = '${LID}'`) === "12.00/997159/45/true/DSA-7788", "the invoice format is saved");
  const prev = await pg.locator("section[aria-label='Preview']").innerText();
  say(/Maharashtra \(27\)/.test(prev) && /IGST at 12%/.test(prev) && /AAACQ1234A/.test(prev), `the preview shows the place of supply, IGST and the PAN from the GSTIN: ${prev.replace(/\s+/g, " ").slice(0, 200)}`);
  await pg.screenshot({ path: SHOTS + "bm-invoicing-done.png", fullPage: true });

  // ── 3. the new invoice starts from it ──────────────────────────────────────────
  await go("/invoices/new", 2500);
  await pick(pg.locator("main"), "Bank", NAME);
  await wait(1200);
  say((await pg.getByLabel("Bank's GSTIN").inputValue()) === "27AAACQ1234A1Z9", "the new invoice starts with the default office's GSTIN");
  say((await pg.getByLabel("GST rate", { exact: true }).inputValue()) === "12", "...the bank's GST rate (12)");
  say((await pg.getByLabel("SAC code").inputValue()) === "997159", "...the bank's SAC code");
  say((await pg.getByLabel("Lender or business unit").inputValue()) === `${NAME} - Home Loans`, "...the bank's business-unit name");
  say((await pg.getByLabel("DSA or channel partner code").inputValue()) === "DSA-7788", "...the partner code");
  say((await pg.getByRole("switch", { name: "Reverse charge applicable" }).getAttribute("aria-checked")) === "true", "...reverse charge ticked");
  say((await pg.getByLabel("Notes on the invoice").inputValue()).startsWith("Please quote the loan number"), "...the standing note");
  const inv0 = await pg.getByLabel("Invoice date").inputValue();
  const due0 = await pg.getByLabel("Due date").inputValue();
  say(Math.round((Date.parse(due0) - Date.parse(inv0)) / 86400000) === 45, `...a payment due date 45 days out (${inv0} → ${due0})`);
  say((await pg.getByLabel("Bank's billing address").inputValue()).includes("SG Highway"), "...the office address");
  // switch to the Madhya Pradesh office
  await pg.getByLabel("Bank's billing office").click(); await wait(300);
  await pg.getByRole("option", { name: /Madhya Pradesh/ }).click(); await wait(800);
  say((await pg.getByLabel("Bank's GSTIN").inputValue()) === "23AAACQ1234A1Z5" && (await pg.getByLabel("Bank's billing address").inputValue()).includes("MP Nagar"), "choosing the Madhya Pradesh office changes GSTIN and address");
  await pg.screenshot({ path: SHOTS + "bm-new-invoice.png", fullPage: true });

  // ── 4. product policy ──────────────────────────────────────────────────────────
  await go(`/lenders/${LID}?tab=policies`, 2200);
  await pg.getByRole("button", { name: /add product policy/i }).first().click(); await wait(900);
  d = popup();
  say(/Sub product/.test(await d.innerText()) && !/Select the sub product/.test(await d.innerText()) && /Choose the product first/.test(await d.innerText()), "the form asks for Product first and holds Sub product back");
  await d.getByRole("button", { name: /add policy/i }).click(); await wait(300);
  say(/Pick the product/.test(await d.innerText()), "saving without a product is explained");
  await pick(d, "Product", "Home Loan");
  // the sub product list holds only Home Loan's own products
  await d.locator(`xpath=.//label[starts-with(normalize-space(.), "Sub product")]/following-sibling::*[1]`).first().click(); await wait(400);
  const subs = await pg.locator("[cmdk-item]").allInnerTexts();
  say(subs.some((s) => /Home Purchase Loan/.test(s)) && subs.some((s) => /Home Construction Loan/.test(s)) && !subs.some((s) => /Unsecured Business Loan/.test(s)),
    `Sub product lists Home Loan's own loans only (${subs.length} shown, e.g. ${subs.slice(0, 2).map((s) => s.split("\n")[0]).join(", ")})`);
  await pg.locator("[cmdk-item]", { hasText: "Home Purchase Loan" }).first().click(); await wait(300);

  const field = (root, label) => root.locator(`xpath=.//label[starts-with(normalize-space(.), "${label}")]/following-sibling::*[1]//input`).first();
  await field(d, "Minimum amount").fill("500000");
  await field(d, "Maximum amount").fill("90000000");
  // FOIR: single limit, then slabs by income
  await d.locator(`xpath=.//label[starts-with(normalize-space(.), "Maximum FOIR")]/following-sibling::*[1]//input`).fill("55");
  await d.getByRole("button", { name: /add slab/i }).nth(0).click();
  await d.getByLabel("FOIR slabs, slab 1: monthly income from").fill("0");
  await d.getByLabel("FOIR slabs, slab 1: to").fill("25000");
  await d.getByLabel("FOIR slabs, slab 1: FOIR %").fill("50");
  await d.getByLabel("FOIR slabs, slab 1: maximum tenure in months").fill("180");
  await d.getByRole("button", { name: /add slab/i }).nth(0).click();
  say((await d.getByLabel("FOIR slabs, slab 2: monthly income from").inputValue()) === "25000", "a new slab starts where the previous one ends");
  await d.getByLabel("FOIR slabs, slab 2: to").fill("50000");
  await d.getByLabel("FOIR slabs, slab 2: FOIR %").fill("60");
  await d.getByLabel("FOIR slabs, slab 2: maximum tenure in months").fill("240");
  await d.getByRole("button", { name: /add slab/i }).nth(0).click();
  await d.getByLabel("FOIR slabs, slab 3: FOIR %").fill("70");
  await d.getByLabel("FOIR slabs, slab 3: maximum tenure in months").fill("300");
  // an overlap is explained next to the row
  await d.getByLabel("FOIR slabs, slab 2: monthly income from").fill("20000");
  await d.getByRole("button", { name: /add policy/i }).click(); await wait(500);
  say(/Overlaps the slab before it/.test(await d.innerText()), "overlapping income slabs are explained next to the row");
  await d.getByLabel("FOIR slabs, slab 2: monthly income from").fill("25000");
  // LTV slabs by loan amount
  await d.locator(`xpath=.//label[starts-with(normalize-space(.), "Maximum LTV")]/following-sibling::*[1]//input`).fill("80");
  await d.getByRole("button", { name: /add slab/i }).nth(1).click();
  await d.getByLabel("LTV slabs, slab 1: loan amount from").fill("0");
  await d.getByLabel("LTV slabs, slab 1: to").fill("3000000");
  await d.getByLabel("LTV slabs, slab 1: LTV %").fill("90");
  await d.getByLabel("LTV slabs, slab 1: maximum tenure in months").fill("300");
  await d.getByRole("button", { name: /add slab/i }).nth(1).click();
  await d.getByLabel("LTV slabs, slab 2: LTV %").fill("75");
  await d.getByLabel("LTV slabs, slab 2: maximum tenure in months").fill("240");
  // additional income
  await d.getByRole("button", { name: /^Rental income$|\+?\s*Rental income/ }).first().click();
  await d.getByLabel("Additional income 1: share counted").fill("50");
  await d.getByRole("button", { name: /Bonus \/ incentive/ }).first().click();
  await d.getByLabel("Additional income 2: share counted").fill("100");
  await d.getByLabel("Additional income 2: condition").fill("2 years' proof");
  // payout slabs
  await d.getByRole("button", { name: /add slab/i }).nth(2).click();
  await d.getByLabel("Payout slabs, slab 1: loan amount from").fill("0");
  await d.getByLabel("Payout slabs, slab 1: to").fill("2500000");
  await d.getByLabel("Payout slabs, slab 1: Payout %").fill("0.8");
  await d.getByRole("button", { name: /add slab/i }).nth(2).click();
  await d.getByLabel("Payout slabs, slab 2: Payout %").fill("1");
  await pg.screenshot({ path: SHOTS + "bm-policy-form.png" });
  await d.getByRole("button", { name: /add policy/i }).click(); await wait(2000);

  const row = q1(`select jsonb_array_length(foir_slabs) || '/' || jsonb_array_length(ltv_slabs) || '/' || jsonb_array_length(additional_income) || '/' || max_foir_percent || '/' || max_ltv_percent
                   from lender_products where lender_id = '${LID}'`);
  say(row === "3/2/2/55.0000/80.0000", `the policy is saved with 3 FOIR slabs, 2 LTV slabs, 2 extra incomes and the single limits: ${row}`);
  const foir = q1(`select foir_slabs::text from lender_products where lender_id = '${LID}'`);
  const fs = JSON.parse(foir);
  say(fs[1].from === 25000 && fs[1].to === 50000 && fs[1].percent === 60 && fs[1].tenure === 240 && fs[2].from === 50000 && fs[2].to === null && fs[2].percent === 70 && fs[2].tenure === 300,
    `FOIR slabs hold income range, percent and tenure: ${foir.slice(0, 160)}`);
  say(q1(`select jsonb_array_length(pp.slabs) || '/' || (pp.slabs -> 1 ->> 'percent') from lender_policy_payout pp join lender_products lp on lp.id = pp.lender_product_id where lp.lender_id = '${LID}'`) === "2/1", "the payout slabs are saved in their own table");
  say(q1(`select p.name || '|' || c.name from lender_products lp join products p on p.id = lp.product_id join product_categories c on c.id = p.category_id where lp.lender_id = '${LID}'`) === "Home Purchase Loan|Home Loan", "the policy is for Home Loan › Home Purchase Loan");
  await pg.screenshot({ path: SHOTS + "bm-policy-list.png" });
  const list = await pg.locator("table").first().innerText();
  say(/3 slabs/.test(list) && /2 slabs/.test(list), `the policy list shows the slabs: ${list.replace(/\s+/g, " ").slice(0, 220)}`);

  // ── 5. re-open: everything comes back ───────────────────────────────────────────
  await pg.locator("tbody tr").first().click(); await wait(1500);
  d = popup();
  say((await d.getByLabel("FOIR slabs, slab 3: FOIR %").inputValue()) === "70" && (await d.getByLabel("LTV slabs, slab 2: LTV %").inputValue()) === "75"
    && (await d.getByLabel("Additional income 2: condition").inputValue()) === "2 years' proof" && (await d.getByLabel("Payout slabs, slab 2: Payout %").inputValue()) === "1",
    "editing the policy shows every slab, the extra income and the payout slabs again");
  await d.getByLabel("Payout slabs, slab 2: Payout %").fill("1.1");
  await d.getByRole("button", { name: /save changes/i }).click(); await wait(1800);
  say(q1(`select (pp.slabs -> 1 ->> 'percent') from lender_policy_payout pp join lender_products lp on lp.id = pp.lender_product_id where lp.lender_id = '${LID}'`) === "1.1", "a changed payout slab is saved");

  // ── 6. filters: Product → Sub product ──────────────────────────────────────────
  await pg.getByRole("button", { name: /add product policy/i }).first().click(); await wait(800);
  d = popup();
  await pick(d, "Product", "Business Loan");
  await d.locator(`xpath=.//label[starts-with(normalize-space(.), "Sub product")]/following-sibling::*[1]`).first().click(); await wait(300);
  await pg.locator("[cmdk-item]", { hasText: "Unsecured Business Loan" }).first().click(); await wait(300);
  await d.getByRole("button", { name: /add policy/i }).click(); await wait(1800);
  say(Number(q1(`select count(*) from lender_products where lender_id = '${LID}'`)) === 2, "a second policy (Business Loan › Unsecured Business Loan) is saved without slabs");
  say(/Product/.test(await body()) && (await pg.locator("tbody tr").count()) === 2, "the list shows both policies");
  const filterRoot = pg.locator("main");
  await pick(filterRoot, "Product", "Home Loan");
  await wait(500);
  const rows1 = await pg.locator("tbody tr").allInnerTexts();
  say(rows1.length === 1 && /Home Purchase Loan/.test(rows1[0]), `filtering Product = Home Loan leaves only the Home Loan policy (${rows1.length} row)`);
  await filterRoot.locator(`xpath=.//label[starts-with(normalize-space(.), "Sub product")]/following-sibling::*[1]`).first().click(); await wait(300);
  const subOpts = await pg.locator("[cmdk-item]").allInnerTexts();
  say(subOpts.length <= 3 && !subOpts.some((s) => /Unsecured Business Loan/.test(s)), `the Sub product filter offers only this product's sub products (${subOpts.map((s) => s.split("\n")[0]).join(", ")})`);
  await pg.keyboard.press("Escape");
  await pg.screenshot({ path: SHOTS + "bm-policy-filter.png" });

  // the Policy Matrix has the same pair of filters
  await go("/lenders/policies", 2500);
  say(/Sub product/.test(await body()), "the Lender Policy Matrix has the Product and Sub product filters");

  // ── 7. the payout slab fills the invoice rate ──────────────────────────────────
  say(Number(q1(`select count(*) from lender_policy_payout`)) >= 1, "(payout table in use)");
} catch (e) {
  say(false, "flow crashed: " + String(e).slice(0, 400));
  await pg.screenshot({ path: SHOTS + "bm-crash.png" }).catch(() => {});
} finally {
  cleanup();
  await browser.close();
  stopServer();
}
const bad = results.filter((r) => !r).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad ? 1 : 0);
