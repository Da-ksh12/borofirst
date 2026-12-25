/**
 * The nine admin fixes in the real app: mobile numbers, pop-ups instead of side panels, channel-only partner list,
 * the partner profile (approve, edit, documents, commission, login), fee GST, My Profile vs Settings.
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-admin-fixes.mjs
 */
import { launch, openAs, startServer, stopServer, sql, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-6);
const CH = `Wt Channel ${RUN}`, BR = `Wt Branch ${RUN}`;
const q1 = (s) => sql(s).split("\n")[0];

function fixtures() {
  sql(`do $$ declare v_co uuid; v_auth uuid := gen_random_uuid(); v_user uuid; v_cat uuid; v_cat2 uuid; v_p uuid; begin
    select id into v_co from companies where deleted_at is null order by created_at limit 1;
    select id into v_cat from partner_categories where code = 'CHANNEL';
    select id into v_cat2 from partner_categories where code = 'BRANCH_BSM';
    insert into auth.users (id, email, encrypted_password) values (v_auth, 'pf${RUN}@wt.test', 'old');
    insert into auth.identities (user_id, provider, identity_data) values (v_auth, 'email', jsonb_build_object('email', 'pf${RUN}@wt.test'));
    insert into users (auth_user_id, full_name, principal_type, status, email) values (v_auth, '${CH}', 'partner', 'active', 'pf${RUN}@wt.test') returning id into v_user;
    insert into partners (company_id, category_id, partner_code, full_name, phone, status, user_id, email)
      values (v_co, v_cat, 'WTP${RUN}', '${CH}', '9000000${RUN.slice(0, 3)}', 'registered', v_user, 'pf${RUN}@wt.test') returning id into v_p;
    insert into partners (company_id, category_id, partner_code, full_name, phone, status)
      values (v_co, v_cat2, 'WTB${RUN}', '${BR}', '9111111${RUN.slice(0, 3)}', 'active');
    insert into onboarding_applications (company_id, registration_id, kind, partner_type, applicant_user_id, full_name, partner_id, stage)
      values (v_co, 'WT-REG-${RUN}', 'channel_partner', 'freelancer', v_user, '${CH}', v_p, 'document_verification');
    insert into onboarding_documents (application_id, doc_type, file_name, object_path, status)
      select id, 'identity_proof', 'id.pdf', 'wt/${RUN}/id.pdf', 'pending' from onboarding_applications where registration_id = 'WT-REG-${RUN}';
  end $$;`);
}
function cleanup() {
  try {
    sql(`delete from commission_rules where partner_id in (select id from partners where partner_code = 'WTP${RUN}');
         delete from onboarding_documents where application_id in (select id from onboarding_applications where registration_id = 'WT-REG-${RUN}');
         delete from onboarding_applications where registration_id = 'WT-REG-${RUN}';
         delete from partners where partner_code in ('WTP${RUN}', 'WTB${RUN}');
         update users set deleted_at = now(), status = 'inactive' where full_name = '${CH}';`);
  } catch (e) { console.log("cleanup:", e.message.slice(0, 200)); }
}

fixtures();
startServer(4197);
const base = "http://localhost:4197";
const browser = await launch();
const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 860, base });
pg.on("dialog", (d) => void d.accept("test reason"));
const wait = (ms = 900) => pg.waitForTimeout(ms);
const body = async () => (await pg.locator("body").innerText()).replace(/\s+/g, " ");
const popup = () => pg.locator("[role='dialog']").last();
const centred = async (loc) => { const b = await loc.boundingBox(); const vw = pg.viewportSize().width; return !!b && b.x > 80 && b.x + b.width < vw - 80 && Math.abs(b.x + b.width / 2 - vw / 2) < 120; };

