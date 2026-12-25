# Borofirst — review of the client's documents

**Written for:** the Borofirst management team and the person who owns these requirements on the client side.
**Purpose:** the documents supplied to the development team contradict each other in places that change how the software must behave. This lists each conflict, the documents involved, what the software currently assumes, and the decision needed. It also lists plain errors, and the information that was never supplied.

**Documents reviewed (all of them):** 8 PDFs (partner onboarding workflow, NSM/RSM and BSM application forms, channel-partner SOP, lead workflow, branch-employee recruitment, employee form, dashboard sidebar); 30 Word files (Phases 2–21, Master Setup, Department Structure Manual, three roadmaps, two "Borofirst required information" bundles, Product Specification v2.0).

> How to read the **Software assumes** lines: where the documents disagree, development had to pick one reading to keep working. None of those picks is final — each needs the client's decision.

---

## A. Decisions needed (they change the software)

### 1. Are NSM / ZSM / RSM / BSM employees or commission partners?

| Source | What it says |
|---|---|
| Department Structure Manual, Phase 11 (promotion matrix), Enterprise Org v3.0 | They are **salaried employees** in the Sales Department: National Sales Head → NSM → ZSM → RSM → BSM → ASM → Branch Sales Manager → Team Leader → … |
| PDF "Branch Team Partner Registration & Onboarding Workflow", "NSM/RSM Partner Application Form", sidebar PDF ("Branch Team Partners") | They are **external partners** who apply, pay an optional fee, sign an agreement and earn a revenue share. |
| PDF "Branch Employee Recruitment" | They are "NSM Partner / RSM Partner / BSM Partner" who **hire** the branch's RM, telecaller and field staff, under Head Office. |
| Spec v2.0 §4 | "BSM / **Branch Partner**" — a partner — but ZSM, RSM, NSM shown as ordinary reporting roles. |

One person cannot be both a salaried employee under HR and an independent partner under a revenue-share agreement; payroll, TDS, the agreement and the legal relationship are different.
**Software assumes:** they are partners during onboarding, then take a seat in the sales hierarchy after activation (so both screens work). **Decision needed:** which model is correct, per level.

### 2. "BSM" is used for two different roles
- Department Manual, Phase 3, Phase 11, v3.0, v4.0: **BSM = Business Sales Manager**, a level *above* Area Sales Manager and Branch Sales Manager (RSM → **BSM** → ASM → Branch SM).
- PDF "BSM Partner Application Form" is titled *"Branch Sales Manager Partner"*; the channel-partner SOP says *"BSM — Branch Sales Manager"*; the sidebar says *"BSM Partners (Branch Sales Manager)"*; the Spec says *"BSM / Branch Partner"*, and merges *"ASM / Branch Sales Manager"* into one role.
- Phase 3 and v4.0 also list a separate **"Branch Manager"** designation.

So BSM is the branch head in the workflows, but a regional cluster head in the org charts, and "Branch Manager", "Branch Sales Manager" and "BrSM" are all in use.
**This already caused a real bug:** the database holds a role `bsm` ("Business Sales Manager") that nobody uses and a role `branch_manager` ("Branch Sales Manager") that every branch head uses. Partner-review routing sent channel-partner applications to `bsm`, so no branch head could see them. It was fixed by treating the two as one (migration 0083).
**Decision needed:** one name and one meaning for the branch-head role, and whether a separate Business Sales Manager level exists above Area.

### 3. ZSM is missing from the partner process
- ZSM exists in the org charts and as "ZSM Partners" in the sidebar PDF.
- There is **no ZSM application form** (PDF 1 is "NSM / RSM", PDF 3 is "Branch Sales Manager"), **no ZSM in the approval hierarchy** (BSM → RSM → NSM; RSM → NSM), and **no ZSM revenue share** (Spec §25: "ZSM … has no default share").
- The org docs say RSM reports to **ZSM**; the PDFs send RSM applications to **NSM**, skipping ZSM.
**Software assumes:** a ZSM partner is reviewed by the NSM, and the RSM → NSM route is kept as the PDFs say. **Decision needed:** who reviews a ZSM; whether RSM goes through ZSM; whether ZSM earns revenue share.

### 4. Four different sales-hierarchy shapes

