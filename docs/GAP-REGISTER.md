# Gap register — the client's sidebar vs what the software does today

**Method.** The client's "Dashboard sidebar structure" PDF lists every screen the portal should have (about 130 items in 10 groups). Each item below is compared with the menu the software actually has (`src/permissions/navigation.ts`). 

**Status** — ✅ built and working · 🟡 partly built (what exists is named) · ❌ not built.
**Data?** — whether the database already has tables for it (so the screen is front-end work only) or not.
Dates: reviewed 5 December 2026; **updated 8 December 2026**. First updated 7 December after the remaining screens, the product catalogue and bank invoicing were built.

## Position after 8 December 2026

The items found missing in the 8 December re-check of the 8 PDFs have been built: Operations Management (11), the 16 other sidebar items, legal and valuation desks, PD / FI / RCU, lead hand-over, customer fees, login method, partner referral review, branch mapping for channel partners, payout reference, partner commission questions, manager performance figures, staff reports, employee incentive payouts, the extra application-form fields, agreement document, fee refunds, branch/territory change approval, vendor bills, GST summary and challans, and Tally export.

### Still not possible, or limited
| Item | Why |
|---|---|
| Email, SMS, WhatsApp messages (including disbursement confirmation and invoice mails) | No provider chosen |
| Mobile OTP verification | Needs an SMS provider |
| E-signature | Needs a provider; today the partner types their name |
| CIBIL pull | No bureau connection; scores are typed in |
| GST return filing | The screen prepares figures; an accountant files |
| Tally | One-way XML export, not yet tried inside Tally |
| Agreement wording | Working draft; legal adviser to supply |
| Mobile apps and other items in the Word phase documents | Not re-checked |

---

## Summary (7 December 2026)
Screens added on 7 December. "Built" means you can see, add and update records and it is saved in the database. It does **not** mean an outside service is connected.

### Added on 7 December
| Group | Screens |
|---|---|
| Lead Management | Referral Management, Follow-ups & CRM |
| Login Management | Overview, Product-wise Login, File Management, RM Login Desk, New Application, Application Preparation, Queries & Rework, Register & Reports |
| Customer Management | Overview, Registration, Lead & Referral History, Communication, Assignment |
| Customer Portfolio | Overview, All Customers, Service & Complaints, Follow-ups, Cross-Selling, Referral Programme, Top-Up & Repeat, Insurance & Renewals, Feedback, Relationship History, Reports |
| Banks & Lenders | Location Master, Cross Selling Products, Mail Confirmation, Bank Legal Documents |
| Channel Partners | Relationship, Performance, Agreements, Support |
| Our Team | Team Allocation |
| Human Resources | Attendance, Leave, Payroll, Performance, Training, Documents, Department Structure, Grievances, Exit, Reports, Approvals |
| Financial Management | Expense, Bank & Cash, Branch Financials, Claims, Receivables & Payables, **Invoices to Banks** |
| Administration | Notifications & Templates, Backup & Data, Integrations |

**Product Master** now browses by category (14 categories, 158 products importable), with a full page per product (conditions, documents, banks and rates, commission, process) and a six-step add form. The lead form shows which banks fit.

### Still limited — a screen exists, the capability does not
| Area | What is missing |
|---|---|
| Notifications & Templates, Mail Confirmation, Customer Communication | Nothing is sent or received by email / SMS / WhatsApp; these screens record it |
| Integrations & API | A register of services only; no provider is connected |
| Backup & Data | Manual CSV download; automatic backups depend on the Supabase plan |
| Bank Legal Documents | Records the document and a link; no file upload on this screen |
| Payroll | Monthly payslips from the salary structure; no statutory returns, no bank payment file |
| Attendance | Entered by hand; no punch machine or geo-fencing |
| Product criteria, commission rates | The screens are ready; **the client has not supplied the figures** |
| Accounting / Tally (Plan 03) | Not started — awaiting the client's choice |
| GST details | GSTIN, SAC code, invoice format and e-invoicing to be confirmed by the accountant |

---

## Beyond the sidebar — gaps found while testing
| # | Gap | Impact | Fix |
|---|---|---|---|
| 1 | **Banking actions** had no buttons, and all three banking pages crashed as soon as a file appeared (they read a column the database never returned) | Files could not be sent to a bank | **Fixed in this release.** Lender receipts are now recorded from Invoices to Banks |
| 2 | **No maker-checker on masters.** The client's Master Approval Matrix says Bank Master is *created by Banking Team, approved by Head – Banking* (and similar for every master). Today anyone with write access saves directly | Unreviewed changes to lender policies and products | Approval step per master (design needed) |
| 3 | Lender **income criteria** column was missing — added in migration 0084 | Policy matching cannot use income | Applied to live 7 Dec |
| 4 | Employee **salary bank account** had no table — added in 0084 | Payroll has no payee data | Applied to live 7 Dec |
| 5 | Activation did not copy the candidate's form into the employee record — fixed in 0084 | HR re-typed everything | Applied to live 7 Dec |
| 6 | Only **Madhya Pradesh** has districts and cities | A branch or lender location outside MP cannot be completed | Add them in Location Master, or import the national list |
| 7 | Agreement and offer **legal text** is placeholder | Cannot go live with partners / employees | Legal to supply |
| 8 | **No outbound email / SMS / WhatsApp** | Approval emails, review requests, reminders are queued but not delivered | Choose and connect a provider |
| 9 | **E-sign** of agreements, offer letters and the 20 joining documents | Signatures are typed-name only | Choose an e-sign provider |
| 10 | **Mobile apps** (customer, partner, employee) and geo-fenced attendance | Only a web wrapper exists | Later phase |
| 11 | Only **admin-created roles** exist on live (owner's instruction, 7 Dec) | Customer sign-up and partner registration need roles with the codes `customer` and `partner_applicant`; partner / hiring reviews look for `nsm`, `zsm`, `rsm`, `branch_manager` | Admin creates them, or approve adding just those |

## Suggested next steps
1. Client to supply product criteria, bank rates and commission rates.
2. Accountant to confirm GSTIN, SAC code, invoice format and whether e-invoicing applies.
3. Choose an email / SMS / WhatsApp provider and an e-sign provider.
4. Tally export and matching (Plan 03).
5. Maker-checker on masters (gap 2 above).
