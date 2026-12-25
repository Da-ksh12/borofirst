/**
 * Plan 01 (product catalogue) and Plan 02 (invoices) end to end against the real
 * stack. Needs a bank with disbursed files (seed-banking + flows-banking).
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-money.mjs [products|invoices|all]
 */
import { launch, openAs, startServer, stopServer, SHOTS, sql } from "./lib.mjs";

const which = process.argv[2] ?? "all";
startServer(4188);
const base = "http://localhost:4188";
const browser = await launch();
const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok === true ? "PASS" : ok === false ? "FAIL" : "INFO"}  ${s}`); };

const { pg, log, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 850, base });
const dlg = () => pg.locator("[role='dialog']:has(form)").last();
const main = () => pg.locator("main").innerText();
const wait = (ms = 900) => pg.waitForTimeout(ms);
const button = (name, root = pg) => root.getByRole("button", { name }).first();
const ctl = (root, label) => root.locator(`xpath=.//label[starts-with(normalize-space(.), "${label}")]/following-sibling::*[1]`).first();
const input = (root, label) => ctl(root, label).locator("xpath=self::input | .//input").first();
const choose = async (trigger, text) => {
  await trigger.click(); await wait(350);
  const item = pg.locator("[cmdk-item], [role='option']").filter({ hasText: text }).first();
  await item.click(); await wait(250);
};
let seen = 0;
const clean = (what) => {
  const bad = [...log.http, ...log.errors].slice(seen);
  seen = log.http.length + log.errors.length;
  if (bad.length) say(false, `${what}: ` + JSON.stringify(bad).slice(0, 600));
};

async function step(name, fn) {
  try { await fn(); clean(name); }
  catch (e) {
    say(false, `${name}: ${String(e.message).split("\n").slice(0, 3).join(" ")}`);
    await pg.screenshot({ path: SHOTS + `money-fail-${name.replace(/\W+/g, "-")}.png` });
    await pg.keyboard.press("Escape").catch(() => {});
    clean(name);
  }
}

const lender = sql("select name from lenders where deleted_at is null order by created_at limit 1");
const RUN = String(Date.now()).slice(-5);

