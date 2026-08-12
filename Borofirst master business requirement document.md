# BOROFIRST SERVICES PRIVATE LIMITED
## MASTER BUSINESS REQUIREMENT DOCUMENT (MBRD)
### Borofirst Loan Management System (BLMS) — Business Understanding Phase
**Prepared as the single source of truth for the BLMS platform. Source: 29 client documents (Department Structure Manual, Executive Organization Structure, Partner/Employee/Income Program Framework, Credit Operations Framework, Software Development Roadmaps v2.0–v4.0, and Phases 2–21 specification documents).**

> **Scope note:** Per instructions, this is a business-understanding deliverable only. No code was written and no part of the existing application (`/borofirst` React + Convex codebase) was read, referenced, or modified in producing this analysis. Everything below is derived strictly from the client's business documents.

---

## STEP 1 — COMPANY UNDERSTANDING

### What type of company is this?
Borofirst Services Private Limited is a **national Corporate DSA (Direct Selling Agent)** — a loan and financial-products distribution company. It does not lend its own money; it originates, processes, and channels loan/insurance business to partner **Banks, Housing Finance Companies (HFCs), and NBFCs**, earning commission/payout income in return.

### What services does it provide?
- End-to-end loan sourcing, credit pre-assessment, documentation, lender login, and disbursement coordination for retail and business customers.
- Property legal and technical verification for secured loan products.
- Post-disbursement customer service, cross-sell, and renewal.
- Partner (DSA/channel) network management and commission administration.

### What products does it sell?
A **multi-product financial marketplace** spanning 14 product categories (180+ SKUs referenced in the roadmap): Home Loan, Loan Against Property (LAP), Business Loan, Personal Loan, Vehicle Loan, Education Loan, Gold Loan, Professional Loan, Agriculture Loan, Working Capital, Project Finance, Credit Cards, Insurance (Life/Health/General), and Government Schemes (PM Mudra, PMEGP, Stand-Up India, CGTMSE, etc.). Full catalogue is in Step 7.

### What is the complete business model?
Borofirst operates a **fee/commission-based intermediation model**:
1. Acquire customers through its own sales force, digital marketing, and a multi-tier partner network (DSAs, builders, CAs, connectors).
2. Pre-underwrite each case in-house (Credit Department) before submitting to the most suitable lender — mirroring how a bank's own underwriting works, but for lender selection rather than final approval.
3. Coordinate legal and technical due diligence on secured collateral.
4. Push the file through the lender's own approval/sanction/disbursement pipeline.
5. On disbursement, the lender pays Borofirst a commission/payout, out of which Borofirst pays its sourcing partners (DSAs, connectors, builders) and incentivizes its own employees.
6. Retains the customer relationship for cross-sell, top-up, balance-transfer, and insurance renewal business.

### How does the company operate?
Through a **branch-based, hierarchical field sales organization** (National → Zonal → Regional → Business → Area → Branch → Team) supported by centralized functional departments (Credit, Operations, Banking/Lender Relations, Legal, Technical, Finance, HR, IT, Compliance, Customer Success). Every loan file moves through a standardized, auditable, multi-department workflow rather than being handled ad hoc by a single salesperson.

### What are the main business objectives?
- Scale from a regional operation to a **nationwide, multi-branch, multi-state Corporate DSA**.
- Support 100+ lenders, 180+ products, 300+ eligibility rules, 250+ document types, 25+ departments/roles, and 150+ MIS reports on one configuration-driven platform (no code changes for new products/lenders/policies).
- Build a bank-grade, auditable **Credit Policy Engine** as the operational core, rather than a simple lead-capture website.
- Maximize approval/sanction/disbursement conversion, minimize turnaround time (TAT), and maintain portfolio quality and compliance (RBI DSA guidelines, DPDP Act, KYC/AML/PMLA).

---

## STEP 2 — DEPARTMENTS

Borofirst's documents define **12 core departments** (plus 2 recommended additions: IT and Compliance, both of which also appear as standalone departments in later documents), for a working total of roughly **14 functional departments** used consistently across the source material.

| # | Department | Purpose | Key Responsibilities | Daily Work | Input | Output | Receives Work From | Sends Work To |
|---|---|---|---|---|---|---|---|---|
| 1 | **Sales** | Generate business, acquire customers, build channel partnerships | Business development, customer acquisition, builder/corporate tie-ups, DSA development, lead generation, counselling, documentation support | Meet customers, explain products, collect documents, log leads in CRM | Leads (all sources), partner referrals | Application file with preliminary documents | Marketing, Telecalling, Partners, CRM/Lead Mgmt | Credit Department |
| 2 | **Partner** | Develop/manage/grow DSA, referral, and strategic partner network | Partner onboarding, DSA registration, agreements, product training, commission mgmt, performance review | Partner recruitment, KYC verification, agreement execution, partner support | Prospective partner applications | Active, mapped partner accounts submitting leads | National Partner Head strategy | Lead Management (CRM), Finance (commission) |
| 3 | **Credit** | Assess eligibility, evaluate risk, recommend suitable lender | Customer profiling, income assessment, policy matching, risk grading, lender recommendation, credit approval/exception handling | Review files from Sales, run eligibility/FOIR/LTV, bureau checks, raise credit queries | Sales file + documents | Credit-approved, lender-recommended file | Sales | Operations |
| 4 | **Operations** | End-to-end operational processing & documentation | Document verification, file preparation, case tracking, CRM updates, bank coordination, query mgmt | Verify checklist, prepare login file, quality check, track TAT | Credit-approved file | Login-ready file | Credit | Banking Desk, Legal, Technical |
| 5 | **Banking (Lender Relations)** | Manage lender relationships, ensure smooth application processing | Bank/HFC/NBFC relationship mgmt, case login, query handling, sanction follow-up, disbursement coordination | Login to lender portal, RM follow-up, query resolution, sanction/disbursement tracking | Operations-ready file | Sanctioned/disbursed case | Operations, Legal, Technical | Finance, Customer Success |
| 6 | **Legal** | Ensure legal acceptability of secured properties | Title verification, legal opinion, litigation review, mortgage documentation, panel advocate mgmt | Scrutinize property documents, coordinate advocates, issue legal clearance | File requiring secured-loan collateral check | Legal clearance / opinion | Operations | Banking (via Technical) |
| 7 | **Technical** | Assess physical condition & valuation of secured properties | Property inspection, valuation, construction assessment, site verification, panel valuer coordination | Site visits, measurement, photographs, valuation report | Legally-cleared file | Technical clearance / valuation report | Legal | Banking |
| 8 | **Finance** | Financial operations, payouts, accounting, commissions | Accounting, bank reconciliation, partner payouts, employee incentives, GST compliance, invoicing | Verify lender payout, calculate commissions, process payments, ledger entries | Disbursement confirmation | Partner/employee payments, financial MIS | Banking (disbursement) | Partners, Employees (via payroll), Management (MIS) |
| 9 | **HR** | Manage complete employee lifecycle | Recruitment, onboarding, payroll, attendance, leave, training, performance mgmt | Hiring, attendance tracking, payroll processing, training delivery | Manpower requisitions | Onboarded/trained/paid employees | All departments (headcount needs) | Finance (payroll data), all departments (trained staff) |
| 10 | **Customer Success (Customer Care)** | Deliver post-sales service, improve retention | Welcome calls, status updates, complaint handling, renewal/top-up campaigns, cross-selling, feedback | Post-disbursement calls, service requests, complaint resolution | Disbursed customer record | Retained/cross-sold customer, resolved complaints | Banking/Finance (post-disbursement) | Sales (repeat/cross-sell leads) |
| 11 | **IT** *(recommended addition, also a full standalone department in later docs)* | Maintain/secure all technology systems | Portal maintenance, user access mgmt, server monitoring, backup/recovery, API integration support, cybersecurity | System admin, support tickets, integration monitoring | Business technology needs | Available, secure, monitored systems | All departments (issues/requests) | All departments (system access) |
| 12 | **Compliance & Audit** *(recommended addition, also standalone)* | Ensure regulatory compliance & process governance | KYC/AML compliance, internal audits, SOP compliance, regulatory reporting, risk monitoring | Policy review, audits, compliance checks, corrective action tracking | Regulatory requirements, internal SOPs | Audit reports, compliance certifications | All departments (data/process access) | Management, Board |
| 13 | **Marketing** *(named in HR/Program docs as a department with Digital Marketing Manager, Social Media Executive, Telecaller roles)* | Generate top-of-funnel demand | Digital campaigns, social media, telecalling for lead qualification | Campaign execution, lead nurturing | Marketing budget, campaign briefs | Qualified leads | Management | Sales / Lead Management (CRM) |
| 14 | **Disbursement** *(referenced as a distinct functional stage/department in the Credit Operations Framework)* | Manage final documentation and fund release | Sanction acceptance, original document collection, agreement execution, NACH, insurance, final approval | Post-sanction documentation, disbursement approval | Sanctioned case | Disbursed loan | Banking | Finance |

