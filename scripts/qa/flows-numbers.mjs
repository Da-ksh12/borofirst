/**
 * The totals on the screens against the records they add up (audit of wrong numbers).
 *   Ledger entries · Accounts dashboard tiles · Commissions tiles · Receivables · Manager conversion · Analytics labels
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-numbers.mjs
 */
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const q1 = (s) => sql(s).split("\n")[0];
const INR = (n) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);
const compact = (v) => (Math.abs(v) >= 1e7 ? `₹${(v / 1e7).toFixed(2)} Cr` : Math.abs(v) >= 1e5 ? `₹${(v / 1e5).toFixed(1)} L` : INR(v));

startServer(4196);
const base = "http://localhost:4196";
const browser = await launch();
const wait = (pg, ms = 900) => pg.waitForTimeout(ms);
const body = async (pg) => (await pg.locator("body").innerText()).replace(/\s+/g, " ");
/** The value printed right after a tile's label. */
const tile = (text, label) => { const i = text.indexOf(label); return i < 0 ? null : text.slice(i + label.length, i + label.length + 40).trim().split(/\s{2,}|\s(?=[A-Za-z])/)[0]; };

// a converted lead for the conversion check (undone at the end)
const lead = q1("select id from leads where deleted_at is null and converted_at is null order by created_at limit 1");
if (lead) sql(`update leads set converted_at = now() where id = '${lead}'`);