if (which === "all" || which === "products") {
  await step("import catalogue", async () => {
    await go("/products", 1800);
    const imp = pg.getByRole("button", { name: /import client catalogue/i });
    if (await imp.count()) {
      await imp.click(); await wait(400);
      await pg.getByRole("alertdialog").getByRole("button", { name: "Import" }).click();
      await wait(4000);
    }
    const n = sql("select count(*) from products where deleted_at is null and code ~ '^(HL|LAP|BL|PL|VL|EL|GL|PRL|AL|WC|PF|CC|INS|GS)-[0-9]{2}$'");
    say(Number(n) >= 158, `catalogue products in database: ${n}`);
    await button(/^Home Loan/).click(); await wait(700);
    const t = await main();
    say(/Home Purchase Loan/.test(t) && !/Salaried Personal Loan/.test(t), "Home Loan card shows only home loans");
    await pg.screenshot({ path: SHOTS + "money-products.png", fullPage: true });
  });

  const hl = sql("select id from products where code='HL-01' and deleted_at is null");

  await step("conditions", async () => {
    await go(`/products/${hl}`, 1500);
    await pg.getByRole("tab", { name: "Conditions" }).click(); await wait(900);
    await input(pg.locator("main"), "Minimum age").fill("21");
    await input(pg.locator("main"), "Maximum age").fill("65");
    await input(pg.locator("main"), "Minimum monthly income").fill("25000");
    await input(pg.locator("main"), "Minimum CIBIL").fill("700");
    await pg.getByLabel("New condition").fill("Property must have a clear title");
    await pg.getByLabel("New condition").press("Enter");
    await button("Save conditions").click(); await wait(2500);
    const n = sql(`select count(*) from eligibility_rules where product_id='${hl}' and is_active`);
    say(Number(n) >= 4, `condition rules saved: ${n}`);
    await button("Save conditions").click(); await wait(2500);
    const again = sql(`select count(*) from eligibility_rules where product_id='${hl}' and is_active`);
    say(again === n, `saving twice does not duplicate rules: ${again}`);
  });

  await step("documents", async () => {
    await pg.getByRole("tab", { name: "Documents" }).click(); await wait(900);
    for (const doc of ["PAN Card", "Aadhaar Card"]) {
      const li = pg.locator("main li").filter({ hasText: doc }).first();
      if ((await li.getByRole("checkbox").getAttribute("aria-checked")) !== "true") await li.getByRole("checkbox").click();
    }
    await button("Save document list").click(); await wait(1800);
    const n = sql(`select count(*) from document_requirements where product_id='${hl}' and is_active`);
    say(Number(n) >= 2, `documents saved: ${n}`);
  });

  await step("bank rate", async () => {
    await pg.getByRole("tab", { name: "Banks & rates" }).click(); await wait(900);
    if (!sql(`select 1 from lender_products where product_id='${hl}'`)) {
      await button("Add bank").click(); await wait(700);
      await choose(ctl(dlg(), "Bank or lender"), lender);
      await input(dlg(), "Interest from").fill("8.5");
      await input(dlg(), "Interest up to").fill("10.25");
      await input(dlg(), "Maximum amount").fill("50000000");
      await input(dlg(), "Minimum monthly income").fill("30000");
      await button("Add policy", dlg()).click(); await wait(1800);
    }
    const row = sql(`select interest_rate_min, interest_rate_max from lender_products where product_id='${hl}' limit 1`);
    say(/8\.5/.test(row), `bank rate saved: ${row.replace("\t", " / ")}`);
    say((await main()).includes(lender), "bank listed on the product");
  });

  await step("commission", async () => {
    await pg.getByRole("tab", { name: "Commission" }).click(); await wait(900);
    await button("Add term").click(); await wait(600);
    await input(dlg(), "Rate").fill("1.2");
    await button("Add term", dlg()).click(); await wait(1800);
    await pg.locator("main").getByRole("button", { name: "Approve", exact: true }).first().click(); await wait(1500);
    const n = sql(`select count(*) from commission_rules where product_id='${hl}' and approval_status='approved' and is_active`);
    say(Number(n) >= 1, `approved commission terms: ${n}`);
  });

  await step("process and approve", async () => {
    await pg.getByRole("tab", { name: "Process & timelines" }).click(); await wait(1200);
    say(/Processing steps/.test(await main()), "process tab shows");
    const approve = pg.getByRole("button", { name: "Approve product" });
    if (await approve.count()) { await approve.click(); await wait(1800); }
    say(sql(`select is_approved from products where id='${hl}'`) === "t", "product approved");
    await pg.getByRole("tab", { name: "Overview" }).click(); await wait(600);
    await pg.screenshot({ path: SHOTS + "money-product-page.png", fullPage: true });
  });

  await step("add product wizard", async () => {
    await go("/products/new", 1500);
    const next = () => button(/^Next/).click();
    await next(); await wait(300);
    say(/Pick a category/.test(await main()), "wizard refuses an empty first step");
    await pg.getByRole("combobox", { name: "Category" }).click(); await wait(300);
    await pg.getByRole("option", { name: "Personal Loan", exact: true }).click();
    await pg.getByLabel("Product name").fill(`QA Wizard Loan ${RUN}`);
    await input(pg.locator("main"), "Minimum amount").fill("50000");
    await input(pg.locator("main"), "Maximum amount").fill("1500000");
    await next(); await wait(500);
    await input(pg.locator("main"), "Minimum CIBIL").fill("650");
    await next(); await wait(800);
    await pg.locator("main li").filter({ hasText: "PAN Card" }).first().getByRole("checkbox").click();
    await next(); await wait(500);
    await button("Add bank").click(); await wait(400);
    await choose(ctl(pg.locator("main"), "Bank or lender"), lender);
    await pg.getByLabel("Interest from (%)").fill("11");
    await next(); await wait(500);
    await pg.getByLabel("Bank pays Borofirst").fill("2");
    await next(); await wait(500);
    await pg.screenshot({ path: SHOTS + "money-wizard-review.png", fullPage: true });
    await button("Save and approve").click(); await wait(5000);
    const row = sql(`select p.code, p.is_approved,
      (select count(*) from eligibility_rules r where r.product_id=p.id),
      (select count(*) from document_requirements d where d.product_id=p.id),
      (select count(*) from lender_products l where l.product_id=p.id),
      (select count(*) from commission_rules c where c.product_id=p.id)
      from products p where p.name='QA Wizard Loan ${RUN}'`);
    say(/^PL-\d+\tt\t1\t1\t1\t1$/.test(row), `wizard saved everything: ${row.replace(/\t/g, " | ")}`);
    say(/\/products\/[0-9a-f-]{36}$/.test(pg.url()), "wizard opens the new product");
  });

  await step("lead form bank fit", async () => {
    await go("/leads", 1800);
    await button(/new lead|add lead|create lead/i).click(); await wait(900);
    const d = dlg();
    await d.getByRole("combobox", { name: "Product category" }).click(); await wait(300);
    await pg.getByRole("option", { name: "Home Loan", exact: true }).click(); await wait(300);
    await choose(ctl(d, "Loan product"), "Home Purchase Loan");
    await input(d, "Loan amount").fill("2500000");
    await wait(900);
    let t = await d.innerText();
    say(/1 of 1 bank fit/.test(t) && t.includes(lender), "lead form shows the bank that fits");
    await d.getByLabel("Monthly income").fill("20000"); await wait(500);
    t = await d.innerText();
    say(/0 of 1 bank fit/.test(t) && /needs income of/.test(t), "low income is explained");
    await pg.screenshot({ path: SHOTS + "money-lead-fit.png" });
    await pg.keyboard.press("Escape");
  });
}