### Department Dependency Diagram (Enterprise Workflow)
```
Lead Generated
      │
      ▼
 Sales Department ──────► Partner Department (parallel lead source)
      │
      ▼
 Credit Department
      │
      ▼
 Operations Department
      │
      ▼
 Banking Department (Lender Relations)
      │
 ┌────┴─────┐
 ▼          ▼
Legal    Technical
 └────┬─────┘
      ▼
 Bank/Lender Approval → Sanction → Disbursement
      │
      ▼
 Finance Department (Payout & Commission)
      │
      ▼
 Customer Success Department (retention, cross-sell)

Cutting across all of the above: HR (staffing), IT (systems), Compliance & Audit (governance), Marketing (demand generation)
```

---

## STEP 3 — ROLES

Roles are drawn from the Executive Management Structure, National Sales & Partner Organization Structure, Department Structure Manual, and Partner/Employee Program documents. Because the client documents describe **authority patterns narratively** (workflow diagrams, "reports to," "responsibilities") rather than a literal Approve/Reject/Assign/View/Edit/Delete matrix per role, the Can Approve/Reject/Assign/View/Edit/Delete columns below are **inferred from the documented approval matrices and workflows** and should be explicitly confirmed with the client (see Step 17).

### Executive / Management Roles

| Role | Purpose | Reports To | Manages | Can Approve | Can Reject | Can Assign | View/Edit/Delete |
|---|---|---|---|---|---|---|---|
| Board of Directors (BOD) | Long-term vision, governance, statutory compliance | — (apex) | MD | Company strategy, annual budget, major expansion/partnerships | Non-compliant strategic proposals | — | View: enterprise-wide MIS. Edit/Delete: N/A |
| Managing Director (MD) | Overall management & profitability | BOD | CEO, CFO | Business expansion, strategic partnerships, annual budget | Non-viable proposals | Executive-level assignments | View: full enterprise. Edit: policy. Delete: N/A |
| Chief Executive Officer (CEO) | Execute strategy, manage verticals | MD | All department heads (via COO/CFO/CTO) | Operational decisions, department targets | Underperforming plans | Cross-department priorities | View: full. Edit: operational policy |
| Chief Operating Officer (COO) | Day-to-day operational execution | CEO | Sales, Credit, Operations, Banking, Legal, Technical, Customer Success | Operational escalations, SOP changes | Non-compliant operations | Departmental workload | View: operational data. Edit: SOPs |
| Chief Financial Officer (CFO) | Finance, accounting, budgeting, taxation, payouts | MD | Finance Manager, Accounts Manager, Payout Manager | High-value partner/employee payouts (>₹1,00,000), budgets, capex | Invalid/duplicate payouts | Finance team tasks | View: all financial data. Edit: financial masters |
| Chief Technology Officer (CTO) | Develop/maintain/secure BLMS platform | MD/CEO | IT Manager, System Admin, dev/mobile teams | Technical architecture, API/security decisions | Non-compliant tech changes | Dev/IT tasks | View/Edit: system configuration |
| Head – Sales | Generate business, achieve sales targets | COO | National Sales Manager and full sales hierarchy | Sales targets, exceptions | Underperforming targets | Regional targets | View: sales pipeline. Edit: sales policy |
| Head – Credit & Risk | Assess creditworthiness, recommend lender | COO | Senior Credit Manager → Credit Executive | Loans up to defined slabs (see Step 7 approval matrix), policy exceptions | High-risk/non-compliant files | Credit case assignment | View/Edit: credit policy & files |
| Head – Operations | File processing, coordination, TAT | COO | Operations Manager → Login Executive | Operational escalations | Incomplete files | Case allocation | View/Edit: operations queue |
| Head – Banking Relations | Lender relationships, application processing | COO | National/Regional Banking Manager → Banking Executive | Lender onboarding, high-value login submissions | Non-viable lender proposals | Case-to-lender routing | View/Edit: lender master |
| Head – Legal | Property legal acceptability | COO | Senior Legal Manager → Panel Advocate | Legal clearance, exceptions | Defective-title properties | Advocate assignment | View/Edit: legal case files |
| Head – Technical | Property valuation & condition | COO | Senior Technical Manager → Panel Valuer | Technical clearance | High-risk properties | Valuer assignment | View/Edit: technical case files |
| Head – HR | Recruitment, onboarding, training, performance, payroll | MD/COO | HR Manager → HR Operations Executive | Senior hiring, promotions, salary revisions, HR policy, disciplinary actions | Non-compliant hires | Recruitment tasks | View/Edit: employee master |
| Head – Compliance | Regulatory/company policy compliance | COO/MD | Compliance Manager → Compliance Executive | Compliance exceptions | Non-compliant processes | Audit assignments | View: all compliance data. Edit: policy |
| Head – Customer Success | Post-sales service & retention strategy | COO | Customer Success Manager → Customer Care Executive | Customer escalations | — | Service ticket routing | View/Edit: customer service data |
| National Partner Head | National partner strategy, alliances, revenue planning | MD/CEO | National Partner Manager → Partner Relationship Manager | Commission policy, corporate alliances | Non-compliant partner onboarding | Partner territory assignment | View/Edit: partner master |

### Sales Hierarchy Roles
National Sales Head → National Sales Manager (NSM) → Zonal Sales Manager (ZSM) → Regional Sales Manager (RSM) → Business Sales Manager (BSM) → Area Sales Manager (ASM) → Branch Sales Manager → Team Leader → Senior Relationship Manager → Relationship Manager → Sales Executive/Sales Officer/Business Development Executive/Field Sales Executive/Loan Officer → Telecaller/Tele Sales Executive.

Each level: **Responsibilities** = manage/mentor the level below, hit assigned targets, escalate exceptions upward. **Reports To** = the level immediately above. **Managed By** = the level immediately above. **Approve** = target allocation, leave (for direct reports, at manager levels). **Reject** = non-compliant leads/files at their tier. **Assign** = leads/customers to the level below. **View** = their team's pipeline/performance. **Edit** = lead/case data within their scope. **Delete** = generally restricted to Admin roles only (to preserve audit trail).

### Partner Hierarchy Roles
National Partner Head → National Partner Manager → Zonal/Regional Partner Manager → State Partner Manager → District Partner Manager → Partner Relationship Manager → Partner Support Executive; and the partner entities themselves: Master DSA → Branch DSA → Corporate Partner → Builder Partner → Channel Partner → Connector → Referral Partner → Property Consultant/Dealer → CA/CS/CMA/Advocate/Architect/Engineer (Professional Partners) → Insurance Advisor/POSP.
Partners can: submit leads/customers, upload documents, view their own case status and commission statements, raise support tickets — but **cannot** approve/reject credit decisions, view other partners' data, or edit master data.

### Departmental Functional Roles (Credit, Operations, Banking, Legal, Technical, Finance)
Each department follows the same pattern (Head → Senior Manager → Manager → Assistant Manager/Senior Analyst → Analyst/Officer/Executive), documented in full in Step 2's table and Phases 5–10. Approve/Reject authority increases with seniority per documented approval matrices (Step 7). Executives execute and escalate; Managers approve within slabs; Heads approve exceptions and high-value cases; Management/Committee approves above defined thresholds.

### HR / Support Roles
HR Manager, Assistant HR Manager, Recruitment Executive, Training Executive, Payroll Executive, HR Operations Executive, Employee Relations Executive — responsible for the employee lifecycle described in Step 11.

### Customer & System Roles
- **Customer** — registers, uploads documents, tracks application, raises service requests. View/Edit only their own data; no approve/reject rights.
- **Super Admin** — full system configuration, user/role/master management across the enterprise. Full CRUD everywhere; the only role with unrestricted delete rights (with audit log).
- **Admin / System Admin / Branch Admin** — administers users, masters, and configuration within their scope (enterprise, system, or branch level respectively).