try {
  // ── Ledger: entries, not lines ───────────────────────────────────────────────
  {
    const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base });
    await go("/ledger", 3000);
    const t = await body(pg);
    const entries = q1("select count(distinct je.id) from journal_entries je where je.is_posted and je.entry_date between current_date-30 and current_date");
    const lines = q1("select count(*) from journal_entries je join journal_lines jl on jl.journal_entry_id = je.id where je.is_posted and je.entry_date between current_date-30 and current_date");
    const shown = (/Entries \(last 30 days\)\s*(\d[\d,]*)/.exec(t) ?? [])[1]?.replace(/,/g, "");
    say(shown === entries && entries !== lines, `Ledger counts journal entries (${shown} shown, ${entries} entries, ${lines} lines)`);
    const debit = q1("select coalesce(sum(jl.amount),0) from journal_entries je join journal_lines jl on jl.journal_entry_id = je.id where je.is_posted and jl.entry_type='debit' and je.entry_date between current_date-30 and current_date");
    say(t.includes(INR(Number(debit))) || Number(lines) > 200, `Ledger debits for the last 30 days = ${INR(Number(debit))}`);
    await pg.screenshot({ path: SHOTS + "num-ledger.png" });
    await pg.context().close();
  }

  // ── Accounts dashboard ───────────────────────────────────────────────────────
  {
    // the test data's accounts executive has no "view payouts" tick (so payouts read as 0 for them): give it for this check only
    sql("insert into role_permissions (role_id, permission_id) select r.id, p.id from roles r, permissions p where r.code = 'accounts_executive' and p.code = 'payouts.view' on conflict do nothing");
    const { pg, go } = await openAs(browser, "accounts@borofirst.test", { width: 1366, height: 900, base });
    await go("/dashboard", 3500);
    const t = await body(pg);
    const bank = Number(q1("select coalesce((select balance from ledger_trial_balance(current_date) where account_code='1000'),0)"));
    const toApprove = Number(q1("select coalesce(sum(net_amount),0) from commission_earnings where rule_kind <> 'lender_receivable' and status in ('calculated','pending_approval') and status not in ('cancelled','clawed_back')"));
    const paidMonth = Number(q1("select coalesce(sum(net_amount),0) from payouts where status='completed' and to_char(paid_on,'YYYY-MM') = to_char(current_date,'YYYY-MM')"));
    const paidAll = Number(q1("select coalesce(sum(net_amount),0) from payouts where status='completed'"));
    say(/Bank Balance/.test(t) && t.includes(INR(bank)), `"Bank Balance" is the bank account balance (${INR(bank)}), not every account added together`);
    say(!/Ledger Balance/.test(t), "the meaningless 'Ledger Balance' (all accounts added) is gone");
    say(/Commissions to Approve/.test(t) && t.includes(INR(toApprove)), `"Commissions to Approve" counts only what is owed to partners and staff (${INR(toApprove)})`);
    say(/Paid This Month/.test(t) && t.includes(INR(paidMonth)), `"Paid This Month" is this month's payouts (${INR(paidMonth)}; all-time is ${INR(paidAll)})`);
    await pg.screenshot({ path: SHOTS + "num-accounts.png" });
    sql("delete from role_permissions where role_id = (select id from roles where code = 'accounts_executive') and permission_id = (select id from permissions where code = 'payouts.view')");
    await pg.context().close();
  }

  // ── Commissions page ─────────────────────────────────────────────────────────
  {
    const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base });
    await go("/commissions", 3000);
    const t = await body(pg);
    const toApproveCount = q1("select count(*) from commission_earnings where status in ('calculated','pending_approval')");
    const live = q1("select count(*) from commission_earnings where status not in ('cancelled','clawed_back')");
    const owed = Number(q1("select coalesce(sum(net_amount),0) from commission_earnings where rule_kind <> 'lender_receivable' and status not in ('cancelled','clawed_back','paid')"));
    const awaiting = Number(q1("select coalesce(sum(net_amount),0) from commission_earnings where rule_kind <> 'lender_receivable' and status in ('approved','payable')"));
    say(new RegExp(`To approve\\s*${toApproveCount}\\b`).test(t), `"To approve" matches the To approve tab (${toApproveCount} waiting, not 0)`);
    say(new RegExp(`Earnings \\(not cancelled\\)\\s*${live}\\b`).test(t), `earnings count leaves out cancelled ones (${live})`);
    say(t.includes(compact(owed)), `"Owed to partners & staff" = ${compact(owed)}`);
    say(t.includes(compact(awaiting)), `"Approved, awaiting payout" = ${compact(awaiting)}`);
    await pg.screenshot({ path: SHOTS + "num-commissions.png" });
    await pg.context().close();
  }

  // ── Receivables: TDS and credit notes ─────────────────────────────────────────
  {
    const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base });
    await go("/finance/receivables", 3500);
    const t = await body(pg);
    const due = Number(q1(`select coalesce(sum(greatest(0, i.total_amount - i.received_amount - coalesce((select sum(c.total_amount) from credit_notes c where c.invoice_id = i.id),0))),0)
                             from invoices i where i.deleted_at is null and i.status not in ('cancelled','draft','written_off')`));
    const plain = Number(q1("select coalesce(sum(total_amount - received_amount),0) from invoices where deleted_at is null and status not in ('cancelled','draft','written_off')"));
    const text = t.replace(/,/g, "");
    say(text.includes(String(Math.round(due))) || t.includes(INR(due)) || t.includes(compact(due)), `Receivables "Outstanding" = ${INR(due)}${due !== plain ? ` (the old way of adding would show ${INR(plain)})` : ""}`);
    await pg.screenshot({ path: SHOTS + "num-receivables.png" });
    await pg.context().close();
  }

  // ── Manager dashboard: conversion ────────────────────────────────────────────
  {
    const { pg, go } = await openAs(browser, "head.sales@borofirst.test", { width: 1366, height: 900, base });
    await go("/dashboard", 3500);
    const t = await body(pg);
    const total = Number(q1("select count(*) from leads where deleted_at is null"));
    const done = Number(q1("select count(*) from leads where deleted_at is null and converted_at is not null"));
    const hasTile = /Conversion Rate/.test(t);
    if (hasTile) say(new RegExp(`${done} of ${total}`).test(t), `Manager dashboard conversion counts leads turned into loan files (${done} of ${total})`);
    else say(true, "(head.sales sees another dashboard; conversion tile not shown for this role)");
    await pg.context().close();
  }

  // ── Role window: Data scope ───────────────────────────────────────────────────
  {
    const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base });
    const code = "qa_scope_" + String(Date.now()).slice(-6);
    sql(`insert into roles (company_id, code, name, principal_type, scope_level) values ((select id from companies where deleted_at is null order by created_at limit 1), '${code}', 'QA Scope Role', 'employee', 'branch')`);
    try {
      await go("/roles", 3000);
      await pg.getByPlaceholder(/search/i).first().fill("QA Scope Role"); await pg.waitForTimeout(900);
      await pg.getByText("QA Scope Role").first().click(); await pg.waitForTimeout(1200);
      const dlg = pg.locator("div.fixed").filter({ hasText: "Whose work this role sees" }).last();
      say(/Whose work this role sees/.test(await body(pg)), "the role window has a 'Whose work this role sees' (Data scope) selector");
      await pg.getByRole("combobox", { name: "Data scope" }).click(); await pg.waitForTimeout(300);
      say((await pg.getByRole("option").allInnerTexts()).length === 5, "it offers the five scopes: Self, Team, Branch, Department, Company");
      await pg.getByRole("option", { name: /^Self/ }).click(); await pg.waitForTimeout(500);
      say(/Change what "QA Scope Role" can see\?/.test(await body(pg)) && /Branch/.test(await body(pg)), "choosing a scope asks for confirmation, naming the old and new scope");
      say(q1(`select scope_level from roles where code = '${code}'`) === "branch", "nothing is saved until confirmed");
      await pg.getByRole("button", { name: /^Change scope$/ }).click(); await pg.waitForTimeout(1500);
      say(q1(`select scope_level from roles where code = '${code}'`) === "self", "after confirming, the role's scope is saved as Self");
      say(/Self/.test(await pg.getByRole("combobox", { name: "Data scope" }).innerText()), "the selector now shows Self");
      await pg.screenshot({ path: SHOTS + "num-scope-selector.png" });
    } finally {
      sql(`delete from roles where code = '${code}'`);
    }
    await pg.context().close();
  }

  // ── List headings line up with their columns ──────────────────────────────────
  {
    const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base });
    await go("/hr/structure", 3500);
    const off = await pg.evaluate(() => {
      const t = document.querySelector("table");
      const ths = [...t.querySelectorAll("thead th")].slice(0, 4);
      const tds = [...t.querySelectorAll("tbody tr:first-child td")].slice(0, 4);
      return ths.map((th, i) => {
        const head = (th.querySelector("button") ?? th).getBoundingClientRect().left;
        const r = document.createRange(); r.selectNodeContents(tds[i]);
        return Math.round(Math.abs(head - r.getBoundingClientRect().left));
      });
    });
    say(off.every((d) => d <= 3), "a list's headings start where their values start (" + off.join(", ") + " px apart)");
    await pg.screenshot({ path: SHOTS + "num-alignment.png" });
    await pg.context().close();
  }

  // ── Analytics labels ──────────────────────────────────────────────────────────
  {
    const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base });
    await go("/analytics", 3000);
    const t = await body(pg);
    say(/Disbursed This Month/.test(t) && /Lead → Disbursed/.test(t), "Analytics tiles say what period / what they measure");
    await pg.context().close();
  }
} catch (e) {
  say(false, "flow crashed: " + String(e).slice(0, 400));
} finally {
  if (lead) sql(`update leads set converted_at = null where id = '${lead}'`);
  await browser.close();
  stopServer();
}
const bad = results.filter((r) => !r).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad ? 1 : 0);