| Document | Chain |
|---|---|
| Dept Manual / v3.0 | NSH → NSM → ZSM → RSM → BSM → ASM → Branch SM → TL → SRM → RM → Sales Exec → Field Exec → Telecaller (13 levels) |
| "National Sales & Partner Structure" chart | MD → CEO → COO → NBH → NSH → **ZSM** (North / South / East) → RSM → BSM → … — **no NSM drawn**, and only **three zones: West / Central missing** (Borofirst is based in Indore, Madhya Pradesh) |
| v4.0 roadmap | National → Zone → Region → **Area → Branch** → Team → Executive — no BSM level |
| Spec v2.0 / PDFs | MD & CEO → NSM → ZSM → RSM → BSM → branch employees (RM, telecaller, field staff) — no ASM, TL, SRM |

Also: in the same Sales Org file, BSM "manages Area Sales Managers, Branch Sales Managers, Team Leaders (depending on structure)" while ASM manages Branch Sales Managers — so who manages a Branch Sales Manager? RSM and ASM are both said to "recruit Branch Sales Managers". The vertical chart lists Sales Officer, Field Sales Executive, Loan Officer, Business Development Executive and Telecaller as a single reporting chain; the reporting table says Sales Executive → RM and Telecaller → Team Leader. Sales Officer, Loan Officer and BDE appear nowhere else (not in Phase 3's designation list or the promotion matrix).
**Decision needed:** the one approved hierarchy, including the zones (is there a West / Central zone?).

### 5. The top of the company is described three ways, and "Head Office" is never defined
- Sales Org file: MD → CEO → COO → **National Business Head** → NSH …
- Executive Management file: Board → MD → CEO → COO → {CFO, CTO, Head-Credit, Head-Sales, …} but the text says CFO **reports to the MD** while the chart puts CFO under COO; "Departments under COO" lists Sales, Credit, Operations, Banking, Legal, Technical, Customer Success — **not** Finance, HR, Compliance, IT or **Partner**, so the Partner department has no executive owner.
- Enterprise Org v3.0: COO's chart shows Sales, Credit, Operations, Finance, HR & Admin, IT, Compliance (no Banking, Legal, Technical, Customer Success).
- Spec §4 has no COO, National Business Head or National Sales Head in the hierarchy (COO appears only as an escalation target); "MD & CEO" is one role.
- Every workflow says "**Head Office** approves" (partner appointment, hiring, salary). Nowhere is Head Office defined: the MD? the CEO? Head – HR? The Executive Approval Matrix has no row for partner appointment, and says "Employee Recruitment — Head – HR" while the recruitment PDF says Head Office authorises the position **and its budget**. The recruitment PDF's top node is "**Head Office / Super Admin**" — a business authority and a software account are treated as one.
**Software assumes:** Head Office = holders of the *approve onboarding* / *approve hiring* permission (MD, CEO); Super Admin can also act. **Decision needed:** name the approving role(s) for partner appointment, hiring, salary and agreements, and say whether a software Super Admin may substitute.

### 6. The credit approval matrix is shifted by one level
Same amounts, different approvers:

| Loan amount | Phase 5 | "Credit Manager Version" (Required information 2) |
|---|---|---|
| up to ₹25 L | Credit Manager | Credit Executive |
| ₹25–75 L | Senior Credit Manager | Credit Manager |
| ₹75 L–₹2 Cr | Head – Credit | Senior Credit Manager |
| above ₹2 Cr | Credit Committee / Management | Head Credit / **Bank** Credit Committee |

Also: **₹25 lakh appears in two bands** in both versions (boundary undefined); a *Bank* Credit Committee is the **lender's** body, not Borofirst's; Credit Analyst, Assistant Credit Manager and Senior Credit Analyst have no authority at all.
**Decision needed:** one matrix, with the boundary rule ("up to and including" / "above").

### 7. Commission is calculated on two different bases, and the invoice step has three orders
- **% of loan amount:** Phase 10 (Home Loan 0.35%, LAP 0.75%, Business Loan 2.00%) and the commission programme in "Required information 2" ("Percentage of Loan Amount").
- **% of eligible revenue actually received:** channel-partner SOP ("₹20,000 eligible revenue × 20% = ₹4,000"), branch-partner workflow ("eligible revenue definition"), Spec §25 (revenue pool 12.5 / 12.5 / 25 / 50).
- These give very different payouts and need different data (disbursed amount vs lender payout received). The Spec's hierarchy pool is a share of revenue, the Phase 10 partner rate is a % of loan — can both apply to one loan?
- Invoice order — Phase 10 workflow: *disbursed → bank confirms → **invoice raised** → payout received*; Phase 10 commission workflow: *disbursed → **payout confirmed** → invoice **verification***; Finance department list: *track payout → verify commission → **raise invoice** → receive payment*; Lead-workflow PDF step 17: *"receive invoice from bank and lender, and create invoice of Borofirst"* (a DSA raises an invoice **to** the lender, not receives one).
- No TDS rate, no GST rate, no minimum threshold is given anywhere (only "example ₹5,000" in the spec). Phase 10's rates are labelled "Example".
**Decision needed:** the base for partner commission and for the hierarchy pool, whether they stack, the invoice sequence, and the TDS / GST rules (ask the company's CA).

### 8. Where Credit sits, and who chooses the lender
- Dept Manual, Credit-Manager framework, Phase 14: **Sales → Credit → Operations → Banking** (Credit decides before login).
- Approval Flow in the v2.0 roadmap: Sales Exec → Team Leader → Branch Manager → **Operations Manager → Credit Manager** → Bank Login Team (Operations before Credit).
- Lead-workflow PDF: there is **no Credit Department step at all** — the "Login Management RM" does income assessment, lender fit and eligibility before login.
- **Lender selection:** Credit ("recommend the most suitable lender": Dept Manual, Head-Credit workflow "Bank Selection → Approve Login") **or** the Banking Desk (Phase 7 workflow: "Lender Selection" after Operations, and "Auto lender recommendation").
- Phase 7 lists *Credit Review, Legal Review, Technical Review, Credit Approval* after "Portal Login", and the table assigns them to **lender** teams — but Borofirst's own Legal and Technical departments (Phases 8, 9) also verify the property. The documents never say whether both happen (an internal check *and* the lender's) or only one. "Credit Review" is used for both Borofirst's Credit Department and the lender's.
**Software assumes:** Credit assesses and recommends, Banking submits, lender-side stages are recorded as the bank's status. **Decision needed:** the single flow, and the owner of lender selection.

### 9. The Banking Department has three structures
Dept Manual: Head → Banking Manager → Banking Executive (3). Enterprise v3.0: Head → National Banking Manager → Regional Banking Manager → Bank Relationship Manager → Banking Executive (5). Phase 7: Head → National BM → Regional BM → Banking Manager → Senior Banking Executive → Banking Executive → Lender Relationship Executive (7), but responsibilities are written for only 5 of those 7 (none for Senior Banking Executive or Lender Relationship Executive). Spec: Head, Banking Manager, Branch Banking Executive, Lender RM Coordinator, Disbursement Coordinator.

### 10. Five lead-status lists, three risk scales
- Lead statuses: Phase 4 (13: New … Closed — **the software uses this**); v4.0 (7: New → Assigned → Contacted → Interested → **Login → Sanction → Disbursed**); Credit-Manager framework (7: … → Assigned to Credit); channel-partner SOP section 4 table and section 7 lifecycle (two more, differing from each other: "Submitted to Lender" vs "Application Submitted"). Several of them mix lead states with loan-application stages (Login, Sanction, Disbursed).
- Risk grade: Phase 5 and the Credit-Manager framework **A–E** (software uses this); v4.0 Step 30 **A–D**; the same Credit-Manager checklist also has **Low / Medium / High / Reject**. Grades are never defined numerically.
- Partner-onboarding statuses: PDF2 section 4 table, PDF2 step 3 payment list (Not Due, Pending, Payment Initiated, Paid, Failed, Refund Pending, Refunded, Waived vs Payment Pending / Payment Verified / Not Applicable) and PDF5 section 7 (Draft → … → Active) are three vocabularies for one process.

### 11. Turnaround times conflict

| Step | Phase 7 (lender) | Phase 8/9 (Borofirst) | Phase 14 (LOS) |
|---|---|---|---|
| Legal | 2–7 working days | Opinion 2–5 + clearance 1 | 3 |
| Technical | 2–5 | Visit 1–2 + report 48 h + review 1 | 3 |
| Credit | Decision 2–5 | — | 1 |

Without saying whose clock each belongs to, no SLA can be configured correctly.

### 12. Partner categories — five lists
Dept Manual (9), Phase 3 (8), Phase 12 (organised into groups, adds POSP / insurance agencies, **drops Connector and Strategic Partner**, yet uses "Connector" in its own product-mapping example), v3.0 (17 incl. Strategic, Advocate, Architect, Engineer, Insurance Advisor), "Required information 2" (9 groups). **"Property Dealer" vs "Property Consultant"** are both used, sometimes in the same document under different categories (Referral Partner *and* Property Dealer / Broker). CA / CS / CMA are a category in the Manual, referral partners in Required-info-2, "professional partners" in Phase 12. Partner *levels* (Bronze → Diamond) are defined as "Platinum = Strategic Partner, Diamond = National Partner", which are *categories*, not performance levels, and no criteria are given for any level.

### 13. Departments: 12, 13, 14, or 25+
Dept Manual says "12 core departments" (two are "Recommended Addition"); Phase 3 lists 14 (adds Marketing and Administration, which have no structure anywhere); v4.0 lists 13 (no Partner; "Customer Support" instead of "Customer Success"); v2.0 adds Telecalling; Credit framework adds "Lead Management" and "Disbursement" departments; the closing scope says "**25+ departments and user roles**" (departments and roles counted together). **Payroll Executive** is in HR (Manual, Phase 11) *and* in Finance (Phase 10). Finance, HR, Customer Success and IT have no head in the Manual's charts although the executive file defines Head – HR, Head – Customer Success and a CTO/CFO.

### 14. Hiring: who recruits, who interviews
Recruitment PDF: step 06 "BSM sources candidates, creates candidate records"; the stage-5 heading says "candidate registration and recruitment by **head office hiring team**". Interviews: "Screening & Interview by Head Office (HR and Hiring Manager)" vs matrix "BSM may first interview; RSM reviews / first interview". Phase 11: Technical interview → Department Head → Management Approval, with no RSM / NSM stage at all.
**Software assumes:** BSM registers candidates; HR screens and interviews; RSM → NSM → Head Office approve the selection and compensation. **Decision needed:** confirm.

### 15. Roadmaps cannot all be right
Four roadmaps use the same phase numbers for different things: **Phase 3** = Master Setup (phase file, v3.0) / CRM & Lead (Portal roadmap) / Partner Management (v4.0); **Phase 4** = Lead & CRM / Partner Program / LOS / Employee Management; **Phase 7** = Banking / Customer Journey / Document Management / CRM. Version numbers are not in order (2.0, 3.0, 4.0 and an unnumbered one), and the file named *"DSA Portal Roadmap Phase 1 to 3"* contains the **Version 4.0 50-step roadmap**, not Phases 1–3.

---

## B. Plain errors and typing mistakes

| # | Where | Error |
|---|---|---|
| 1 | File "Executive Management Organization Structure.docx", "Enterprise Loan Management System (BLMS) – Copy.docx" and "File 1" (+ its copy) | All four contain the **same Portal Roadmap**, not what their names say. The real executive structure is buried inside "Borofirst required information". |
| 2 | "Required information 2", first line | Header reads "**OROFIRST** SERVICES PRIVATE LIMITED" (the B is missing). |
| 3 | PDF "Branch Team Partner Workflow" (workflow summary) and PDF "Lead Workflow" step 7 | **"civil check"** written for **CIBIL** check; the lead PDF also says "collect fees for **Civil** from customer" — no fee amount or policy is defined. |
| 4 | Lead Workflow | Two steps are numbered **7**, and they are out of order (5, 7, 6, 7); step 17 reads "Receiving Invoice and **summit**" and "Receive **in voice**"; step 11 mentions "**RC U**" (undefined); "Lead **Management** RM", "**Login Management** RM" and "**Pay out Handling Team**" are roles that exist in no org chart. |
| 5 | Employee Application Form | Two sections are both lettered **J** (Banking Details, and Candidate Declaration). |
| 6 | Channel-partner SOP | A raw formula leaked into the printed page: `\[ \text{Commission}=\text{Eligible Revenue}\times\frac{\text{Approved Rate}}{100} \]`. |
| 7 | Branch Team Partner Workflow | "Application Form provided separately **you**" / "provided separately **by borofirst**"; "Use an appropriate electronic-signature processor physical signed documents" (word missing); "Check criminal and fraud in money"; the sentence "check partnership details, required approval through portal" is pasted into three table cells. |
| 8 | Partner IDs | Examples "BP 001, BP 0002, BP 0003" (3 and 4 digits); registration ID "BPRL/year/001"; employee ID "BE 501" — why 501? |
| 9 | Phase 3 | Dependency flow is circular: *Branch* (which needs a **Branch Manager**, an *employee*) comes before *Employee*. Workflow order (Product → Customer → Partner → Bank) disagrees with the dependency order (Employee → Partner → Customer → Product → Bank). |
| 10 | Phase 3 Master Approval Matrix | Names roles that exist nowhere else: **"Product Admin"**, **"National Partner Head"** (not in the executive structure), "Head – Banking" (elsewhere "Head – Banking Relations"). |
| 11 | Naming drift | "Head – Credit" / "Head – Credit & Risk" / "Head of Credit"; "Head – Banking" / "Head – Banking Relations"; "Head – HR" / "Head – Human Resources" / "HR Manager" at the top of the HR chart; "CRM Manager" and "Customer Relationship Manager" (and CRM also means the software). |
| 12 | Phase 7 vs Phase 3 | Lender Master field lists differ: Phase 3 lacks Lender ID and escalation contacts; Phase 7 lists *Income Criteria* but Phase 3's Credit Masters lists **DPD**, which Phase 7 omits. Phase 3's "HFC Master" and "NBFC Master" have no fields at all. |
| 13 | Phase 6 / Income programs | Banking Surrogate and GST are listed under **both** SEP and SENP in v3.0; Rental Income and Liquid Income appear in one list but not the other; ABB and "Net PAT" are never expanded. |
| 14 | Pasted chat text | Phase documents end with leftover AI-chat text ("next / Excellent. We now move to…", "Yes. Based on your updated requirements, I recommend…") and "**Next Phase**" sections, which should be removed before the documents are treated as specifications. |
| 15 | Phase 11 | Employee Master omits **Aadhaar, address and marital status**, yet the joining checklist demands Aadhaar; "Employee ID" and "Employee Code" are listed as two fields with no explanation; the promotion matrix covers only the sales ladder (no path for Credit, Banking, Operations, Legal, Technical, Finance, HR). |
| 16 | Phase 11 | Responsibilities are written for 5 of the 8 HR roles (none for Assistant HR Manager, HR Operations Executive, Employee Relations Executive); Phase 12 for 5 of 8 partner-department roles. |
| 17 | Employee categories (Required info 2) | **Telecaller** is filed under *Marketing*; Banking Executive under *Operations*; HR, Partner, Compliance and Customer Success are missing; "Senior Sales Executive" appears nowhere else. |
| 18 | Scale statement | "180+ products, 300+ rules, 250+ document types" versus Phase 2's "Home Loan 20 / LAP 18 / Business Loan 20 products". |

---

## C. Information the client has not supplied
The software cannot be finished without these; they are in the in-app **Setup & Readiness** page under "Needs input from Borofirst".

1. **Real commission rates**, the base they apply to, TDS and GST treatment, payout threshold, and the revenue-share for ZSM (if any). Only illustrative examples exist.
2. **Legal text** of the partner agreement, employee agreements, DSA agreement and the 20 joining documents.
3. **Lender data**: the list of lenders, each one's product policies (amount, tenure, FOIR, LTV, CIBIL, age, vintage, rates, fees, TAT), contacts and covered cities. The template files `docs/templates/03_lenders.csv` and `04_lender_products.csv` still hold only an example row or nothing.
4. **Product master**: the actual 58+ products and variants, eligibility rules and required documents.
5. **Partner application fee** — amount, refund and waiver policy (currently OFF by design: "do not invent a fee").
6. **Leave policy** (days per type), **salary structure** templates, **incentive amounts** (the spec's ₹100 / ₹150 / ₹1,000 are examples), **partner level** criteria (Bronze–Diamond), **certification** criteria.
7. **Risk grade definitions** (what makes an A or an E) and per-lender SLA / escalation matrix.
8. **A communications provider** (email / SMS / WhatsApp) — notifications and approval emails are built but cannot be delivered until one is chosen.
9. **A defined "Head Office"** (see A5) and the executive approval rows missing from the matrix (partner appointment, salary, agreement signatory).
10. The **West / Central zone** (and any others) missing from the sales chart.

---

## D. What is consistent (checked)
- The hierarchy revenue split adds up: 12.5 % + 12.5 % + 25 % + 50 % = 100 %, and the worked example (₹1,00,000 gross, ₹20,000 shared expense → ₹10,000 / ₹10,000 / ₹20,000 / ₹40,000 net = ₹80,000) is arithmetically correct.
- The payout approval matrix is identical in Phase 10 and the Spec, except that the Spec resolves Phase 10's ambiguous "MD / CFO" to "CFO + MD / management".
- Phase 4's lead statuses and Phase 5's A–E risk grades are used by the software as written.

## E. Suggested next step
Hold one 90-minute review with the client's decision-maker and walk through section A in order (1 → 8 matter most; 2, 3 and 5 unblock partner onboarding and hiring). Record each answer in the table below, and the software will be aligned to it.

| # | Decision | Client's answer | Date |
|---|---|---|---|
| 1 | NSM/ZSM/RSM/BSM — employees or partners (per level) | | |
| 2 | One name and meaning for the branch-head role | | |
| 3 | ZSM: reviewer, route, revenue share | | |
| 4 | The approved hierarchy and zones | | |
| 5 | Who is "Head Office" for each approval | | |
| 6 | One credit approval matrix and its boundary rule | | |
| 7 | Commission base, invoice order, TDS / GST | | |
| 8 | Flow order; who selects the lender; internal vs lender-side reviews | | |