### Consolidated Role List (as literally named across documents)
Super Admin, Admin, Branch Admin, System Admin, MD, CEO, COO, CFO, CTO, National Business Head, National Sales Head, NSM, ZSM, RSM, BSM, ASM, Branch Sales Manager, Team Leader, Senior Relationship Manager, Relationship Manager, Sales Officer/Executive, Business Development Executive, Field Sales Executive, Loan Officer, Telecaller, National Partner Head, National/Zonal/Regional/State/District Partner Manager, Partner Relationship Manager, Partner Support Executive, Head–Credit & Risk, Senior/Assistant Credit Manager, Senior Credit Analyst, Credit Analyst, Credit Executive, Head–Operations, Operations Manager, Branch Operations Manager, Senior Operations Executive, Operations Executive, Login Executive, Document Verification Executive, Head–Banking Relations, National/Regional Banking Manager, Banking Manager, Senior Banking Executive, Banking Executive, Lender Relationship Executive, Head–Legal, Senior Legal Manager, Legal Manager, Senior/Legal Officer, Panel Advocate Coordinator, Panel Advocate, Head–Technical, Senior Technical Manager, Technical Manager, Senior/Technical Officer, Panel Valuer Coordinator, Approved Panel Valuer, CFO, Finance Manager, Accounts Manager, Payout Manager, Accounts Executive, Commission Executive, Payroll Executive, Head–HR, HR Manager, Assistant HR Manager, Recruitment Executive, Training Executive, HR Operations Executive, Employee Relations Executive, Head–Customer Success, Customer Success Manager, CRM Manager, Customer Relationship Manager/Executive, Customer Support/Care Executive, Head–Compliance, Compliance Manager, Internal Auditor, Compliance Executive, IT Manager, System Administrator, Software Support Engineer, Network & Security Executive, Digital Marketing Manager, Social Media Executive, Customer, Master DSA, Branch DSA, Corporate Partner, Builder Partner, Channel Partner, Connector, Referral Partner, Property Consultant/Dealer, CA/CS/CMA/Advocate/Architect/Engineer, Insurance Advisor/POSP, Bank/Lender RM (external), Bank Officer (external).

---

## STEP 4 — HIERARCHY

### Complete Organizational Hierarchy
```
Board of Directors
        │
Managing Director (MD)
        │
Chief Executive Officer (CEO)
        │
Chief Operating Officer (COO)
        │
 ┌──────┬────────┬─────────┬──────────┬────────────┬───────────┬─────────┬────────────┬───────────────┐
 ▼      ▼        ▼         ▼          ▼            ▼           ▼         ▼            ▼
CFO    CTO   Head-Sales Head-Credit Head-Ops  Head-Banking Head-Legal Head-Technical Head-HR   Head-Compliance
                                                                                            │
                                                                                    Head-Customer Success

(National Partner Head reports at MD/CEO level, parallel to Head-Sales, given the scale of the partner channel)
```

### Sales Reporting Structure
National Sales Head → NSM (4–6 ZSMs) → ZSM (4–8 RSMs) → RSM (4–8 BSMs) → BSM (3–6 ASMs) → ASM (3–8 Branch Sales Managers) → Branch Sales Manager (2–5 Team Leaders) → Team Leader (5–10 Sales Executives) → Sales Executive/RM (100–200 active customer relationships per RM).

### Partner Reporting Structure
National Partner Head → National Partner Manager → Zonal Partner Manager → Regional Partner Manager → State Partner Manager → District Partner Manager → Partner Relationship Manager → (external) Master DSA / Branch DSA / Channel Partner / Corporate Partner / Builder Partner / Connector / Referral Partner.

### Department Hierarchy
Each functional department (Credit, Operations, Banking, Legal, Technical, Finance, HR) follows: **Head → Senior Manager → Manager → Assistant Manager/Senior Analyst-Officer → Analyst/Officer/Executive**, as detailed per-department in Step 2 and Step 3.

### Approval Hierarchy (Master Approval Matrix, consolidated from multiple documents)

| Activity | Final/Escalating Approval Authority |
|---|---|
| Company Strategy | Board of Directors |
| Annual Budget | Board of Directors / MD |
| Business Expansion | MD |
| Department Targets | CEO |
| Sales Targets | Head – Sales |
| Credit Policy Exception | Head – Credit & Risk |
| Credit Decision — Up to ₹25 Lakh | Credit Manager / Credit Executive (per document version) |
| Credit Decision — ₹25–75 Lakh | Senior Credit Manager |
| Credit Decision — ₹75 Lakh–₹2 Crore | Head – Credit / Senior Credit Manager |
| Credit Decision — Above ₹2 Crore | Head Credit / Bank Credit Committee / Management |
| Legal Clearance | Head – Legal |
| Technical Clearance | Head – Technical |
| Bank Login Approval | Head – Operations / Head – Banking |
| Commission Release — Up to ₹25,000 | Finance Manager |
| Commission Release — ₹25,001–₹1,00,000 | CFO |
| Commission Release — Above ₹1,00,000 | MD / CFO |
| Employee Recruitment | Head – HR (senior hiring); Recruitment Executive (routine) |
| Compliance Exception | Head – Compliance |
| Customer Escalation | Head – Customer Success |

---
## STEP 5 — PANELS

The documents describe a **multi-portal architecture**: Customer Portal, Partner Portal, Employee Portal, Admin Portal, plus role-scoped dashboards within each, and a parallel Mobile App suite (Customer, Partner, Employee, Branch Manager, Executive apps). Below are the distinct login panels implied.

### 1. Super Admin / Admin Panel
- **Who logs in:** Super Admin, System Admin, Branch Admin.
- **Features:** User administration (create/edit/disable/unlock/reset password/reset MFA/transfer branch or department/terminate access), Role & Permission management, all Masters (Step-6-style master data), Product/Lender configuration, Workflow Designer, Business Rule Engine, Notification template management, Scheduler & Automation, Backup & Maintenance, Environment management, Report configuration, Audit configuration.
- **Menus:** Users, Roles, Masters, Products, Banks/Lenders, Workflow, Reports, Security, Automation, System Settings.
- **Dashboard widgets:** Active Users/Sessions, API status, Database health, Storage usage, Queue status, Total Customers/Partners/Employees, Active Applications, Today's Revenue, SLA breaches.
- **Actions:** Full CRUD on all masters and configuration; approve configuration changes (maker-checker); rollback configuration.
- **Data access:** Enterprise-wide, unrestricted.

### 2. Executive Management Panel (MD/CEO/COO/CFO/CTO and Department Heads)
- **Who logs in:** MD, CEO, COO, CFO, CTO, all Department Heads.
- **Features:** Executive dashboards (per role — see Step 13), approvals queue, escalation center, strategic reports, forecasting engine.
- **Menus:** Dashboard, Approvals, Reports & MIS, Department Performance, Escalations.
- **Widgets:** Revenue, profit, pipeline, branch/lender/employee/partner performance, SLA breaches, compliance score.
- **Actions:** Approve high-value cases/payouts/exceptions, view all department data, drill into any branch/region.
- **Data access:** Enterprise-wide (role-scoped for department heads to their vertical, full for MD/CEO/COO/CFO).

### 3. Sales / Field Employee Panel
- **Who logs in:** NSM through Telecaller, Relationship Managers, Sales Executives.
- **Features:** CRM/Lead management, lead assignment view, telecalling workspace, follow-up management, document collection, application submission, target dashboard.
- **Menus:** Leads, Customers, Applications, Follow-ups, Targets, Reports.
- **Widgets:** Today's leads, calls pending/completed, conversion rate, pipeline value, target achievement.
- **Actions:** Create/view/edit leads and customers (own or team scope), assign leads (Team Leader+), submit files to Credit.
- **Data access:** Own leads/team leads based on hierarchy level.

### 4. Credit Department Panel
- **Who logs in:** Head–Credit through Credit Executive.
- **Features:** Credit workflow queue, income assessment tools, bureau check integration, FOIR/LTV calculators, lender recommendation engine, risk grading, credit approval/query workflow.
- **Menus:** Files Assigned, Income Assessment, Bureau Check, Lender Matching, Approvals, Queries, Reports.
- **Widgets:** Files pending, approval/rejection ratio, average TAT, risk grade distribution.
- **Actions:** Approve/reject/hold/query credit files (within slab), recommend lenders, raise deviation for management approval.
- **Data access:** Assigned files; managers/heads see team/national data.

### 5. Operations Panel
- **Who logs in:** Head–Operations through Login/Document Verification Executive.
- **Features:** Document verification checklist, file quality check, login preparation, query management, TAT tracking.
- **Menus:** Files Assigned, Checklist, Login Queue, Query Queue, Reports.
- **Widgets:** Files ready, pending documents, today's logins, login success rate, average TAT.
- **Actions:** Verify/reject documents, prepare and submit login-ready files, resolve queries.
- **Data access:** Branch/assigned files; escalations visible to Head–Operations nationally.