if (which === "all" || which === "invoices") {
  sql("delete from receipt_allocations; delete from credit_notes; delete from invoice_lines; delete from invoices");

  await step("billing details", async () => {
    await go("/invoices", 1500);
    await button("Billing details").click(); await wait(1200);
    const d = dlg();
    await d.getByLabel("Legal name").fill("Borofirst Finance (QA)");
    await d.getByLabel("GSTIN", { exact: true }).fill("23ABCDE1234F1Z5");
    await d.getByLabel("Account name").fill("Borofirst Finance");
    await d.getByLabel("Bank name").fill("State Bank of India");
    await d.getByLabel("Account number").fill("123456789012");
    await d.getByLabel("IFSC").fill("SBIN0001234");
    await button("Save", d).click(); await wait(1800);
    say(sql("select gstin from companies order by created_at limit 1") === "23ABCDE1234F1Z5", "billing details saved");
    say(!!sql("select 1 from settings where category='invoice'"), "invoice defaults saved");
  });

  let invoiceId;
  await step("create draft", async () => {
    await go("/invoices/new", 1500);
    await choose(ctl(pg.locator("main"), "Bank"), lender);
    await wait(1800);
    const rates = pg.getByLabel(/^Rate for /);
    const n = await rates.count();
    say(n >= 1, `unbilled disbursements listed: ${n}`);
    for (let i = 0; i < n; i++) await rates.nth(i).fill("1");
    await pg.getByLabel("Bank's GSTIN").fill("27ABCDE1234F1Z5");
    await pg.getByLabel("Bank's billing address").fill("HDFC House, Mumbai");
    await wait(500);
    say(/IGST/.test(await main()), "another state switches to IGST");
    await button("Save draft").click(); await wait(2500);
    invoiceId = pg.url().split("/").pop();
    const row = sql(`select taxable_amount, igst_amount, cgst_amount, total_amount, status from invoices where id='${invoiceId}'`);
    say(/^90000\.00\t16200\.00\t0\.00\t106200\.00\tdraft$/.test(row), `draft totals: ${row.replace(/\t/g, " | ")}`);
  });

  await step("approve", async () => {
    await button("Approve").click(); await wait(600);
    await button("Approve", dlg()).click(); await wait(2500);
    const row = sql(`select invoice_number, status from invoices where id='${invoiceId}'`);
    say(/^(BF\/(INV|DSA)|BFS\/\d{4})\/\d+\traised$/.test(row), `approved: ${row.replace("\t", " ")}`);
    const bal = sql(`select sum(amount) filter (where entry_type='debit'), sum(amount) filter (where entry_type='credit') from journal_lines l join journal_entries e on e.id=l.journal_entry_id where e.source_type='invoice' and e.source_id='${invoiceId}'`);
    say(bal === "106200.00\t106200.00", `books balance on approval: ${bal.replace("\t", " = ")}`);
  });

  await step("part payment with TDS", async () => {
    await button("Record payment").click(); await wait(600);
    const d = dlg();
    await d.getByLabel("Amount received (₹)").fill("200000");
    await d.getByLabel("Bank reference (UTR)").fill(`UTR${RUN}A`);
    await button("Record", d).click(); await wait(500);
    say(/more than/.test(await d.innerText()), "over-payment is refused");
    await d.getByLabel("Amount received (₹)").fill("90000");
    await d.getByLabel("TDS deducted (₹)").fill("4500");
    await button("Record", d).click(); await wait(2500);
    const row = sql(`select received_amount, status from invoices where id='${invoiceId}'`);
    say(row === "94500.00\tpartially_paid", `after payment: ${row.replace("\t", " ")}`);
  });

  await step("credit note then final payment", async () => {
    await button("Credit note").click(); await wait(600);
    let d = dlg();
    await d.getByLabel("Amount to reverse, before GST (₹)").fill("5000");
    await d.getByLabel("Reason").fill("One loan reversed by the bank");
    await button("Issue credit note", d).click(); await wait(2500);
    const cn = sql(`select credit_note_number, total_amount from credit_notes where invoice_id='${invoiceId}'`);
    say(/^BF\/CN\/\d+\t5900\.00$/.test(cn), `credit note: ${cn.replace("\t", " ")}`);
    await button("Record payment").click(); await wait(600);
    d = dlg();
    await d.getByLabel("Amount received (₹)").fill("5800");
    await d.getByLabel("Bank reference (UTR)").fill(`UTR${RUN}B`);
    await button("Record", d).click(); await wait(2500);
    say(sql(`select status from invoices where id='${invoiceId}'`) === "paid", "invoice is paid");
    await pg.screenshot({ path: SHOTS + "money-invoice.png", fullPage: true });
    await pg.emulateMedia({ media: "print" });
    await pg.screenshot({ path: SHOTS + "money-invoice-print.png", fullPage: true });
    await pg.emulateMedia({ media: "screen" });
    const trial = sql("select coalesce(sum(case when entry_type='debit' then amount else -amount end),0) from journal_lines");
    say(Number(trial) === 0, `ledger still balances (difference ${trial})`);
  });

  await step("no double billing and cancel", async () => {
    await go("/invoices/new", 1500);
    await choose(ctl(pg.locator("main"), "Bank"), lender);
    await wait(1800);
    say(/No unbilled disbursements/.test(await main()), "billed files are not offered again");
    await button("Add a line by hand").click();
    await pg.getByLabel("Line description").fill("Marketing support");
    await pg.getByLabel("Line amount").fill("1000");
    await button("Save draft").click(); await wait(2500);
    await button("Cancel invoice").click(); await wait(600);
    await dlg().getByLabel("Reason").fill("Raised by mistake");
    await button("Cancel invoice", dlg()).click(); await wait(2500);
    say(sql(`select status from invoices where id='${pg.url().split("/").pop()}'`) === "cancelled", "draft cancelled");
    await go("/invoices", 1500);
    await pg.screenshot({ path: SHOTS + "money-invoices.png", fullPage: true });
    say(/(BF\/(INV|DSA)|BFS\/\d{4})\//.test(await main()), "invoice list shows the numbered invoice");
  });
}

await browser.close(); stopServer();
console.log(`\n${results.filter((r) => r === true).length} passed, ${results.filter((r) => r === false).length} failed`);