try {
  // ── 1. mobile numbers: digits only, ten at most ───────────────────────────────
  await go("/leads", 2500);
  await pg.getByRole("button", { name: /new lead|add lead|create lead/i }).first().click();
  await wait(900);
  const phone = pg.getByPlaceholder("9876543210").first();
  await phone.click();
  await phone.pressSequentially("98a76-543 210 99", { delay: 15 });
  say((await phone.inputValue()) === "9876543210", `typing letters, spaces and extra digits leaves 10 digits: "${await phone.inputValue()}"`);
  await phone.fill("");
  await phone.evaluate((el) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(el, "+91 98765 43210"); el.dispatchEvent(new Event("input", { bubbles: true })); });
  say((await phone.inputValue()) === "9876543210", `pasting "+91 98765 43210" gives ${await phone.inputValue()}`);
  await pg.keyboard.press("Escape"); await wait(500);

  // ── 3. profiles are pop-ups in the middle, not side panels ─────────────────────
  await go("/roles", 2500);
  await pg.locator("tbody tr").first().click(); await wait(1200);
  say(await centred(pg.getByText(/Permissions \(\d+\)/).first().locator("xpath=ancestor::div[contains(@class,'fixed')][1]")), "a role opens as a centred pop-up");
  await pg.screenshot({ path: SHOTS + "fix-popup-role.png" });
  await pg.keyboard.press("Escape"); await wait(500);
  await go("/leads", 2500);
  const leadRow = pg.locator("tbody tr").first();
  if (await leadRow.count()) {
    await leadRow.click(); await wait(1200);
    say(await centred(pg.getByText("Lead Journey").first().locator("xpath=ancestor::div[contains(@class,'fixed')][1]")), "a lead opens as a centred pop-up");
    await pg.screenshot({ path: SHOTS + "fix-popup-lead.png" });
    await pg.keyboard.press("Escape"); await wait(500);
  }

  // ── 6. channel partners only ──────────────────────────────────────────────────
  await go("/partners", 3000);
  const t = await body();
  say(t.includes(CH) && !t.includes(BR), `Channel Partners lists the channel partner and not the branch-team (BSM) partner`);

  // ── 7. open the full profile and approve ──────────────────────────────────────
  await pg.getByText(CH).first().click(); await wait(1800);
  say(await centred(popup()), "the partner profile is a centred pop-up");
  const pt = await body();
  say(/Edit details/.test(pt) && /Documents/.test(pt) && /Commission/.test(pt) && new RegExp(`WTP${RUN}`).test(pt), "profile shows Profile, Edit details, Documents and Commission tabs");
  await pg.screenshot({ path: SHOTS + "fix-partner-profile.png" });
  await popup().getByRole("button", { name: /approve partner/i }).click(); await wait(1800);
  say(q1(`select status from partners where partner_code = 'WTP${RUN}'`) === "active", "Approve partner makes the partner active");

  // ── 8. edit details and documents ─────────────────────────────────────────────
  await popup().getByRole("tab", { name: /edit details/i }).click(); await wait(600);
  const biz = popup().locator("label:has-text('Business / firm name') + input").first();
  await biz.fill(`Firm ${RUN}`);
  const mob = popup().locator("label:has-text('Mobile number') + input").first();
  await mob.fill("12345");
  await popup().getByRole("button", { name: /save changes/i }).click(); await wait(800);
  say(/10-digit mobile number/.test(await body()), "an invalid mobile number is refused in the edit form");
  await mob.fill("9876543210");
  await popup().getByRole("button", { name: /save changes/i }).click(); await wait(1800);
  say(q1(`select business_name || '/' || phone from partners where partner_code = 'WTP${RUN}'`) === `Firm ${RUN}/9876543210`, "edited details are saved");

  await popup().getByRole("tab", { name: /documents/i }).click(); await wait(1000);
  say(/Identity proof/.test(await body()), "the Documents tab lists the application's documents");
  await popup().locator("li").getByRole("button", { name: /^delete$/i }).first().click(); await wait(1800);
  say(Number(q1(`select count(*) from onboarding_documents where application_id in (select id from onboarding_applications where registration_id = 'WT-REG-${RUN}')`)) === 0, "an administrator can delete a document");

  // ── 6b. commission, one term at a time ────────────────────────────────────────
  await popup().getByRole("tab", { name: /commission/i }).click(); await wait(900);
  await popup().getByRole("button", { name: /add a commission term/i }).click(); await wait(500);
  await popup().locator("input[type=number]").first().fill("2.5");
  await popup().getByRole("button", { name: /save term/i }).click(); await wait(1800);
  say(Number(q1(`select count(*) from commission_rules where rule_kind='partner_payable' and rate_percent = 2.5 and partner_id = (select id from partners where partner_code='WTP${RUN}')`)) === 1, "a personal commission term is added for the partner");
  await popup().getByRole("button", { name: /^approve$/i }).first().click(); await wait(1500);
  say(q1(`select approval_status from commission_rules where partner_id = (select id from partners where partner_code='WTP${RUN}') limit 1`) === "approved", "the term can be approved");
  await popup().getByRole("button", { name: /change rate/i }).first().click(); await wait(500);
  await popup().locator("input[type=number]").first().fill("3");
  const next = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
  await popup().locator("input[type=date]").first().fill(next);
  await popup().getByRole("button", { name: /save term/i }).click(); await wait(1800);
  say(Number(q1(`select count(*) from commission_rules where rule_kind='partner_payable' and partner_id = (select id from partners where partner_code='WTP${RUN}')`)) === 2, "changing the rate keeps the old term and starts a new one");
  await pg.screenshot({ path: SHOTS + "fix-partner-commission.png" });

  // ── 5. login ID and password ──────────────────────────────────────────────────
  await popup().getByRole("button", { name: /login id & password/i }).click(); await wait(800);
  const cred = pg.locator("[role='dialog']:has(form)").last();
  await cred.locator("input[type=email]").fill(`renamed${RUN}@wt.test`);
  await cred.getByRole("button", { name: /generate/i }).click();
  await cred.getByRole("button", { name: /^save$/i }).click(); await wait(2200);
  say(q1(`select email from auth.users where email = 'renamed${RUN}@wt.test'`) === `renamed${RUN}@wt.test` && q1(`select email from users where full_name = '${CH}'`) === `renamed${RUN}@wt.test`, "the login ID was changed for the partner");
  say(q1(`select (encrypted_password like '$2%')::text from auth.users where email = 'renamed${RUN}@wt.test'`) === "true", "the new password was stored (hashed)");
  say(/Login ID:/.test(await body()), "the new details are shown once so they can be passed on");
  await pg.keyboard.press("Escape"); await wait(400);

  // ── 4. fee settings: GST choice ───────────────────────────────────────────────
  await go("/team/partner-onboarding", 3000);
  const feeBtn = pg.getByRole("button", { name: /fee settings|application fee/i }).first();
  say((await feeBtn.count()) > 0, "the fee settings button exists");
  if (await feeBtn.count()) {
    await feeBtn.click(); await wait(900);
    await pg.getByRole("switch", { name: /charge a fee for/i }).first().click(); await wait(400);
    await pg.locator("input[type=number]").first().fill("1000");
    await pg.getByRole("switch", { name: /charge gst on this fee/i }).first().click(); await wait(400);
    const dlg = (await body());
    say(/GST rate/.test(dlg) && /Without GST \(add GST on top\)/.test(dlg) && /SAC code/.test(dlg), "the fee settings offer GST rate, with / without GST and SAC code");
    say(/₹1,180/.test(dlg) && /GST ₹180/.test(dlg), "the preview shows the applicant pays ₹1,180 (fee ₹1,000 + GST ₹180)");
    await pg.screenshot({ path: SHOTS + "fix-fee-gst.png" });
    await pg.keyboard.press("Escape"); await wait(400);
  }

  // ── 9. My Profile and Settings are different pages ────────────────────────────
  await go("/profile", 2500);
  const prof = await body();
  say(/My Profile/.test(prof) && /What I can access/.test(prof) && /How I sign in/.test(prof) && !/Update password/.test(prof), "My Profile shows who I am and what I can access (no password form)");
  await pg.screenshot({ path: SHOTS + "fix-profile.png" });
  await go("/settings", 2500);
  const sett = await body();
  say(/Password & devices/.test(sett) && /Alerts/.test(sett) && /Appearance/.test(sett) && /Update password/.test(sett) && !/What I can access/.test(sett), "Settings holds password, alerts and appearance (no profile details)");
  await pg.getByRole("tab", { name: /appearance/i }).click(); await wait(500);
  say(/Light/.test(await body()) && /Dark/.test(await body()), "Settings → Appearance offers the theme choice");
  await pg.screenshot({ path: SHOTS + "fix-settings.png" });
} catch (e) {
  say(false, "script error: " + (e.stack || e.message).split("\n").slice(0, 3).join(" | "));
} finally {
  cleanup();
  stopServer();
  await browser.close();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