### 6. Banking Desk Panel (Lender Relations)
- **Who logs in:** Head–Banking Relations through Banking Executive.
- **Features:** Lender master, login workflow, RM directory, query tracking, sanction/disbursement tracking, lender scorecard.
- **Menus:** Lender Master, Login Queue, Queries, Sanctions, Disbursements, Reports.
- **Widgets:** Cases logged in, queries pending, sanctions received, disbursements pending, lender-wise pipeline.
- **Actions:** Log applications to lender, update case status, resolve lender queries, onboard new lenders (Head–Banking).
- **Data access:** Assigned cases; national view for Head–Banking.

### 7. Legal Department Panel
- **Who logs in:** Head–Legal through Panel Advocate Coordinator (and external Panel Advocates via limited access).
- **Features:** Property document checklist, title verification workflow, legal opinion repository, advocate assignment/tracking, legal risk grading.
- **Menus:** Files Assigned, Document Scrutiny, Advocate Assignment, Legal Opinions, Queries, Reports.
- **Widgets:** Files reviewed, pending queries/opinions, legal TAT, advocate performance.
- **Actions:** Approve/reject legal clearance, assign advocates, raise/resolve queries.
- **Data access:** Assigned property files.

### 8. Technical Department Panel
- **Who logs in:** Head–Technical through Panel Valuer Coordinator (and external Panel Valuers via limited access).
- **Features:** Inspection scheduling, mobile inspection capture, valuation report builder, technical risk grading, valuer performance tracking.
- **Menus:** Cases Assigned, Inspections, Valuation Reports, Queries, Reports.
- **Widgets:** Inspections scheduled, reports pending, average TAT, risk distribution.
- **Actions:** Approve/reject technical clearance, assign valuers, request re-inspection.
- **Data access:** Assigned property files.

### 9. Finance Panel
- **Who logs in:** CFO, Finance Manager, Accounts Manager, Payout Manager, Accounts/Commission/Payroll Executive.
- **Features:** Commission calculation engine, payout approval workflow, accounting entries, GST/TDS management, vendor payments, payroll integration, financial MIS.
- **Menus:** Commissions, Payouts, Accounting, GST/TDS, Vendors, Reports.
- **Widgets:** Daily collections/payouts, pending payments, bank reconciliation status, pending/approved/paid/disputed commission.
- **Actions:** Approve/reject payouts (within authority slab), post accounting entries, generate invoices/statements.
- **Data access:** All financial transactions (CFO); scoped by function for managers/executives.

### 10. HR Panel
- **Who logs in:** Head–HR, HR Manager, Recruitment/Training/Payroll/HR Operations/Employee Relations Executives.
- **Features:** Recruitment pipeline, employee master, attendance & leave management, payroll processing, performance appraisal, training & certification tracking, exit management.
- **Menus:** Recruitment, Employees, Attendance, Leave, Payroll, Performance, Training, Exit.
- **Widgets:** Headcount, new joiners, attrition rate, attendance %, open positions.
- **Actions:** Approve leave/promotions (per authority), process payroll, manage employee records.
- **Data access:** All employee data (Head–HR/HR Manager); own record (employee self-service).

### 11. Customer Success / Support Panel
- **Who logs in:** Head–Customer Success, CRM Manager, Customer Relationship Manager/Executive, Customer Support/Care Executive.
- **Features:** Post-disbursement service workflow, complaint/ticket management, cross-sell recommendation engine, renewal tracking.
- **Menus:** Active Customers, Service Requests, Complaints, Cross-Sell Opportunities, Reports.
- **Widgets:** Pending service requests, complaint status, CSAT/NPS, renewal opportunities.
- **Actions:** Resolve complaints/tickets, log service requests, initiate cross-sell.
- **Data access:** Assigned customers.

### 12. Compliance & Audit Panel
- **Who logs in:** Head–Compliance, Compliance Manager, Internal Auditor, Compliance Executive.
- **Features:** Compliance checklist tracking (KYC/AML), audit scheduling and findings, consent management oversight, policy acknowledgement tracking.
- **Menus:** Audits, Compliance Checklist, Consent Records, Incident Register, Reports.
- **Widgets:** Pending acknowledgements, open audit findings, open security incidents, compliance score.
- **Actions:** Raise/close audit findings, approve compliance exceptions.
- **Data access:** Cross-department (read access for audit purposes), with restricted edit rights.

### 13. IT / System Administration Panel
- **Who logs in:** CTO, IT Manager, System Administrator, Software Support Engineer, Network & Security Executive.
- **Features:** System health monitoring, integration/API monitoring, security configuration, backup management.
- **Menus:** System Health, Integrations, Security, Backups.
- **Widgets:** API health, uptime, failed logins, backup success rate.
- **Actions:** Configure integrations/security, manage backups, respond to incidents.
- **Data access:** System-level (not business data by default).

### 14. Partner Portal / Panel
- **Who logs in:** Master DSA, Branch DSA, Corporate Partner, Builder Partner, Channel Partner, Connector, Referral Partner, Property Consultant, CA/CS/CMA, Insurance Partner.
- **Features:** Customer/lead registration, document upload, case tracking, commission statement, support tickets, training/marketing material, EMI/eligibility/commission calculators.
- **Menus:** Register Customer, My Leads, My Cases, Commissions, Support, Training, Marketing Material.
- **Widgets:** Today's leads, active cases, disbursements, commission earned/pending, rank.
- **Actions:** Submit leads, upload documents, view own case status, raise tickets.
- **Data access:** Own submitted leads/customers/commission only.

### 15. Customer Portal
- **Who logs in:** Customers (individual applicants).
- **Features:** Registration/login, application tracking, document upload, EMI/eligibility calculators, service requests, complaint registration, chat support, notifications.
- **Menus:** My Applications, Documents, Track Status, Service Requests, Support.
- **Widgets:** Active applications, loan status, pending documents, notifications, offers.
- **Actions:** Apply, upload documents, raise service requests/complaints.
- **Data access:** Own profile and applications only.

### 16. Branch Manager Panel (mobile-first, per Phase 18)
- **Who logs in:** Branch Sales Manager / Branch Operations Manager.
- **Features:** Branch revenue/leads/login/sanction/disbursement dashboard, employee attendance, leave/expense approval, lead reassignment, branch escalations.
- **Data access:** Branch-scoped.

### 17. Executive Dashboard App (mobile)
- **Who logs in:** MD, CEO, COO, CFO, National Business Head, Department Heads.
- **Features:** Live KPIs, push alerts for critical metrics, branch/employee/partner comparisons, approval center.
- **Data access:** Enterprise-wide, role-scoped.

---

## STEP 6 — MODULES

| Module | Explanation |
|---|---|
| **Authentication & Identity** | Login (password/OTP/biometric/MFA), session management, RBAC, device binding, SSO (future) |
| **CRM (Lead Management)** | Lead capture (all sources), duplicate detection, lead scoring/grading, assignment engine, telecalling workspace, follow-up management, CRM activity log, Customer 360° |
| **Loan Origination System (LOS)** | Central workflow engine orchestrating a loan file from customer registration through disbursement and closure across every department |
| **Credit Underwriting** | Customer profiling, income-program selection, bureau integration, FOIR/LTV engine, lender-matching/policy engine, risk grading, credit decisioning |
| **Operations Management (OMS)** | Document verification, file quality checklist, login preparation, TAT/SLA tracking |
| **Banking Desk (Lender Management)** | Lender master, login workflow, query management, sanction/disbursement tracking, lender scorecards |
| **Property Legal (PLMS)** | Title verification, encumbrance/litigation checks, legal opinion, mortgage documentation |
| **Property Technical (PTMS)** | Inspection scheduling, valuation, construction quality assessment, technical risk grading |
| **Finance & Commission Management** | Accounting, bank reconciliation, commission/incentive calculation engine, payout workflow, GST/TDS, vendor payments |
| **HRMS** | Recruitment, onboarding, attendance, leave, payroll, performance, training, promotion, exit |
| **Partner Management System (PMS)** | Partner onboarding/KYC, agreement management, product/commission mapping, partner performance, partner portal |
| **Customer Management System (CMS)** | Customer registration, KYC, document mgmt, complaint mgmt, cross-sell engine, customer portal |
| **Document Management System (DMS)** | Document repository, checklist by product/lender, OCR/indexing, version control, expiry tracking, access control |
| **Master/Reference Data Management** | Company, Branch, Department, Designation, Role, Customer, Product, Lender, Partner, Credit, Property, Document, Commission, Workflow, Communication, and System masters (full list in Step 17 of the source document / Step 6 masters below) |
| **Workflow / Rule Engine** | Configurable stage transitions, eligibility rules (age/income/CIBIL/FOIR/LTV), routing rules, approval matrices, maker-checker |
| **MIS, BI & Executive Dashboards** | Enterprise data warehouse, role-based dashboards, forecasting engine, executive alerts |
| **API Integration / Third-Party Services** | KYC (Aadhaar/PAN/CKYC), credit bureau, communication (WhatsApp/SMS/Email), payments, OCR, eSign, lender APIs |
| **Notification Engine** | Templated WhatsApp/SMS/Email/Push/In-app notifications across customer, partner, employee audiences |
| **Mobile Application Suite** | Customer App, Partner App, Employee App, Branch Manager App, Executive Dashboard App |
| **Security, Compliance & Audit (GRC)** | IAM/RBAC, MFA, data classification/encryption, audit logging, fraud prevention, consent management, business continuity/DR, vendor risk, incident management |
| **System Administration & Configuration** | User/role administration, org/product/lender configuration, workflow designer, scheduler/automation, backup & maintenance, environment management |
| **Reports** | 150+ MIS reports across every department (see Step 15) |
| **Disbursement Management** | Sanction acceptance, original-document collection, mortgage/agreement execution, NACH, insurance, fund transfer |
| **Marketing** | Campaign management, lead-source tracking, digital marketing coordination |

