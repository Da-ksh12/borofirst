/**
 * The three paper forms inside onboarding, chosen by role:
 *   BSM partner      -> Branch Sales Manager Partner Application Form
 *   RSM/NSM partner  -> NSM / RSM Partner Application Form
 *   employee         -> Employee Application & Personal Information form (Recruitment & Hiring)
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-onboarding-forms.mjs
 */
import { launch, openAs, startServer, stopServer, sql, jwtFor, userByEmail, PGRST, SHOTS } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-6);
const first = (q) => sql(q).split(/\s+/)[0];
const rpc = async (who, fn, args) => {
  const res = await fetch(`${PGRST}/rpc/${fn}`, { method: "POST", headers: { authorization: `Bearer ${jwtFor(who.authId)}`, "content-type": "application/json" }, body: JSON.stringify(args ?? {}) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${fn}: ${data?.message}`);
  return data;
};
const signUp = (email, meta) => {
  const id = first(`insert into auth.users (email, raw_user_meta_data) values ('${email}', '${JSON.stringify(meta)}') returning id`);
  sql(`update auth.users set email_confirmed_at = now() where id = '${id}'`);
  return userByEmail(email);
};

const bsmName = `Bsm Applicant ${RUN}`, rsmName = `Rsm Applicant ${RUN}`, candName = `Cand${RUN} Employee`;
const bsm = signUp(`bsm${RUN}@x.test`, { full_name: bsmName, phone: "98" + RUN + "11", signup_kind: "partner_applicant" });
const rsm = signUp(`rsm${RUN}@x.test`, { full_name: rsmName, phone: "98" + RUN + "22", signup_kind: "partner_applicant" });
const bsmApp = await rpc(bsm, "onboarding_start", { p_kind: "branch_partner", p_partner_type: "bsm" });
const rsmApp = await rpc(rsm, "onboarding_start", { p_kind: "branch_partner", p_partner_type: "rsm" });
const admin = userByEmail("superadmin@borofirst.test");
const reqCode = `QA-REQ-${RUN}`;
sql(`insert into hr_manpower_requests (company_id, request_code, org_unit_id, role_type, headcount, reason, status, approved_headcount, requested_by, proposed_joining_date)
     select c.id, '${reqCode}', (select id from org_units where name = 'Indore Branch'), 'rm', 1, 'new_business', 'approved', 1, '${admin.userId}', current_date + 30
     from companies c where c.deleted_at is null order by c.created_at limit 1`);

startServer(4196);
const base = "http://localhost:4196";
const browser = await launch();
const body = async (pg) => (await pg.locator("body").innerText()).replace(/\s+/g, " ");

try {
  // ── BSM partner ──
  {
    const { pg, go } = await openAs(browser, bsm.email, { width: 1366, height: 900, base });
    await go("/onboarding/application", 3500);
    let t = await body(pg);
    say(/Branch Sales Manager Partner Application Form/.test(t), "BSM applicant sees the Branch Sales Manager Partner Application Form");
    say(/Existing customer \/ professional network/.test(t) && /Local market \/ customer segment/.test(t) && /Reference details — full name/.test(t) && /Proposed branch city/.test(t),
      "BSM form has its network tick-boxes, local-market segments, branch proposal and reference-details block");
    say(!/Education \/ certification details/.test(t) && !/Proposed reporting manager/.test(t) && !/Existing covered state/.test(t), "BSM form does not show the NSM/RSM-only questions");
    say(/Other supporting document/.test(t) && !/Signed Code of Conduct/.test(t), "BSM documents list: 'Other supporting document', no Code of Conduct");
    await pg.getByLabel("Banking", { exact: true }).check();
    await pg.getByLabel("Retail", { exact: true }).check();
    await pg.getByLabel("Premises status").click(); await pg.getByRole("option", { name: "Other", exact: true }).click();
    await pg.getByLabel("Reference details — full name").fill("Rakesh Verma");
    await pg.screenshot({ path: SHOTS + "of-bsm.png", fullPage: false });
    await pg.getByRole("button", { name: /Save draft/ }).click(); await pg.waitForTimeout(1500);
    const fd = sql(`select form_data->>'network_types', form_data->>'premises_status', form_data->>'ref3_name' from onboarding_applications where id = '${bsmApp}'`).split("\t");
    say(fd[0] === "Banking|Retail" && fd[1] === "Other" && fd[2] === "Rakesh Verma", `saved: ticked options, premises and reference (${fd.join(" | ")})`);
    await go("/onboarding/application", 3000);
    say(await pg.getByLabel("Banking", { exact: true }).isChecked() && await pg.getByLabel("Retail", { exact: true }).isChecked() && !(await pg.getByLabel("Real estate", { exact: true }).isChecked()),
      "after reloading, the same boxes are still ticked");
  }

  // ── RSM partner ──
  {
    const { pg, go } = await openAs(browser, rsm.email, { width: 1366, height: 900, base });
    await go("/onboarding/application", 3500);
    let t = await body(pg);
    say(/NSM \/ RSM Partner Application Form/.test(t) && !/Branch Sales Manager Partner Application Form/.test(t), "RSM applicant sees the NSM / RSM Partner Application Form");
    say(/Education \/ certification details/.test(t) && /Existing agency \/ channel-partner engagement/.test(t) && /Proposed reporting manager/.test(t) && /Existing covered state/.test(t),
      "RSM form has the education table, agency engagement, reporting manager and existing coverage");
    say(!/Reference details — full name/.test(t) && !/Local market \/ customer segment/.test(t), "RSM form does not show the BSM-only blocks");
    say(/Signed Code of Conduct/.test(t) && /Experience proof \/ CV/.test(t), "RSM documents list has Code of Conduct and Experience proof / CV");
    await pg.getByLabel("Banks", { exact: true }).check();
    await pg.getByLabel("Corporate clients", { exact: true }).check();
    await pg.getByLabel("Education / certification details — 1 — Qualification").fill("MBA");
    await pg.getByLabel("Education / certification details — 1 — Institution").fill("IIM Indore");
    await pg.getByLabel("Education / certification details — 2 — Year").fill("2009");
    await pg.getByLabel("Proposed reporting manager").fill("Head of Sales");
    await pg.screenshot({ path: SHOTS + "of-rsm.png" });
    await pg.getByRole("button", { name: /Save draft/ }).click(); await pg.waitForTimeout(1500);
    const fd = sql(`select form_data->>'agency_types', form_data->>'edu_table_1_qualification', form_data->>'edu_table_1_institution', form_data->>'edu_table_2_year', form_data->>'proposed_reporting_manager' from onboarding_applications where id = '${rsmApp}'`).split("\t");
    say(fd[0] === "Banks|Corporate clients" && fd[1] === "MBA" && fd[2] === "IIM Indore" && fd[3] === "2009" && fd[4] === "Head of Sales", `saved: ticks, education table cells and reporting manager (${fd.join(" | ")})`);
    await go("/onboarding/application", 3000);
    say((await pg.getByLabel("Education / certification details — 1 — Institution").inputValue()) === "IIM Indore", "after reloading, the table cells are still filled");
  }

  // ── Staff review shows the table ──
  {
    sql(`update onboarding_applications set stage = 'admin_review', submitted_at = now() where id = '${rsmApp}'`);
    const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base });
    await go("/team/partner-onboarding", 3500);
    await pg.getByText(rsmName).first().click(); await pg.waitForTimeout(1500);
    await pg.getByRole("tab", { name: "Application" }).click(); await pg.waitForTimeout(600);
    const t = await body(pg);
    say(/Education \/ certification details/.test(t) && /IIM Indore/.test(t) && /Banks, Corporate clients/.test(t), "the reviewer sees the education table and the ticked options (comma separated)");
    await pg.screenshot({ path: SHOTS + "of-review.png" });
  }

  // ── Employee application form ──
  {
    const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base });
    await go("/hr/recruitment", 3500);
    await pg.getByText(reqCode).first().click(); await pg.waitForTimeout(1500);
    await pg.getByRole("button", { name: /Register a candidate/ }).click(); await pg.waitForTimeout(1200);
    const d = pg.getByRole("dialog");
    const t = (await d.innerText()).replace(/\s+/g, " ");
    say(/Position & application details/.test(t) && /Educational qualifications/.test(t) && /Employee reference details/.test(t) && /Family & insurance nominee/.test(t) && /Previous employer \/ reference/.test(t),
      "the employee form has all sections of the paper form");
    say((await d.getByLabel("Branch / location").inputValue()) === "Indore Branch" && /Relationship Manager|RM/.test(await d.getByLabel("Position applied for").inputValue()),
      `branch and position are filled from the vacancy (${await d.getByLabel("Branch / location").inputValue()} / ${await d.getByLabel("Position applied for").inputValue()})`);
    await d.getByLabel("Full name").first().fill(candName);
    await d.getByLabel("Primary mobile number").fill("97" + RUN + "33");
    await d.getByLabel("Qualifications — 10th — Board / university / institution").fill("MP Board");
    await d.getByLabel("Qualifications — Graduation — Course / specialisation").fill("B.Com");
    await d.getByLabel("Previous employment / experience — 1 — Employer / company name").fill("Acme Finance");
    await d.getByLabel("Family details — 1 — Name of family member").fill("Sita Devi");
    await d.getByLabel("Group Health Insurance", { exact: true }).check();
    await d.getByLabel("Group Life Insurance", { exact: true }).check();
    await d.getByLabel("Permanent address — city").fill("Bhopal");
    await pg.screenshot({ path: SHOTS + "of-employee.png" });
    await d.getByRole("button", { name: /Register candidate/ }).click(); await pg.waitForTimeout(2500);
    const row = sql(`select c.form_data->>'edu_table_1_institution', c.form_data->>'edu_table_3_course', c.form_data->>'prev_jobs_1_employer', c.form_data->>'permanent_city', c.form_data->>'branch_location',
                            s.data->>'family_1_name', s.data->>'insurance_type', c.form_data->>'family_1_name'
                     from hr_candidates c left join hr_candidate_sensitive s on s.candidate_id = c.id where c.full_name = '${candName}'`).split("\t");
    say(row[0] === "MP Board" && row[1] === "B.Com" && row[2] === "Acme Finance" && row[3] === "Bhopal" && row[4] === "Indore Branch", `saved: education table, job table, address and branch (${row.slice(0, 5).join(" | ")})`);
    say(row[5] === "Sita Devi" && row[6] === "Group Health Insurance|Group Life Insurance" && (row[7] === "" || row[7] === undefined), `family table and insurance ticks go to the HR-only store, not the open form (${row.slice(5).join(" | ")})`);

    // open the candidate sheet
    await go("/hr/recruitment", 3000);
    await pg.getByRole("tab", { name: "Candidates" }).click(); await pg.waitForTimeout(800);
    await pg.getByText(candName).first().click(); await pg.waitForTimeout(1500);
    await pg.getByRole("tab", { name: "Application" }).click().catch(() => {}); await pg.waitForTimeout(600);
    const s = await body(pg);
    say(/MP Board/.test(s) && /B\.Com/.test(s) && /Acme Finance/.test(s) && /Sita Devi/.test(s) && /Group Health Insurance, Group Life Insurance/.test(s), "the candidate page shows the tables, and the HR-only family details");
    await pg.screenshot({ path: SHOTS + "of-candidate.png" });
  }
} catch (e) {
  say(false, String(e.message).split("\n").slice(0, 3).join(" "));
} finally {
  try {
    sql(`delete from hr_candidate_sensitive where candidate_id in (select id from hr_candidates where full_name = '${candName}');
         delete from hr_candidates where full_name = '${candName}';
         delete from hr_manpower_requests where request_code = '${reqCode}';
         delete from onboarding_applications where id in ('${bsmApp}', '${rsmApp}');`);
  } catch (e) { console.log("cleanup:", e.message.slice(0, 200)); }
  await browser.close(); stopServer();
}
const bad = results.filter((r) => !r).length;
console.log(`\n${results.length - bad} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
