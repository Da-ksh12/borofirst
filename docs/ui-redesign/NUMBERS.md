# Dashboard numbers — what each one means and where it comes from

Rule for every dashboard: a value still loading shows a shimmer; a value that cannot be
computed shows "—"; neither is ever drawn as a zero. A number only appears if it has a
definition below.

## Super Admin dashboard

| Tile / panel | Definition | Source | Notes |
|---|---|---|---|
| Total leads | Count of non-deleted leads visible to the user | `leads` | Change % = new leads in the last 4 weeks vs the 4 weeks before. Shown as "not enough history" when the earlier period is 0 (no base to compare). Sparkline = new leads per week, last 8 weeks. |
| Disbursed this month | Amount disbursed, month to date | `finance_dashboard().disbursed_amount` | Indian formatting (₹ L / Cr). |
| Commissions due | Commission awaiting approval or payment | `finance_dashboard().pending_commission` (+ count) | |
| Pending payouts | Payouts not yet completed | `finance_dashboard().pending_payout` (+ count) | |
| Active users | Users with status `active` | `users` | Sub-line: total accounts. |
| Active partners | Partners with status `active` | `partners` | Sub-line: partners still onboarding. |
| Awaiting bank login | Files ready but not yet submitted to a lender | `banking_dashboard().pending_submission` | |
| Open lender queries | Queries raised by lenders not yet closed | `banking_dashboard().open_queries` | A fall is good news. |
| Needs you now | Partner applications at review/approval + awaiting clarification; manpower requests in approval; unassigned open leads; overdue tasks | `onboarding_dashboard()`, `hr_dashboard()`, `leads`, `tasks` | Chips with a zero are hidden; all zero → "All clear". |
| Where leads are now | Open leads grouped into 7 stages | `leads.status` | Groups: New & assigned · In contact · Documents & credit · Login & sanction · Disbursed · Closed · Lost/rejected. |
| Disbursed per month | Sum of disbursement amounts per calendar month, last 6 months | `disbursements` (amount, disbursed_on) | Current month highlighted green. |
| Partner onboarding | Application counts by stage | `onboarding_dashboard()` | Hidden if the database upgrade (0078) is not applied. |
| Recruitment | Requests in approval, open vacancies, candidates in pipeline, hired | `hr_dashboard()` | Hidden if 0079 is not applied. |
| Recent activity | Last 6 system events | `domain_events` | Event codes shown in plain words. |
| Latest leads | 5 most recent leads, each opens the lead | `leads` | |
| Waiting for KYC review | KYC records submitted/under review | `customer_kyc` | |

## Removed (no honest definition exists)

- **Transactions** and **KYC Approved** tiles: no function in the database means what the label says.
- **System Uptime** and **Alerts Today**: there is no uptime monitor or "alert" concept in the schema.

They return only once the metric is defined.

## Still to do (other dashboards)

Each remaining dashboard gets the same table before it is redesigned: Admin / Head Office,
BSM, RSM/NSM, Partner, RM/Employee, Finance/Accounts/Payout, Bank/Login, HR, Customer,
Verification.