---

## STEP 7 — PRODUCTS

Borofirst's catalogue spans **14 product categories**. Every product follows the common department workflow: **Sales → Credit → Operations → Banking → (Legal + Technical, if secured) → Sanction → Disbursement → Finance → Customer Success**, with product-specific variations noted below.

### 1. Home Loan (20 SKUs, e.g., HL-01 Home Purchase … HL-20 Home Improvement)
- **Purpose:** Finance purchase, construction, extension, renovation, transfer of residential property.
- **Workflow:** Sales → Credit → Operations → Banking → Legal → Technical → Sanction → Disbursement → Finance → Customer Success.
- **Documents:** KYC, income proof, property title documents, approved building plan, OC/CC.
- **Departments involved:** Sales, Credit, Operations, Legal, Technical, Banking, Finance.
- **Approval:** Per Credit Approval Matrix (slab-based, Step 4).

### 2. Loan Against Property — LAP (18 SKUs)
- **Purpose:** Loans secured against residential/commercial/industrial property.
- **Workflow:** Sales → Credit → Legal → Technical → Operations → Banking → Sanction → Disbursement.
- **Documents:** Same as Home Loan plus business documents (for business-purpose LAP).
- **Departments:** Sales, Credit, Legal, Technical, Operations, Banking, Finance.

### 3. Business Loan (20 SKUs)
- **Purpose:** Growth/expansion/working-capital/asset-purchase finance for businesses.
- **Workflow:** Sales → Credit → Banking → Operations → Sanction → Disbursement.
- **Documents:** ITR, GST returns, financial statements, business bank statements, business registration documents.
- **Departments:** Sales, Credit, Operations, Banking, Finance.

### 4. Personal Loan (12 SKUs)
- **Workflow:** Sales → Credit → Banking → Sanction → Disbursement.
- **Documents:** KYC, salary slips, bank statements.
- **Departments:** Sales, Credit, Banking, Finance.

### 5. Vehicle Loan (Car, Two-Wheeler, Commercial Vehicle, Agriculture Vehicle, EV)
- **Workflow:** Sales → Credit → Vehicle Verification → Banking → Disbursement.
- **Departments:** Sales, Credit, Banking, Finance.

### 6. Education Loan (Domestic, Overseas, Professional/Skill/Vocational Course)
- **Workflow:** Sales → Credit → Co-applicant Assessment → Banking → Disbursement.

### 7. Gold Loan (incl. Agricultural Gold Loan, Gold Overdraft, Gold Top-Up)
- **Workflow:** Gold Evaluation → Credit → Approval → Disbursement.

### 8. Professional Loan (Doctor, CA, Lawyer, Architect Loan, Medical Equipment/Clinic Finance)
- **Eligible professionals:** Doctors, Dentists, CA, CS, CMA, Lawyers, Architects, Engineers, Consultants.

### 9. Agriculture Loan (Crop Loan, KCC, Dairy/Poultry/Fisheries/Horticulture/Irrigation/Equipment Finance)

### 10. Working Capital (Cash Credit, Overdraft, Bill/Invoice Discounting, LC, BG, Trade/Export/Import/Supply Chain Finance)

### 11. Project Finance (Builder, Construction, Infrastructure, Industrial, Renewable Energy, Commercial, Real Estate Project Finance)

### 12. Credit Cards (Entry-Level, Cashback, Shopping, Travel, Fuel, Business, Corporate, Premium, Secured)

### 13. Insurance
- **Life:** Term, Whole Life, Endowment, ULIP.
- **Health:** Individual, Family Floater, Critical Illness, Senior Citizen.
- **General:** Motor, Home, Shop, Commercial Vehicle, Fire, Marine, Travel, Personal Accident.

### 14. Government Schemes (PM Mudra, PMEGP, Stand-Up India, CGTMSE, Startup India, Women Entrepreneur, SC/ST Finance, Minority Finance, State Subsidy Schemes)

### Product Master Configuration (applies to every product above)
Each product is independently configured (no-code) with: Basic info (name/code/category/status), Eligibility rules (customer type, constitution, occupation, income program, amount range, tenure, LTV, FOIR, CIBIL policy), Lender mapping (supported banks/HFCs/NBFCs), Processing configuration (required documents, workflow stages, department ownership, SLA/TAT, approval matrix, commission structure, insurance requirement, deviation rules).

### Product Lifecycle
Product Creation → Eligibility Configuration → Document Mapping → Lender Mapping → Commission Mapping → Workflow Mapping → Quality Review → Management Approval → Product Activated → Available for Sales & Partners.

---

## STEP 8 — CUSTOMER JOURNEY

```
Lead Generated (Website / App / WhatsApp / Ads / Partner / Walk-in / Referral / Camp)
      │
      ▼
Lead Captured & Duplicate-Checked (CRM)
      │
      ▼
Telecalling / Requirement Analysis
      │
      ▼
Customer Registration (KYC start)
      │
      ▼
Product Selection & Preliminary Eligibility
      │
      ▼
Document Upload / Collection
      │
      ▼
Credit Department: Income Assessment → Bureau Check → FOIR/LTV → Risk Grade → Lender Match → Credit Recommendation
      │
      ▼
Operations: Document Verification → File Quality Check → Login Readiness
      │
      ▼
(If secured loan) Legal Verification  ──┐
(If secured loan) Technical Valuation ──┤
      │                                  │
      └────────────────┬─────────────────┘
                        ▼
Banking Desk: Lender Login → RM Review → Lender Credit/Legal/Technical Review → Query Handling
                        │
                        ▼
Sanction Letter Issued → Customer Acceptance → Condition Verification
                        │
                        ▼
Agreement Execution (loan agreement, mortgage deed/MODT if secured, NACH, insurance)
                        │
                        ▼
Disbursement (fund transfer)
                        │
                        ▼
Finance: Lender Payout Received → Commission Calculated → Partner/Employee Payout
                        │
                        ▼
Customer Success: Welcome Call → Document Handover → EMI Guidance → Periodic Follow-up
                        │
                        ▼
Cross-Sell / Top-Up / Balance Transfer / Insurance Renewal → Repeat Business / Case Closure
```

Every stage above is logged with an audit trail (user, timestamp, previous/new status) and is subject to configurable SLA/TAT targets (e.g., first customer contact within 2 hours, document verification within 4 hours, login same day once ready, query resolution within 24 hours).

---
## STEP 9 — LEAD MANAGEMENT

### All Lead Sources (as documented)
**Digital Sources:** Company Website, Mobile App, WhatsApp, Facebook Ads, Instagram Ads, Google Ads, Google Business Profile, LinkedIn, YouTube, Email Campaign.
**Offline Sources:** Walk-in Customer, Branch Visit, Telecalling, Property Exhibition, Loan Camp, Corporate Camp.
**Partner Sources:** Master DSA, Branch DSA, Channel Partner, Connector, Referral Partner, Builder, Property Dealer, CA/CS/CMA, Insurance Partner.
**Other (from consolidated sources across documents):** API, Import (bulk upload), Manual Entry, Phone, Existing Customer Referral, Employee Reference.

### How Each Lead Enters the System
- **Website/App/WhatsApp/Ads:** Captured via web forms or chat, auto-logged into CRM, run through duplicate detection (matching PAN/Aadhaar/mobile), then routed to the Auto Allocation Engine.
- **Walk-in/Branch Visit:** Registered directly by branch staff into the CRM.
- **Telecalling:** Outbound calls from campaign lists create new leads or update existing ones.
- **Partner Sources:** Submitted via the Partner Portal/App; validated against duplicate rules before assignment to Sales.
- **Property Exhibition / Loan Camp / Corporate Camp:** Bulk-captured on-site, then imported/synced to CRM.
- **API / Import / Manual Entry:** Bulk or system-to-system feeds (e.g., aggregator APIs) ingested into the Lead Registration module.

