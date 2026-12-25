/**
 * The BOROFIRST Loan Application Form, filled in step by step on the New Application screen:
 * validation per step, review, create, the saved form on the application, and the lists around it.
 * The edge function is not available in the harness, so its route is answered here by calling the REAL
 * convert_lead_to_application() through PostgREST as the signed-in user (what the edge function does).
 *
 *   PGRST=http://127.0.0.1:3199 node scripts/qa/flows-new-application.mjs
 */
import { execFileSync } from "node:child_process";
import { launch, openAs, startServer, stopServer, sql, SHOTS, PGRST } from "./lib.mjs";

const results = [];
const say = (ok, s) => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${s}`); };
const RUN = String(Date.now()).slice(-6);
const FIRST = `Wiz${RUN}`, FULL = `${FIRST} Applicant`, PHONE = `98${RUN}77`.slice(0, 10).padEnd(10, "1");
const PAN = `ABCDE${RUN.slice(0, 4)}F`;
const CO = `Cowiz${RUN}`;
const shareUploads = [];
let RM_NAME = "", RM_FULL = "";
const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, (m) => "\\" + m);

startServer(4195);
const base = "http://localhost:4195";
const browser = await launch();
const body = async (pg) => (await pg.locator("body").innerText()).replace(/\s+/g, " ");

try {
  const { pg, go } = await openAs(browser, "superadmin@borofirst.test", { width: 1366, height: 900, base });
  await pg.route("**/functions/v1/convert-lead-to-application", async (route) => {
    const req = route.request();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const b = JSON.parse(req.postData() ?? "{}");
    const r = await fetch(`${PGRST}/rpc/convert_lead_to_application`, {
      method: "POST", headers: { "content-type": "application/json", authorization: req.headers()["authorization"] },
      body: JSON.stringify({ p_lead_id: b.leadId, p_product_id: b.productId, p_lender_id: b.lenderId ?? null }),
    });
    const id = await r.json();
    if (!r.ok) return route.fulfill({ status: 400, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ error: { message: id.message ?? "failed" } }) });
    const num = sql(`select application_number from applications where id = '${id}'`);
    return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ data: { applicationId: id, applicationNumber: num, customerCredentialsCreated: false, customerEmailUsed: null } }) });
  });

  // Storage is not part of the harness: answer uploads here so the file records (documents + links) are still written for real.
  await pg.route("**/storage/v1/object/**", async (route) => {
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const u = route.request().url();
    if (/\/object\/sign\/shares\//.test(u)) return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ signedURL: "/object/sign/shares/zipfile.zip?token=QATOKEN123" }) });
    if (/\/object\/shares\//.test(u) && route.request().method() !== "GET") shareUploads.push(u);
    return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ Key: "loan/test", Id: "test" }) });
  });
  const next = () => pg.getByRole("button", { name: /^Next/ });
  const choose = (group, option) => pg.getByRole("radiogroup", { name: group, exact: true }).getByRole("radio", { name: option, exact: true }).click();
  const L = (x) => new RegExp("^" + x.replace(/[.*+?^${}()|[\]\\]/g, (m) => "\\" + m) + "(\\s\\*)?$");
  const fill = (label, value) => pg.getByLabel(L(label)).first().fill(value);

  // ── open ──
  await go("/applications", 3500);
  const btn = pg.getByRole("button", { name: /New Application/ }).first();
  say(await btn.count() > 0, "Loan Applications has a 'New Application' button");
  await btn.click(); await pg.waitForTimeout(1500);
  let t = await body(pg);
  say(new URL(pg.url()).pathname === "/applications/new" && await pg.getByRole("dialog").count() === 0, "it opens as its own page (/applications/new), not a pop-up");
  say(/Loan Application Form/.test(t) && /Step 1 of 10/.test(t) && /1\. Personal details/.test(t), "it shows the Loan Application Form on step 1 of 10 (1. Personal details)");
  const stages = (await pg.getByRole("navigation", { name: "Application stages" }).innerText()).replace(/\s+/g, " ");
  say(["Applicant", "Address", "Work & income", "Assets & loans", "Bank account", "Loan", "Co-applicant & references", "Documents", "Routing & declaration", "Review"].every((x) => stages.includes(x)), `every stage name is on the page top (${stages})`);

  // ── 1 applicant ──
  await next().click(); await pg.waitForTimeout(400);
  t = await body(pg);
  say(/Required/.test(t) && /Step 1 of 10/.test(t), "Next with an empty step 1 shows what is missing and stays put");
  await fill("Full name (as per PAN)", FULL);
  await fill("Father's / spouse's name", "Ramesh Applicant");
  await fill("Mother's maiden name", "Sita");
  await fill("Date of birth", "1988-04-12");
  await choose("Gender", "Male"); await choose("Marital status", "Married"); await choose("Status", "Resident");
  await choose("Category", "General"); await choose("Community", "Hindu"); await choose("Education", "Graduate");
  await fill("PAN number", "abcde123");
  await next().click(); await pg.waitForTimeout(400);
  say(/PAN looks like/.test(await body(pg)), "a half-typed PAN is rejected");
  await fill("PAN number", PAN);
  await fill("Aadhaar number", "123412341234");
  await fill("Dependants — adults", "2"); await fill("Dependants — children", "1");
  await pg.screenshot({ path: SHOTS + "laf-1-applicant.png" });
  await next().click(); await pg.waitForTimeout(500);
  say(/Step 2 of 10/.test(await body(pg)), "valid step 1 moves to step 2 (Address)");

  // ── 2 address ──
  await next().click(); await pg.waitForTimeout(400);
  t = await body(pg);
  say(/Required/.test(t) && /Step 2 of 10/.test(t), "step 2 needs locality, city, state, PIN and mobile");
  await choose("Residence ownership", "Rented");
  say(await pg.getByLabel(L("Monthly rent (₹)")).count() > 0, "'Monthly rent' appears only when Rented is chosen");
  await fill("Monthly rent (₹)", "18000");
  await fill("Locality / landmark", "12 MG Road, near Palasia");
  await fill("City / district", "Indore");
  await pg.getByLabel(L("State")).first().click(); await pg.getByRole("option", { name: "Madhya Pradesh", exact: true }).click();
  await fill("PIN code", "452001");
  await choose("Address type", "Metro");
  await fill("Mobile number", PHONE);
  await fill("Email address", `wiz${RUN}@example.com`);
  await next().click(); await pg.waitForTimeout(500);
  say(/Step 3 of 10/.test(await body(pg)), "step 2 → step 3 (Work & income)");

  // ── 3 work ──
  await next().click(); await pg.waitForTimeout(400);
  t = await body(pg);
  say(/Required/.test(t) && /Enter the monthly net income/.test(t), "step 3 needs the occupation type and net income");
  await choose("Occupation type", "Salaried");
  await fill("Employer / business name", "Acme Pvt Ltd");
  await fill("Designation / nature of work", "Manager");
  await choose("Sector / business size", "Private");
  await fill("Work / business since — years", "3"); await fill("Work / business since — months", "6");
  await fill("Total work experience — years", "9");
  await fill("Monthly gross income (₹)", "50000"); await fill("Monthly net / take-home income (₹)", "90000");
  await next().click(); await pg.waitForTimeout(400);
  say(/Net income cannot be more than gross income/.test(await body(pg)), "net income above gross income is rejected");
  await fill("Monthly gross income (₹)", "120000"); await fill("Monthly net / take-home income (₹)", "95000");
  await next().click(); await pg.waitForTimeout(500);
  say(/Step 4 of 10/.test(await body(pg)), "step 3 → step 4 (Assets & loans)");

  // ── 4 assets ──
  await choose("Residential / commercial property", "Yes");
  await fill("Property value (₹)", "6000000");
  await fill("Existing loan 1 — loan type", "Home loan"); await fill("Existing loan 1 — outstanding (₹)", "2400000"); await fill("Existing loan 1 — EMI (₹)", "21000");
  await fill("Credit cards / other dues — amount (₹)", "30000"); await fill("Credit cards / other dues — EMI (₹)", "3000");
  await choose("Overdue / settlement / default", "No");
  await next().click(); await pg.waitForTimeout(500);
  say(/Step 5 of 10/.test(await body(pg)), "step 4 → step 5 (Bank account)");

  // ── 5 bank ──
  await fill("Account holder name", FULL); await fill("Bank name", "HDFC Bank"); await fill("Branch & city", "Palasia, Indore");
  await choose("Account type", "Salary"); await fill("Account number", "123456789012");
  await fill("IFSC code", "hdfc0001234"); await fill("MICR code", "452240002"); await choose("Salary / business credits in", "This account");
  await next().click(); await pg.waitForTimeout(500);
  say(/Step 6 of 10/.test(await body(pg)), "step 5 → step 6 (Loan)");

  // ── 6 loan ──
  await next().click(); await pg.waitForTimeout(400);
  t = await body(pg);
  say(/Pick the loan product/.test(t) && /Enter the loan amount/.test(t), "step 6 needs the product and the amount");
  await pg.getByText("Select a product").click(); await pg.waitForTimeout(300);
  await pg.getByRole("option", { name: /Home Purchase Loan/ }).first().click();
  await fill("Loan amount requested (₹)", "2500000");
  await fill("Preferred tenure — years", "15"); await fill("Preferred tenure — months", "6");
  await fill("Preferred EMI, if any (₹)", "30000");
  await fill("Purpose of loan", "Purchase of a flat");
  await pg.getByRole("group", { name: "Repayment source" }).getByLabel("Salary", { exact: true }).check();
  await fill("Own contribution / margin (₹)", "500000"); await fill("Property value being bought / mortgaged (₹)", "4000000");
  await fill("Property / preferred location", "Indore, MP");
  await pg.screenshot({ path: SHOTS + "laf-6-loan.png" });
  await next().click(); await pg.waitForTimeout(500);
  say(/Step 7 of 10/.test(await body(pg)), "step 6 → step 7 (Co-applicant & references)");

  // ── 7 co-applicant + references ──
  say(await pg.getByLabel(L("Relationship to applicant")).count() === 0, "co-applicant questions are hidden while 'No co-applicant' is selected");
  await choose("Is there a co-applicant?", "Yes");
  await next().click(); await pg.waitForTimeout(400);
  say(/Step 7 of 10/.test(await body(pg)) && /Required/.test(await body(pg)), "a co-applicant needs relationship, name and mobile");
  await fill("Relationship to applicant", "Spouse");
  await pg.getByLabel(L("Full name (as per PAN)")).last().fill(CO + " Applicant");
  await pg.getByLabel(L("Mobile number")).last().fill("97" + RUN + "55");
  await pg.getByLabel(L("PAN number")).last().fill(PAN);
  await next().click(); await pg.waitForTimeout(400);
  say(/same PAN as the applicant/.test(await body(pg)), "a co-applicant with the applicant's own PAN is rejected");
  await pg.getByLabel(L("PAN number")).last().fill("ZXCVB9876K");
  await choose("Occupation type", "Business").catch(() => {});
  await fill("Reference 1 — full name", "Rakesh Verma"); await fill("Reference 1 — relationship", "Friend");
  await fill("Reference 1 — mobile number", "9811122233"); await fill("Reference 1 — city / locality", "Bhopal");
  await next().click(); await pg.waitForTimeout(500);
  say(/Step 8 of 10/.test(await body(pg)), "step 7 → step 8 (Documents)");

  // ── 8 documents ──
  say(await pg.getByRole("group", { name: "Salaried income proof" }).count() > 0 && await pg.getByRole("group", { name: "Self-employed income proof" }).count() === 0,
    "Documents shows the salaried income proof list for a salaried applicant (not the self-employed one)");
  await pg.getByRole("group", { name: "Identity / KYC" }).getByLabel("PAN", { exact: true }).check();
  await pg.getByRole("group", { name: "Salaried income proof" }).getByLabel("Salary slips", { exact: true }).check();
  say(await pg.getByTestId("document-uploads").count() === 1 && /Attach documents/.test(await body(pg)), "the Documents step has an 'Attach documents' area as well as the tick-boxes");
  for (const [chip, file] of [[/PAN Card/i, "pan-card.pdf"], [/Photograph/, "photo.png"]]) {
    const fc = pg.waitForEvent("filechooser");
    await pg.getByRole("group", { name: "Quick add" }).getByRole("button", { name: chip }).click();
    await (await fc).setFiles({ name: file, mimeType: file.endsWith(".pdf") ? "application/pdf" : "image/png", buffer: Buffer.from("%PDF-1.4 qa file " + file) });
    await pg.waitForTimeout(300);
  }
  const fcBad = pg.waitForEvent("filechooser");
  await pg.getByRole("group", { name: "Quick add" }).getByRole("button", { name: /Aadhaar/ }).click();
  await (await fcBad).setFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not a document") });
  await pg.waitForTimeout(500);
  const list = (await pg.getByRole("list", { name: "Attached documents" }).innerText()).replace(/\s+/g, " ");
  say(/PAN Card/i.test(list) && /pan-card\.pdf/.test(list) && /photo\.png/.test(list) && !/notes\.txt/.test(list), `two files attached and a .txt file is refused (${list})`);
  await pg.screenshot({ path: SHOTS + "laf-8-documents.png" });
  await next().click(); await pg.waitForTimeout(500);
  say(/Step 9 of 10/.test(await body(pg)), "step 8 → step 9 (Routing & declaration)");

  // ── 9 routing + declaration ──
  await next().click(); await pg.waitForTimeout(400);
  t = await body(pg);
  say(/Pick the branch/.test(t) && /Please tick to confirm/.test(t), "step 9 needs the branch and the declaration");
  const srcOpen = pg.getByText(/Select source/);
  if (await srcOpen.count()) { await srcOpen.first().click(); await pg.waitForTimeout(300); await pg.getByRole("option", { name: /Company Website/ }).first().click(); }
  await pg.getByText("Select branch").click(); await pg.waitForTimeout(300);
  await pg.getByRole("option", { name: /Indore Branch/ }).first().click();
  await pg.getByLabel(/We have read and understood this declaration\./).check();
  await fill("Signature — type the applicant's full name", FULL);
  await fill("Place", "Indore");
  await choose("Documents received", "Pending"); await fill("Pending — which documents", "Form 16");
  await pg.screenshot({ path: SHOTS + "laf-9-routing.png" });
  await next().click(); await pg.waitForTimeout(600);

  // ── 10 review ──
  t = await body(pg);
  say(/Step 10 of 10/.test(t), "step 9 → step 10 (Review)");
  say(t.includes(FULL) && t.includes(PAN) && /Home Purchase Loan/.test(t) && /Acme Pvt Ltd/.test(t) && /Cowiz/.test(t) && /Rakesh Verma/.test(t), "the review page shows the whole form");
  say(/•••• •••• 1234/.test(t) && !/123412341234/.test(t) && /•+9012/.test(t) && !/123456789012/.test(t), "Aadhaar and the account number are masked on the review page");
  say(await pg.getByTestId("assign-rm").count() === 1 && /Assign to RM/.test(t), "the last step has an 'Assign to RM' dropdown");
  await pg.getByTestId("assign-rm").getByText("Assign later").first().click(); await pg.waitForTimeout(400);
  const rmOptions = (await pg.getByRole("option").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());
  say(rmOptions.length > 1, `the dropdown lists the people of the branch (${rmOptions.slice(0, 3).join(" | ")}…)`);
  RM_NAME = rmOptions[0].split(" ").slice(0, 2).join(" ");
  const rmChoice = await pg.getByRole("option").first().innerText();
  await pg.getByRole("option").first().click(); await pg.waitForTimeout(300);
  RM_FULL = rmChoice.split("\n")[0].trim();
  say(new RegExp(esc(RM_FULL)).test(await pg.getByTestId("assign-rm").innerText()), `${RM_FULL} is chosen`);
  await pg.screenshot({ path: SHOTS + "laf-10-review.png" });
  await pg.screenshot({ path: SHOTS + "laf-10-review.png" });
  await pg.getByRole("button", { name: "Edit" }).nth(5).click(); await pg.waitForTimeout(400);
  say(/Step 6 of 10/.test(await body(pg)) && (await pg.getByLabel(L("Loan amount requested (₹)")).inputValue()) === "2500000", "Edit on the review jumps back to that step with the data kept");
  for (let i = 0; i < 4; i++) { await next().click(); await pg.waitForTimeout(350); }

  // ── create ──
  await pg.getByRole("button", { name: /Create application/ }).click();
  await pg.waitForTimeout(4500);
  t = await body(pg);
  say(/2 documents uploaded to the application/.test(t), "the success page says the 2 attached documents were uploaded");
  say(/Application \S+ is open/.test(t), `the form says the application is open (${(t.match(/Application (\S+) is open/) ?? [])[1]})`);
  say(/full Loan Application Form is saved/.test(t), "…and that the full form is saved on the application");
  say(new RegExp("Assigned to " + esc(RM_FULL)).test(t), `the success page says the file was assigned to ${RM_FULL}`);
  const owner = sql(`select u.full_name from applications a join customers c on c.id = a.customer_id join employees e on e.id = a.assigned_to_id join users u on u.id = e.user_id where c.first_name = '${FIRST}'`).replace(/\r/g, "");
  say(owner === RM_FULL, `database: the application's owner is ${owner}`);
  say(await pg.getByTestId("application-share").count() === 1, "Download ZIP / WhatsApp / Gmail buttons are shown");
  await pg.screenshot({ path: SHOTS + "laf-11-done.png" });

  const app = sql(`select a.application_number, a.requested_amount, a.requested_tenure_months, a.loan_purpose, a.property_value, a.application_form ? 'aadhaar', a.application_form->>'aadhaar_last4',
                          c.pan, c.date_of_birth, c.father_or_spouse_name, c.marital_status, c.dependents_count, p.name, ou.name
                   from applications a join customers c on c.id = a.customer_id join products p on p.id = a.product_id join org_units ou on ou.id = a.org_unit_id
                   where c.first_name = '${FIRST}'`).split("\t");
  say(Number(app[1]) === 2500000 && app[2] === "186" && app[3] === "Purchase of a flat" && Number(app[4]) === 4000000, `application: amount, tenure (15y 6m = 186), purpose, property value (${app.slice(1, 5).join(" | ")})`);
  say(app[5] === "f" && app[6] === "1234", "the full Aadhaar is not stored — only the last 4");
  say(app[7] === PAN && app[8] === "1988-04-12" && app[9] === "Ramesh Applicant" && app[10] === "married" && app[11] === "3" && app[12] === "Home Purchase Loan" && app[13] === "Indore Branch", `customer: PAN, DOB, father, marital status, dependants, product, branch (${app.slice(7).join(" | ")})`);
  const rows = sql(`select (select count(*) from customer_addresses where customer_id = c.id), (select net_monthly_income from customer_employments where customer_id = c.id and is_current), (select count(*) from customer_liabilities where customer_id = c.id and source = 'declared'),
                           (select count(*) from application_applicants where application_id = a.id), a.application_form->>'ref1_name', a.application_form->>'bank_ifsc', a.application_form->>'docs_pending_note'
                    from applications a join customers c on c.id = a.customer_id where c.first_name = '${FIRST}'`).split("\t");
  say(rows[0] === "1" && Number(rows[1]) === 95000 && rows[2] === "2" && rows[3] === "2", `address, income, 2 declared loans and primary + co-applicant rows are written (${rows.slice(0, 4).join(" | ")})`);
  say(rows[4] === "Rakesh Verma" && rows[5] === "HDFC0001234" && rows[6] === "Form 16", "references, bank and office-use answers are kept on the saved form");
  say(sql(`select count(*) from leads where first_name = '${FIRST}'`) === "1", "exactly one lead was created");
  const docs = sql(`select dt.code, d.customer_id = a.customer_id, d.status, d.file_name from documents d join document_links l on l.document_id = d.id join applications a on a.id = l.application_id join document_types dt on dt.id = d.document_type_id join customers c on c.id = a.customer_id where c.first_name = '${FIRST}' order by dt.code`).split("\n").map((r) => r.replace(/\r$/, "").split("\t"));
  say(docs.length === 2 && docs[0][0] === "PAN_CARD" && docs[1][0] === "PHOTOGRAPH" && docs.every((d) => d[1] === "t" && d[2] === "uploaded"), `the files are recorded on the application and its customer, as PAN card and photograph (${docs.map((d) => d.join("/")).join(" ; ")})`);

  // ── ZIP, WhatsApp, Gmail ──
  const checkZip = (path, label) => {
    const out = execFileSync("python", ["-c", "import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); print('TEST', z.testzip()); print('\\n'.join(z.namelist())); print('HTML', z.read([n for n in z.namelist() if n.endswith('.html')][0]).decode('utf8')[:4000].count(sys.argv[2]))", path, FULL], { encoding: "utf8" }).replace(/\r/g, "");
    return out;
  };
  const dl = pg.waitForEvent("download");
  await pg.getByRole("button", { name: "Download ZIP" }).click();
  const zipFile = await dl;
  const zipPath = "F:/borofirst-scratchpad/screenshots/" + zipFile.suggestedFilename();
  await zipFile.saveAs(zipPath);
  const z1 = checkZip(zipPath);
  say(/^BOROFIRST-BF-APP-\d+\.zip$/.test(zipFile.suggestedFilename()), `Download ZIP saves a file called ${zipFile.suggestedFilename()}`);
  say(/TEST None/.test(z1) && /Loan-Application-Form-BF-APP-\d+\.html/.test(z1) && /Documents\/PAN Card - pan-card\.pdf/.test(z1) && /Documents\/Passport-size Photograph - photo\.png/.test(z1) && /HTML [1-9]/.test(z1), `the ZIP is valid and holds the form and both documents (${z1.split("\n").filter((l) => /\.(html|pdf|png)$/.test(l)).join(" ; ")})`);
  await pg.context().route(/https:\/\/(wa\.me|mail\.google\.com)\/.*/, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<html><body>stub</body></html>" }));
  for (const [btn, host, must] of [["Share on WhatsApp", "wa.me", /text=BOROFIRST/], ["Share by Gmail", "mail.google.com", /view=cm.*su=BOROFIRST/]]) {
    const before = shareUploads.length;
    const popup = pg.waitForEvent("popup");
    await pg.getByRole("button", { name: btn }).click();
    const pop = await popup;
    await pg.waitForTimeout(500);
    say(shareUploads.length === before + 1, `${btn}: the ZIP is stored privately for the link`);
    await pop.waitForURL((x) => x.href.includes(host), { timeout: 20000 }).catch(() => {});
    const u = pop.url();
    const msg = decodeURIComponent(u);
    say(u.includes(host) && must.test(u) && /Download the ZIP/.test(msg) && /object\/sign\/shares\/zipfile\.zip\?token=QATOKEN123/.test(msg) && /works for 7 days/.test(msg), `${btn}: ${host} opens with the message and the ZIP's download link in it`);
    say(!/ABCDE|123412341234|123456789012/.test(msg), `${btn}: no PAN, Aadhaar or bank numbers in the message`);
    await pop.close().catch(() => {});
    await pg.waitForTimeout(400);
  }

  // Open the application → the Applications drawer, then the saved form
  await pg.getByRole("button", { name: "Open the application" }).click(); await pg.waitForTimeout(3000);
  t = await body(pg);
  say(new URL(pg.url()).pathname === "/applications" && !new URL(pg.url()).search && t.includes(FIRST), "'Open the application' lands on Loan Applications with that file open");
  say(/Loan application form/i.test(t) && /View or print the form/.test(t), "the application window has a 'Loan application form' section");
  await pg.getByText("View or print the form").click(); await pg.waitForTimeout(1500);
  t = await body(pg);
  say(/1\. Personal details/.test(t) && /Ramesh Applicant/.test(t) && /Acme Pvt Ltd/.test(t) && /Co-applicant/.test(t) && /9\. Applicant/.test(t), "the saved form opens with all sections");
  say(/•••• •••• 1234/.test(t) && !/123456789012/.test(t), "the saved form shows Aadhaar and the account number masked");
  await pg.screenshot({ path: SHOTS + "laf-12-saved.png" });
  say(await pg.getByRole("dialog").getByTestId("application-share").count() === 1, "the saved form window has the same Download ZIP / WhatsApp / Gmail buttons");
  const dl3 = pg.waitForEvent("download");
  await pg.getByRole("dialog").getByRole("button", { name: "Download ZIP" }).click();
  const z3 = await dl3; await z3.saveAs("F:/borofirst-scratchpad/screenshots/saved-" + z3.suggestedFilename());
  const l3 = checkZip("F:/borofirst-scratchpad/screenshots/saved-" + z3.suggestedFilename());
  say(/TEST None/.test(l3) && /Documents\/PAN Card - pan-card\.pdf/.test(l3) && /Documents\/Passport-size Photograph - photo\.png/.test(l3), "from the saved form, the ZIP is built from the stored documents too");
  const popupP = pg.waitForEvent("popup");
  await pg.getByRole("button", { name: "Print" }).click();
  const pop = await popupP;
  await pop.waitForLoadState();
  const pt = (await pop.locator("body").innerText()).replace(/\s+/g, " ");
  say(/LOAN APPLICATION FORM/.test(pt) && /1\. Personal details/.test(pt) && /FOR BOROFIRST/i.test(pt) && /☑ Male/.test(pt) && /☐ Female/.test(pt) && /Ramesh Applicant/.test(pt), "Print opens the form laid out like the paper form, with ticked boxes");
  await pop.screenshot({ path: SHOTS + "laf-13-print.png", fullPage: false }).catch(() => {});
  await pop.close().catch(() => {});
  await pg.keyboard.press("Escape"); await pg.waitForTimeout(500); await pg.keyboard.press("Escape");

  // ── the same button on the New Application screen ──
  await go("/login/new-application", 3500);
  const b2 = pg.getByRole("button", { name: /New application/i }).first();
  say(await b2.count() > 0, "the New Application screen has a 'New application' button");
  await b2.click(); await pg.waitForTimeout(1500);
  say(new URL(pg.url()).pathname === "/applications/new" && /Step 1 of 10/.test(await body(pg)), "…and it opens the same full page");
  await pg.getByRole("button", { name: "Cancel" }).click(); await pg.waitForTimeout(800);
  say(new URL(pg.url()).pathname === "/applications", "Cancel goes back to the applications list");
} catch (e) {
  say(false, String(e.message).split("\n").slice(0, 3).join(" "));
} finally {
  try {
    sql(`update applications set deleted_at = now() where customer_id in (select id from customers where first_name in ('${FIRST}', '${CO}'));
         update customers set deleted_at = now() where first_name in ('${FIRST}', '${CO}');
         update leads set deleted_at = now() where first_name = '${FIRST}';`);
  } catch (e) { console.log("cleanup:", e.message.slice(0, 200)); }
  await browser.close(); stopServer();
}
const bad = results.filter((r) => !r).length;
console.log(`\n${results.length - bad} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
