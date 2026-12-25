# Borofirst — onboarding guide

Website: https://borofirst.aflix.co.in · Updated 8 December 2026

Super Admin can do every staff step below. To split the work, create staff roles in **Roles & Permissions** and add people in **Employees & Users**.

## A. Set up once, before onboarding anyone

| # | Where | Do this |
|---|---|---|
| 1 | Branches & Hierarchy | Check your branches. Every loan file belongs to one. |
| 2 | Employees & Users | Add your staff. Each gets an email invitation. |
| 3 | Bank Master | Add the banks you work with, their contacts and product policies. |
| 4 | Product Master | Press **Import client catalogue**. For each product you sell, fill Conditions, Documents, Banks & rates, Commission, then press **Approve product**. Only approved products can be used. |
| 5 | Product → Commission | Add what the bank pays Borofirst and what you pay partners, then **Approve** each term. Date it on or before the first disbursement. |
| 6 | Invoices to Banks → Billing details | Add GSTIN, PAN, address and the bank account banks should pay into. |
| 7 | Partner Verification & Approval → Application fee settings | Only if you charge partners a joining fee. It is off by default. |

## B. Channel partner onboarding

Stages: Registration → Application → Document verification → Background verification → Partner review → Admin review → Head Office approval → Agreement → Joining → Active.

### B1. The partner does this

1. Opens `/partner/register` (or **Become a Partner** on the home page).
2. Chooses **Channel partner** and a type: CA / Professional, Property dealer, Builder, Financial advisor, Freelancer, Loan consultant, Referral partner, or Other.
3. Enters full name, 10-digit mobile, email, password (8 characters or more), accepts the terms, presses **Create account**.
4. Opens the confirmation email, clicks the link, signs in. They land on **My Application**.
5. Fills the form. Compulsory: name, mobile, email, address, state, city, current occupation, service area, expected leads per month, and both declaration ticks. Also available: experience, references, bank and PAN details, commission preference.
6. Uploads three compulsory documents: **identity proof, address proof, recent photograph**. Optional: PAN, qualification, business proof / GST, cancelled cheque, CIBIL report. PDF or image, up to 15 MB.
7. **Save draft** at any time; **Submit application** when complete. They get a registration number such as BPRL/2026/008.

### B2. Staff do this — menu: Partner Verification & Approval

Open the application. It has four tabs: Action, Application, Verification, Timeline.

1. **Fee** (only if switched on): Action → *Confirm payment received* or *Waive fee*.
2. **Document verification**: Verification tab → for each of the 8 checks choose an outcome, add remarks, **Save**. Enter the score on the CIBIL check. A failed document goes back to the partner.
3. **Background verification**: the same for the 7 checks (identity, work history, references, qualifications, territory, fraud, compliance).
4. **Partner review**: Action tab → write remarks → **Recommend approval** (or reject, ask for clarification, hold, escalate).
5. **Admin review**: check the green ticks → **Forward for approval**.
6. **Head Office approval**: set role, territory, **branch that handles their leads**, **reporting manager** (any staff member), commission terms, agreement version, remarks → **Approve**.
7. **Agreement**: **Issue agreement**. The partner signs on *My Application* by typing their full name exactly. For a paper copy use *Record signed physical copy*.
8. **Joining**: tick all 9 items (agreement, documents, territory, policies, product training, lead procedure, lender escalation, commission, acknowledgements) → **Mark joining complete** → **Activate partner**.
9. The partner gets an ID such as **CP0001**. They must sign out and in once to see the partner menu.

At any stage you can ask for clarification (the partner edits and presses **Re-submit**), put the application on hold, or reject it with a reason.

### B3. After activation

The partner's menu: Dashboard, Partner Onboarding, Submitted Leads, My Commissions, Payout Status, Leads.

1. **Sending a lead:** Leads → **New Lead** → customer name, mobile, source, category and product (banks that fit are shown), amount → tick that the customer agreed → create. They should not collect Aadhaar, PAN or bank statements at this stage.
2. Staff check it in **Partner Referral Review**: Accept, Return for correction, or Duplicate. The partner sees the decision under Submitted Leads.
3. The lead and any loan file made from it stay credited to that partner. A partner sees only their own records.
4. **Paying them,** after the loan is disbursed:
   - Commission Management → **Calculate from disbursements**
   - tick ✓ on each partner entry to approve it
   - **Prepare payouts**
   - Payout Management → ✓ to approve the payout, then ✓ again and enter the bank reference (UTR).
5. A partner who disagrees uses **My Commissions → Question a commission**.

## C. Customer — from enquiry to closure

### C1. Three ways a customer comes in

- **Signs up themselves:** `/apply` (or **Apply Now**) → name, mobile, email, password → confirms by email → signs in → **New Application**, six steps: basic details, product, income, KYC numbers, documents (can be skipped), review → submit.
- **Staff add them:** Leads → **New Lead**.
- **A partner sends them:** see B3.

Each one creates a **lead**.

### C2. What staff do

| # | Where | Do this |
|---|---|---|
| 1 | Leads, Follow-ups & CRM | Call the customer, log the call, set the next follow-up. |
| 2 | Lead → Assign (or Lead Assignment) | Give it to an employee. **Required:** this gives the lead a branch. |
| 2a | Lead Hand-over | The lead RM passes it to the login RM with what is still outstanding. CIBIL & Customer Fees records any fee collected. |
| 3 | Lead → **Convert to Application** | Pick the approved product and preferred bank. A file number such as BF/APP/000001 is created; a customer without a login gets an email invitation. |
| 4 | Loan Applications → open the file → **Next step** | Move to Customer Registered, then Documents Pending. |
| 5 | Eligibility & Documents | Open each document → **Verify**, or **Reject** with a reason. |
| 6 | File → Next step | Move to Documents Received, then Credit Review. |
| 7 | Credit | Open the file, fill the assessment → **Record decision**: Recommend, with conditions, Query, Hold or Decline. |
| 8 | File → Next step | Operations Review → (legal / technical review if the product needs it) → **Login Ready**. |
| 8a | Legal Desk, Valuation Desk | For property loans: scrutiny, opinion and decision; site visit, 12 photographs, valuation and decision. |
| 9 | Eligible Files | **Submit to lender**: bank, self login or banker email, login reference, amount, tenure. |
| 9a | PD, FI & RCU | Record the bank's checks and their results. |
| 10 | Approval Workflow | **Update stage** as the bank progresses; when sanctioned, record amount, tenure, rate, date, validity, reference. |
| 11 | Approval Workflow → **Disbursement** | Record customer acceptance → documentation in progress → documentation complete → disbursement approved → **Record disbursement** with the UTR. |
| 12 | File → Next step | Commission Processed → Customer Handover → Closed. |
| 13 | Invoices to Banks → **New invoice** | Pick bank and month → save → **Approve** → print or save PDF → **Record payment** with TDS. |
| 14 | Commission Management | Pay the partner, if there was one (B3). |

### C3. What the customer sees

Dashboard, New Application, **My Applications** (current stage of their file), **Upload Documents**, KYC Status, **Support**. They see only their own records.

### C4. After the loan

Customer Service & Complaints (answer support requests), Follow-ups & Reminders, Cross-Selling, Top-Up & Repeat Loans, Insurance & Renewals, Customer Feedback, Relationship History.

## D. Not available yet

- **Branch team partners (NSM / ZSM / RSM / BSM)** cannot be activated: no roles with those names exist.
- Only account confirmation and invitation **emails** are sent. No SMS or WhatsApp; other reminders show inside the app.
- The partner **agreement text** is a placeholder; the signature is a typed name.
- Partners have no general support page; they can question a commission.