### Lead Registration Data Captured
Lead ID (auto), Customer Name, Mobile, Alternate Number, Email, PAN (optional), City/State/PIN, Source, Preferred Language, Product & Variant, Loan Amount, Property Value/Location, Occupation, Customer Category, Preferred Bank.

### Lead Assignment Workflow
New Lead → Auto Allocation Engine (Branch selection, Product selection, State/City mapping, Employee availability, Skill-based assignment) → Assigned to Sales Executive. Assignment rules: state-wise, district-wise, branch-wise, product-wise, partner-wise, employee workload, VIP/priority customer.

### Lead Status Lifecycle
New → Assigned → Contacted → Follow-up → Interested → Documents Pending → Documents Received → Credit Review → Login Ready → Logged In → Sanctioned → Disbursed → Closed / Lost / Rejected.

### Lead Scoring (Total 100 points)
CIBIL (20), Income (20), Property (15), Documents (15), Employment Stability (10), Existing Relationship (10), Loan Amount (10). Grades: A (90–100), B (75–89), C (60–74), D (below 60).

### Lead Conversion Funnel (illustrative)
1,000 Leads → 700 Contacted → 500 Interested → 350 Documents Received → 250 Logged In → 180 Sanctioned → 160 Disbursed.

---

## STEP 10 — DOCUMENT MANAGEMENT

### Documents by Entity

**Customer (KYC & Income)**
- KYC: PAN, Aadhaar, Passport, Driving Licence, Voter ID, photograph, signature specimen.
- Address Proof: Aadhaar, Passport, utility bills, registered rent agreement, property tax receipt.
- Income (Salaried): Salary Slips, Form 16, Salary Certificate, Salary Account Statements, Employment Confirmation/Appointment Letter.
- Income (Self-Employed): ITR, Computation of Income, Balance Sheet, P&L, GST Registration/GSTR-1/GSTR-3B, business bank statements, CA Certificate.
- Cash Salaried: Employer ID, Salary Certificate, Employer Declaration, Bank Statement.

**Business**
- GST Certificate, Udyam Registration, Partnership Deed, LLP Agreement, MOA, AOA, Board Resolution, Shop & Establishment Certificate, Trade Licence.

**Property**
- Registered Sale Deed, Gift/Partition/Release/Conveyance Deed, Allotment/Possession Letter, Mutation Records, Property Tax Receipt, Khata/Municipal Record, Approved Building Plan, Layout Approval, Occupancy Certificate (OC), Completion Certificate (CC), Society/Builder NOC, Encumbrance Certificate.

**Legal**
- Legal Opinion, Advocate Report, Title Search Report, Litigation Search, Mortgage Documents (Loan Agreement, Mortgage Deed, MODT).

**Technical**
- Valuation Report, Site Inspection Report, Property Photographs, Measurement Sheet, Construction Stage Report.

**Partner**
- PAN, Aadhaar, GST (if applicable), Bank Account details, DSA/Referral Agreement, NDA, Code of Conduct, Commission Terms, Data Privacy Declaration.

**Employee**
- Aadhaar, PAN, photograph, educational/experience certificates, bank details + cancelled cheque, address proof, resume, signed offer letter.

**Banking/Finance**
- Loan Application Form, Sanction Letter, Login Acknowledgement, Bank Queries & replies, Disbursement Advice, Invoices, Commission Statements, Payment Advice, TDS Certificates, GST Invoices, Receipts.

### Who Uploads / Verifies / Approves / Rejects (Department Access Matrix)

| Department | Access |
|---|---|
| Sales | Upload / View |
| Credit | View / Verify |
| Operations | Upload / View / Verify |
| Banking | View |
| Legal | View / Upload Legal Reports |
| Technical | View / Upload Technical Reports |
| Finance | View Finance Documents |
| Customer Success | View Selected Documents |
| Admin | Full Control |

- **Upload sources:** Customer Portal, Partner Portal, Employee Portal, Branch Scanner, Mobile App, Bulk Upload, API (where supported).
- **Verification workflow:** Document Uploaded → Basic Validation → Department Verification → Approved (available for workflow) / Rejected (reason recorded → customer notified → re-upload).
- **Who can reject:** The verifying department (Operations for general checklist completeness; Credit for income documents; Legal for property/title documents; Technical for valuation-supporting evidence).
- **Version control:** Every document keeps version number, upload date, uploader, previous version, reason for replacement — nothing is permanently overwritten.
- **Expiry tracking:** Passport, Driving Licence, lease agreements, insurance policies, trade licences, POA — automatic pre-expiry reminders.

---

## STEP 11 — WORKFLOWS

### 1. Customer Onboarding Workflow
Registration → PAN Verification → Aadhaar Verification → Address Verification → Photograph Verification → KYC Approval.

### 2. Partner Onboarding Workflow
Registration → KYC Verification (PAN/Aadhaar/Bank/GST) → Agreement Upload/Execution → Product Assignment → Training & Certification → Partner Activation.

### 3. Lead Assignment Workflow
New Lead → Auto Allocation Engine (Branch/Product/Geo/Availability/Skill) → Assigned to Sales Executive.

### 4. Credit Approval Workflow
Lead Received → Document Verification → Customer Profiling → Income Assessment → Bureau Check → Banking Analysis → Property Assessment (if secured) → Eligibility Calculation → Lender Matching → Risk Assessment → Credit Recommendation → Operations.

### 5. Legal Approval Workflow
File Received → Property Documents Collected → Document Scrutiny → Title Verification → Ownership Verification → Encumbrance & Litigation Check → Government Approval Check → Legal Opinion → Legal Clearance → Banking.

### 6. Technical Approval Workflow
Legal Clearance → Technical File Received → Panel Valuer Assigned → Site Visit → Inspection → Measurement Verification → Photographs/GPS → Valuation Report → Technical Risk Assessment → Technical Approval → Banking.

### 7. Finance Approval Workflow (Payout)
Loan Disbursed → Bank Confirms Disbursement → Commission Invoice Raised → Lender Payout Received → Finance Verification → Commission Calculation → Approval Workflow (per slab) → Partner Payment → Employee Incentive → Accounting Entry → MIS & Audit.

### 8. Bank/Lender Approval Workflow
Login Request → Verify Documents/Product/Eligibility → Upload Documents → Generate Login Reference → Notify Customer → Track Processing (Lender RM → Credit → Legal → Technical → Approval Committee → Sanction → Documentation → Disbursement).

### 9. Commission Workflow
Loan Disbursed → Bank Releases Payout → Finance Verification → Management Approval → Partner Commission → Employee Incentive → Ledger Updated.

### 10. Payout Workflow (Partner)
Disbursement → Bank Payout Received → Finance Verification → Approval → Partner Payout → Payout Confirmation.

### 11. Employee (HR) Workflow
Manpower Planning → Job Requisition → Recruitment → Interview → Offer Letter → Joining & Documentation → Training & Certification → Probation Review → Confirmation → Performance Management → Promotion/Transfer → Exit Process.

### 12. HRMS Sub-Workflows
- **Leave:** Leave Request → Reporting Manager Approval → HR Verification → Leave Balance Update.
- **Payroll:** Attendance → Leave Adjustment → Salary Calculation → Incentive Addition → Deductions → Manager Verification → Salary Approval → Bank Transfer.
- **Exit:** Resignation Submitted → Manager Acceptance → HR Clearance → Finance Clearance → IT Access Removal → Full & Final Settlement → Experience Letter.

### 13. Document Approval Workflow
Document Requested → Document Uploaded → OCR & Indexing (optional) → Document Verification → Quality Check → Approval/Rejection → Secure Storage → Shared with Authorized Departments → Archived.

### 14. Exception / Policy Deviation Workflow
Policy Deviation → Credit Manager Review → Head–Credit → Management Approval (if required) → Proceed / Reject.

### 15. Complaint Workflow
Complaint Registered → Ticket Generated → Assigned to Department → Investigation → Resolution → Customer Confirmation → Ticket Closed.

### 16. Query Management Workflow (generic, applies to Customer/Bank/Legal/Technical/Internal queries)
Query Raised → Operations/Customer Collects Response → Re-verification → Clearance/Approval.

---

## STEP 12 — MASTER PERMISSION MATRIX (Permission List Only, Not Yet Assigned)

| # | Permission |
|---|---|
| 1 | View Dashboard |
| 2 | View Leads |
| 3 | Create Lead |
| 4 | Edit Lead |
| 5 | Delete Lead |
| 6 | Assign Lead |
| 7 | View Customer |
| 8 | Create Customer |
| 9 | Edit Customer |
| 10 | Delete Customer |
| 11 | View Application / Loan File |
| 12 | Create Application |
| 13 | Edit Application |
| 14 | Delete Application |
| 15 | Approve (generic — credit/legal/technical/finance/HR, scoped by module) |
| 16 | Reject (generic — scoped by module) |
| 17 | Hold / Query Case |
| 18 | Upload Documents |
| 19 | View Documents |
| 20 | Download Documents |
| 21 | Delete Documents |
| 22 | Verify Documents |
| 23 | View Reports |
| 24 | Export Reports |
| 25 | Print Reports |
| 26 | Schedule Reports |
| 27 | Manage Users |
| 28 | Manage Roles & Permissions |
| 29 | Manage Departments |
| 30 | Manage Branches |
| 31 | Configure Products |
| 32 | Configure Lenders |
| 33 | Configure Workflow |
| 34 | Configure Business Rules / Eligibility |
| 35 | Configure Notification Templates |
| 36 | Configure System Settings |
| 37 | Manage Partners (onboard/edit/deactivate) |
| 38 | View Partner Data |
| 39 | Generate Commission |
| 40 | Approve Commission / Payout |
| 41 | View Financial Data |
| 42 | Edit Financial/Accounting Entries |
| 43 | Manage Employees (HR) |
| 44 | Approve Leave |
| 45 | Process Payroll |
| 46 | Manage Training & Certification |
| 47 | View Audit Logs |
| 48 | Configure Audit / Compliance Checklists |
| 49 | Manage Consent Records |
| 50 | View Own Data Only (customer/partner self-service) |
| 51 | Manage API / Integration Configuration |
| 52 | Manage Backup & System Maintenance |
| 53 | Approve Configuration Changes (maker-checker) |
| 54 | Raise / Resolve Support Tickets |
| 55 | Manage Marketing Campaigns |

*(Per instructions, this is the complete permission catalogue only — assignment of permissions to specific roles is deliberately deferred pending client confirmation; see Step 17.)*

---

## STEP 13 — DASHBOARDS (per role)

| Role | Dashboard / KPIs | Reports | Widgets/Charts | Notifications | Quick Actions |
|---|---|---|---|---|---|
| Board of Directors | Total business volume, revenue, net profit, YoY growth, market/branch expansion, risk indicators, compliance score | Quarterly board reports | Enterprise trend charts | Critical governance alerts | Approve strategy items |
| MD | Total disbursement, gross/net revenue, commission receivable, profit margin, active customers/partners/employees, branch/state/product-wise business | MD MIS | Business overview widgets | Escalations, revenue alerts | Approve expansion/budget |
| CEO | Lead generation, login/sanction/disbursement counts, revenue achievement, target achievement, CSAT, average TAT, employee/partner productivity | Executive performance report | KPI scorecards | Department alerts | Approve department targets |
| COO | Pending files, login/query queue, legal/technical pending, disbursement pending, SLA compliance, average processing time, error rate | Operational efficiency report | Bottleneck charts | SLA breach alerts | Resolve escalations |
| CFO | Revenue, expenses, P&L, cash flow, receivables/payables, GST/TDS summary, bank receivables, commission, incentives, vendor payments | Financial MIS | Revenue/expense charts | Payout approval alerts | Approve high-value payouts |
| Head–Sales | Leads, qualified leads, logins, sanctions, disbursements, revenue, target achievement, product/employee/branch/state rankings | Sales MIS | Funnel chart, rankings | Target-miss alerts | Reassign targets |
| Head–Credit | Files under review, approved/rejected/hold/deviation counts, CIBIL/FOIR/LTV distribution, risk grade distribution | Credit MIS | Risk distribution charts | Deviation alerts | Approve exceptions |
| Head–Operations | Files assigned/ready, pending documents, today's logins, branch comparison, lender TAT, error rate, productivity | Operations MIS | TAT charts | Escalation alerts | Reassign files |
| Head–Banking | Logged-in cases, queries, sanctions, disbursements, bank-wise business, RM performance | Banking MIS | Lender scorecards | Query aging alerts | Escalate to lender |
| Head–Legal | Pending opinions, legal approvals, litigation cases, advocate performance, legal TAT | Legal MIS | Risk grade charts | Query alerts | Assign advocate |
| Head–Technical | Site visits, pending reports, valuations, risk distribution, valuer performance | Technical MIS | Risk distribution | Re-inspection alerts | Assign valuer |
| CFO/Finance Manager | Daily collections/payouts, pending payments, bank reconciliation | Revenue/commission/GST/TDS reports | Reconciliation dashboard | Payout delay alerts | Approve payout |
| Head–HR | Total employees, new joiners, attrition rate, attendance %, leave summary, open positions | HR MIS | Headcount trend | Recruitment alerts | Approve hiring |
| Head–Customer Success | Active customers, pending service requests, complaint status, CSAT, renewal opportunities | Customer MIS | Complaint aging chart | Escalation alerts | Assign ticket |
| Head–Compliance | Pending policy acknowledgements, consent status, audit findings, open incidents, partner/employee compliance | Compliance/Audit reports | Compliance score gauge | Audit alerts | Close finding |
| Branch Manager | Branch revenue, leads, login, sanction, disbursement, employee attendance, team performance | Branch report | Branch performance chart | Team alerts | Approve leave/expense |
| Sales Executive/RM | Today's leads, calls, follow-ups due, conversion rate | Own performance | Personal funnel | New lead/task alerts | Log call/visit |
| Credit Executive | Files assigned/pending, queries raised, files completed | Own productivity | — | New file alerts | Raise query |
| Partner | Leads submitted, cases in progress, sanctions, disbursements, commission earned/pending | Own commission report | Personal performance | Commission-release alerts | Submit lead |
| Customer | Active applications, loan status, pending documents, notifications, offers | — | Application timeline | Status-update alerts | Upload document |

---

## STEP 14 — NOTIFICATIONS

| Notification | Recipient | Trigger (When) | Why |
|---|---|---|---|
| OTP | Customer/Partner/Employee | Login/verification | Authentication |
| Welcome Message | Customer | Registration/first login | Onboarding |
| Document Request/Reminder | Customer | Documents pending | Drive document collection |
| Application Status Update | Customer | Any stage change | Transparency |
| Query Notification | Customer | Bank/internal query raised | Prompt resolution |
| Sanction Notification | Customer | Sanction letter issued | Inform customer |
| Disbursement Confirmation | Customer | Funds transferred | Confirmation |
| EMI Reminder | Customer | Recurring, pre-due-date | Repayment support |
| Appointment Reminder | Customer | Scheduled meeting/visit | Reduce no-shows |
| New Lead Assigned | Sales Executive | Lead allocation | Immediate action |
| SLA Reminder / Escalation Alert | Employee/Manager | Approaching/breached SLA | TAT compliance |
| Query Assigned | Employee | Query routed to them | Action required |
| Lead Accepted / Login Completed | Partner | Case progresses | Partner visibility |
| Commission Released | Partner/Employee | Payout processed | Payment confirmation |
| New Campaign | Partner | Campaign launch | Business opportunity |
| Pending Approval | Manager | Item awaiting sign-off | Timely approval |
| Branch Alert / Escalation | Branch Manager | Branch-level exception | Corrective action |
| Leave Request/Approval | Manager/Employee | Leave submitted/decided | HR workflow |
| Probation/Training Reminders | Employee/HR | Milestone approaching | Compliance/process |
| Document Expiry Alert | Customer/Operations | Document nearing expiry | Avoid lapses |
| Compliance/Policy Acknowledgement Due | Employee/Partner | Periodic requirement | Regulatory compliance |
| Security/Suspicious Login Alert | User/Admin | Anomalous access | Security |

---

## STEP 15 — REPORTS (150+ target; representative catalogue by department)

**Sales/Lead:** Daily Sales MIS, Branch Sales Report, Employee Sales Report, Product Sales Report, Lead Source Analysis, Lost Lead Analysis, Daily Call Report, Follow-up Report.

**Credit:** Daily Credit Report, Login Readiness Report, Bank Recommendation Report, Rejection Analysis, CIBIL Distribution, FOIR/LTV Analysis, Income Program Analysis, Credit Officer Productivity.

**Operations:** Daily Login Report, Pending Documents Report, Query Aging Report, Login TAT Report, Branch Operations Report, Employee Productivity Report, Bank-wise Login Report, Product-wise Operations Report.

**Banking:** Bank-wise Login/Sanction/Disbursement Report, RM Performance Report, Query Aging Report, TAT Report, Product-wise Business, Branch-wise Banking Report.

**Legal:** Property Legal Status Report, Pending Legal Opinion Report, Query Aging Report, Advocate Performance Report, Legal Rejection Analysis, Legal TAT Report, Property Type Analysis, State-wise Legal Cases.

**Technical:** Daily Inspection Report, Pending Valuation Report, Property Valuation Summary, Technical TAT Report, Valuer Performance Report, Property Type Analysis, Risk Grade Analysis, Re-inspection Report.

**Finance:** Revenue Report, Product-wise Revenue, Branch-wise Revenue, Bank-wise Revenue, Partner Commission Report, Employee Incentive Report, P&L Report, Cash Flow Report, GST Report, TDS Report, Outstanding Receivable Report, Vendor Payment Report.

**HR:** Headcount Report, Recruitment Report, Interview Conversion Report, Attendance Report, Leave Report, Payroll Report, Incentive Report, Performance Report, Promotion Report, Attrition Report, Training Report.

**Partner:** Partner-wise Business, State-wise Partner Business, Product-wise Partner Business, Commission Report, Partner Ranking, Partner Productivity, Inactive Partner Report, Agreement Expiry Report.

**Customer:** Customer Master Report, Customer Activity Report, Application Status Report, Complaint Report, Service Request Report, Customer Satisfaction Report, Cross-Sell Report, Renewal Opportunity Report, Branch-wise Customer Report.

**Document Management:** Missing Documents Report, Document Verification Report, Document Rejection Report, Upload Source Report, Document Aging Report, Expiring Documents Report, OCR Accuracy Report, Department-wise Verification Report.

**MIS / BI / Executive:** Pipeline Report, Application Aging Report, Department-wise TAT, Lender-wise Performance, Product-wise Conversion, Branch-wise Pipeline, Employee Productivity, Rejection Analysis, Deviation Report, SLA Compliance Report, Executive Scorecards, Forecasting (Monthly/Quarterly/Annual Revenue, Loan Pipeline, Branch/Partner Growth, Budget vs. Actual).

**Compliance/Security/Admin:** User Activity Report, Login History, Configuration Change Report, Customer Data Access Report, Credit Decision Audit Report, Commission Approval Audit Report, Security Incident Report, Compliance Status Report, Failed Login Report, Scheduled Job Report, Backup Report, System Health Report.

---

## STEP 16 — API / EXTERNAL INTEGRATIONS

| Integration | Purpose |
|---|---|
| Aadhaar eKYC (via authorized/licensed AUA-KUA provider) | OTP-based identity verification and consent capture |
| PAN Verification | Format/status validation, name/DOB matching |
| CKYC | Central KYC search, download (where permitted), status tracking |
| OCR | Auto-extraction from PAN, Aadhaar, salary slips, bank statements, GST certs, ITR, property documents |
| Face Match / Liveness (optional) | Enhanced identity assurance |
| Bank Account Verification (Penny Drop) | Account holder & IFSC validation before payouts |
| Credit Bureau (CIBIL / Experian / CRIF High Mark / Equifax, subject to licensing) | Bureau score, DPD, existing liabilities, inquiry history |
| WhatsApp Business API | Customer/partner/employee notifications and status updates |
| SMS Gateway | OTP, status alerts, appointment reminders |
| Email Service | Acknowledgements, checklists, sanction letters, statements |
| Payment Gateway | Customer payments (if applicable), vendor payments, partner payouts, refunds |
| eSign | Loan application, DSA/partner agreements, employee document signing, customer consent |
| DigiLocker | Digital document retrieval (as referenced in Roadmap v4.0) |
| GPS / Maps | Field visit geo-tagging, technical inspection location capture |
| Lender APIs (per-lender, where available) | Login submission, status enquiry, query retrieval, sanction/disbursement updates; manual fallback where no API exists |

All integrations sit behind a configurable **API Gateway** with per-provider credentials management, retry/circuit-breaker logic, monitoring dashboard (success/failure rate, response time, uptime), and full audit logging (request ID, user, application ID, service used, response status/time, error code).

---

## STEP 17 — MISSING BUSINESS INFORMATION
*(Business rules that remain unclear in the provided documents and must be confirmed with Borofirst before design/build proceeds.)*

1. **Exact Permission-to-Role Mapping** — Step 12's permission list is complete, but which specific role gets which specific permission (e.g., can a Senior Credit Analyst reject, or only recommend?) is not explicitly tabulated anywhere and must be confirmed role-by-role.
2. **Legal entity / regulatory registration details** — CIN, GST, PAN, registered office address, and specific state/branch footprint are referenced as fields to capture but actual values are not provided.
3. **Actual current lender panel** — Which specific banks/HFCs/NBFCs/insurers Borofirst already has DSA agreements with, and their individual credit policies, TAT, and commission slabs (the documents give illustrative examples like "Bank A / Bank B / NBFC C," not real names/terms).
4. **Actual commission percentages/slabs per product per lender** — Only illustrative examples given (e.g., "Home Loan = 0.35%"); real, current commercial terms are needed.
5. **Current org headcount and branch count** — The hierarchy and span-of-control ratios are recommended/illustrative ("4–6 ZSMs," "100–200 relationships per RM"); actual current staffing is not stated.
6. **Whether Compliance & Audit and IT are already-operating departments or newly recommended** — Documents label them "Recommended Addition"; need confirmation whether they exist today or are net-new.
7. **Data retention periods** — Referenced generically ("per company policy") without specific durations for audit logs, KYC documents, and customer records (relevant for DPDP Act compliance).
8. **RPO/RTO targets for Disaster Recovery** — Mentioned as something to define, not defined.
9. **Specific credit bureau provider(s) to be licensed** — CIBIL/Experian/CRIF/Equifax all mentioned as options; actual contracted provider(s) unclear.
10. **Whether the existing BLMS platform (found in the uploaded codebase) is meant to be replaced, rebuilt, or extended** — The instructions for this phase explicitly said to set aside the existing implementation; this must be clarified as a separate decision before any build phase.
11. **Exact SLA/TAT numbers per lender per product** — Only indicative ranges given (e.g., "Legal Review: 2–7 working days"); real targets should be lender-specific and contractually confirmed.
12. **Multi-company / multi-country scope** — "Phase 24 – Enterprise Expansion" mentions multi-company and multi-country readiness as future scope, but no near-term requirement is confirmed.
13. **Cash-Salaried Program eligibility specifics** — Explicitly stated to depend "entirely on the lender's underwriting policy" — needs per-lender confirmation before building that income program.
14. **Employee incentive plan values** — Referenced qualitatively (Login/Sanction/Disbursement Incentive, bonuses) without actual amounts, percentages, or thresholds.
15. **Escalation contact list** — Named escalation levels (Team Leader → Branch Sales Manager → Regional Sales Manager → National Sales Manager) but no actual names/contact channels.
16. **Vendor list with commercial terms** — Panel advocates, valuers, KYC/OCR/eSign/SMS/WhatsApp providers are referenced generically; actual empanelled vendors and contracts are not in these documents.
17. **Mobile app store publishing accounts and target release timeline** — Referenced (Android/iOS release stages) but no concrete dates or account ownership stated.
18. **Which of the many roadmap versions (v2.0, v3.0, v4.0, and the Phase 1–3 outline) is authoritative** — Several overlapping/duplicate roadmap documents exist with slightly different phase numbering; client should confirm the single governing roadmap.

---

## STEP 18 — FINAL DELIVERABLE

This document consolidates all 17 preceding sections into the single **Master Business Requirement Document (MBRD)** for Borofirst Services Private Limited / the Borofirst Loan Management System (BLMS):

1. Company Summary — Step 1
2. Business Model — Step 1
3. Organization Hierarchy — Step 4
4. Departments — Step 2
5. Roles — Step 3
6. Panels — Step 5
7. Modules — Step 6
8. Products — Step 7
9. Customer Journey — Step 8
10. Workflows — Step 11
11. Permissions — Step 12
12. Reports — Step 15
13. Notifications — Step 14
14. API Integrations — Step 16
15. Missing Business Information — Step 17

**This MBRD is intended to serve as the single source of truth for all subsequent phases of the Borofirst platform (architecture, UI/UX design, backend development, QA, and rollout), superseding ad hoc references to the previous implementation, UI, or database until such time as the client confirms otherwise.**

*No code was written, no files were modified, and no part of the existing project was altered in the production of this document, consistent with the phase's instructions.*