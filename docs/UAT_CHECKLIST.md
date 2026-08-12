# Borofirst — User Acceptance Testing Checklist

**Version:** 1.0 · **Date:** 2026-08-07
**System:** Borofirst Loan Origination System
**Environment:** `pdvsmxnznbubsbgdcdjy.supabase.co` (production project)

---

## ⚠ Read this before you schedule UAT

**Roughly half of this checklist cannot be executed today**, and not because
anything is broken. Three pieces of data have never been supplied, and they gate
whole sections of the system:

| Missing | Blocks | Open since |
|---|---|---|
| **Products** (0 rows) | Every loan application. There is no product to apply for. | Phase 02 |
| **Lenders** (0 rows) | Lender selection, login, sanction, disbursement | Phase 02 |
| **Commission rates** (0 rules) | Commission calculation, payouts, revenue reporting | Phase 02 — **MB-01** |

The commission rates are the sharpest of the three: **every rate in the client
documentation to date is labelled "Example".** The engine deliberately refuses
to calculate a payout rather than guess, and an automated test fails the build
if placeholder rates are ever seeded. That is by design — but it does mean
Sections 6 and 7 below are untestable until real rates arrive.

Fill in `docs/templates/*.csv` and run the loader (`docs/templates/README.md`),
and the blocked sections become testable the same day.

**Sections are marked:**
- ✅ **Testable now**
- ⛔ **Blocked** — with what unblocks it

---

## How to use this document

1. Test **as the role named**, not as `super_admin`. Super admin passes
   everything and proves nothing about permissions.
2. Record **Pass / Fail / Blocked** per step, with a screenshot on failure.
3. A step is Pass only if the result is right **and** nobody without permission
   can reach it. Section 12 covers that explicitly.
4. Log defects with: role used, URL, steps, expected, actual, timestamp.

### Test accounts

35 accounts exist, one per seeded role. All use the temporary password
**`Borofirst@Temp2026`** and are flagged **must-change-password**.

| Role | Email |
|---|---|
| Super Admin | `superadmin@borofirst.test` |
| MD | `md@borofirst.test` |
| CEO / COO / CFO | `ceo@` · `coo@` · `cfo@borofirst.test` |
| Head — Sales / Credit / Legal / Technical / Banking / Ops | `head.sales@` · `head.credit@` · `head.legal@` · `head.technical@` · `head.banking@` · `head.ops@borofirst.test` |
| Credit Manager / Analyst | `credit.mgr@` · `credit.analyst@borofirst.test` |
| Legal Officer | `legal.officer@borofirst.test` |
| Technical Officer | `tech.officer@borofirst.test` |
| Banking Executive | `banking.exec@borofirst.test` |
| Finance Manager | `finance.mgr@borofirst.test` |
| Accounts Executive | `accounts@borofirst.test` |
| Operations Executive | `ops.exec@borofirst.test` |
| Branch Manager (Indore / Bhopal) | `branch.indore@` · `branch.bhopal@borofirst.test` |
| NSM / ZSM / RSM | `nsm@` · `zsm@` · `rsm@borofirst.test` |
| Team Leader / RM / Telecaller | `teamlead@` · `rm1@` · `rm2@` · `telecaller@borofirst.test` |
| Partner (Master / Sub) | `partner.master@` · `partner.sub@borofirst.test` |
| Customer | `customer@borofirst.test` |
| Support / Auditor / HR | `support@` · `auditor@` · `hr.mgr@borofirst.test` |

> **Public signup is disabled.** New users are created only by an administrator.
> A signup attempt returning "Signups not allowed" is a **pass**, not a defect.

---

## 1 · Authentication & Session ✅

| # | Step | Role | Expected | Result |
|---|---|---|---|---|
| 1.1 | Log in with a valid password | any | Lands on the dashboard for that role | ☐ |
| 1.2 | Log in with a wrong password | any | Refused; no hint about which field was wrong | ☐ |
| 1.3 | First login | any | Forced to change the temporary password | ☐ |
| 1.4 | Set a new password | any | Accepted; next login uses it | ☐ |
| 1.5 | Reuse a previous password | any | Refused (password history) | ☐ |
| 1.6 | Log out | any | Session ends; back button does not restore the app | ☐ |
| 1.7 | Attempt public signup | — | **Refused** — "Signups not allowed" | ☐ |
| 1.8 | Open the app in two tabs, log out of one | any | Both tabs end the session | ☐ |
| 1.9 | Change password, then check other devices | any | Other sessions are revoked | ☐ |
| 1.10 | Leave the session idle past timeout | any | Session expires; re-login required | ☐ |

> **1.5 note:** password minimum length is currently **6 characters** and no
> complexity policy is configured. Flag this to your security reviewer — it is a
> known open item, not a UAT defect.

---

## 2 · Navigation & Access Control ✅

| # | Step | Role | Expected | Result |
|---|---|---|---|---|
| 2.1 | Review the sidebar | each role | Shows only what that role may use | ☐ |
| 2.2 | Compare sidebar to actual permissions | each role | No missing entries, no extras | ☐ |
| 2.3 | Type a URL for a page not in your menu | non-admin | "Access restricted" — **not** the page | ☐ |
| 2.4 | Use the mobile bottom bar | each role | Same destinations as the sidebar | ☐ |
| 2.5 | Collapse / expand the sidebar | any | State persists across navigation | ☐ |
| 2.6 | Follow breadcrumbs back up | any | Every level is reachable | ☐ |
| 2.7 | Visit a legacy link (`/banking`, `/insurance`, `/products`, `/performance`) | any | Redirects to the canonical page | ☐ |
| 2.8 | Visit a URL that does not exist | any | Not-found page, not a crash | ☐ |

> **2.3 is the important one.** Menu visibility is cosmetic; the guard and Row
> Level Security are the real controls. Try at least five hidden URLs per role.

---

## 3 · Lead Management ✅

| # | Step | Role | Expected | Result |
|---|---|---|---|---|
| 3.1 | Create a lead | `rm1@` | Saved with a unique lead number | ☐ |
| 3.2 | Create a lead with a duplicate phone | `rm1@` | Flagged as a possible duplicate | ☐ |
| 3.3 | Submit with mandatory fields blank | `rm1@` | Clear per-field errors, nothing saved | ☐ |
| 3.4 | Enter an invalid phone / email / PAN | `rm1@` | Rejected with a specific message | ☐ |
| 3.5 | Search and filter the lead list | `rm1@` | Correct results | ☐ |
| 3.6 | Open a lead's detail drawer | `rm1@` | Full history and documents | ☐ |
| 3.7 | Change a lead's status | `rm1@` | Only legal next statuses are offered | ☐ |
| 3.8 | Reassign a lead | `teamlead@` | New owner sees it; old owner does not | ☐ |
| 3.9 | View another RM's lead | `rm2@` | **Not visible** — scope is enforced | ☐ |
| 3.10 | View all branch leads | `branch.indore@` | Sees the whole branch | ☐ |
| 3.11 | Add a note / comment | `rm1@` | Appears on the timeline with author and time | ☐ |
| 3.12 | Export the lead list | `teamlead@` | CSV matches what is on screen | ☐ |

---

## 4 · Customer & Partner Onboarding ✅

| # | Step | Role | Expected | Result |
|---|---|---|---|---|
| 4.1 | Complete customer onboarding | `customer@` | Record created, KYC pending | ☐ |
| 4.2 | Upload KYC documents | `customer@` | Accepted; type and size validated | ☐ |
| 4.3 | Upload an oversized or wrong-format file | `customer@` | Rejected with the limit stated | ☐ |
| 4.4 | Verify a KYC document | `ops.exec@` | Status updates; customer notified | ☐ |
| 4.5 | Reject a KYC document with a reason | `ops.exec@` | Customer sees the reason | ☐ |
| 4.6 | Complete partner onboarding | `partner.sub@` | Created, pending approval | ☐ |
| 4.7 | Approve a partner | `head.sales@` | Partner can log in and operate | ☐ |
| 4.8 | Check partner hierarchy | `partner.master@` | Sees own sub-partners only | ☐ |
| 4.9 | Download an uploaded document | `ops.exec@` | Opens correctly | ☐ |
| 4.10 | Copy a document URL, open it signed out | — | **Refused** — all 8 buckets are private | ☐ |

---

## 5 · Loan Application Lifecycle ⛔

> **Blocked:** needs **products** and **lenders**. Load
> `01`–`04` from `docs/templates/` first. The workflow itself is built and
> tested — 27 stages, 46 transitions — but no application can be created
> without a product to apply for.

The configured stage sequence, in order:

```
draft → customer_registered → documents_pending → documents_received
      → credit_review → credit_approved → operations_review
      → legal_review → technical_review → login_ready → logged_in
      → [query_raised → query_resolved]
      → under_lender_credit → sanctioned → sanction_accepted
      → documentation_pending → documentation_complete
      → disbursement_initiated → partially_disbursed → fully_disbursed
      → commission_processed → customer_handover → closed
```
Exit states: `rejected` · `cancelled` · `on_hold`

| # | Step | Role | Expected | Result |
|---|---|---|---|---|
| 5.1 | Create an application from a lead | `rm1@` | Unique number; stage `draft` | ☐ |
| 5.2 | Attach the document checklist | `rm1@` | Checklist reflects the product | ☐ |
| 5.3 | Move to `documents_received` | `ops.exec@` | Blocked until mandatory docs are in | ☐ |
| 5.4 | Attempt an illegal stage jump | `rm1@` | **Refused** — transitions are enforced | ☐ |
| 5.5 | Watch SLA countdown on a stage | any | Warns before breach, flags after | ☐ |
| 5.6 | Raise a query to the customer | `credit.analyst@` | Customer is notified and can respond | ☐ |
| 5.7 | Resolve a query | `credit.analyst@` | Returns to the prior stage | ☐ |
| 5.8 | Put an application on hold, then resume | `head.ops@` | Reason recorded; timeline shows both | ☐ |
| 5.9 | Reject an application with a reason | `credit.mgr@` | Terminal; reason visible to all parties | ☐ |
| 5.10 | Review the full timeline | `head.ops@` | Every transition, who and when | ☐ |

---

## 6 · Department Queues ✅ *(queues)* / ⛔ *(with real files)*

The queues, permissions and dashboards are live and can be opened today. They
will be **empty** until Section 5 is unblocked.

| # | Step | Role | Expected | Result |
|---|---|---|---|---|
| 6.1 | Open the Credit queue | `credit.analyst@` | Only files in credit stages | ☐ |
| 6.2 | Record a credit assessment | `credit.analyst@` | FOIR / LTV / risk grade saved | ☐ |
| 6.3 | Approve credit above your limit | `credit.analyst@` | **Escalated**, not approved | ☐ |
| 6.4 | Approve within your limit | `credit.mgr@` | Advances to `credit_approved` | ☐ |
| 6.5 | Open the Legal queue | `legal.officer@` | Only legal-stage files | ☐ |
| 6.6 | Record a legal opinion | `legal.officer@` | Saved; file advances | ☐ |
| 6.7 | Open the Technical queue | `tech.officer@` | Only technical-stage files | ☐ |
| 6.8 | Submit a valuation with too few photos | `tech.officer@` | **Refused** — minimum enforced | ☐ |
| 6.9 | Submit a complete valuation | `tech.officer@` | Accepted; file advances | ☐ |
| 6.10 | Raise a deficiency | `ops.exec@` | Appears in the deficiency queue | ☐ |
| 6.11 | Resolve a deficiency | `rm1@` | Clears; requester notified | ☐ |
| 6.12 | Open the Banking queue | `banking.exec@` | Files ready for lender login | ☐ |
| 6.13 | Log in a file to a lender | `banking.exec@` | Stage `logged_in`; lender recorded | ☐ |
| 6.14 | Record a sanction | `banking.exec@` | Amount and terms captured | ☐ |
| 6.15 | Record a disbursement with UTR | `banking.exec@` | Stage `fully_disbursed` | ☐ |
| 6.16 | Verify each department dashboard | each head | Figures match the queue counts | ☐ |

> **6.3 and 6.8 are the ones worth doing carefully.** They prove the system
> refuses invalid work rather than trusting the operator.

---

## 7 · Commission & Payouts ⛔

> **Blocked on MB-01.** With zero rules the engine refuses every calculation —
> deliberately. Load `05_commission_rules.csv` and `06_commission_rule_slabs.csv`
> first.
>
> **Decide `is_cliff` before you load.** On a ₹60,00,000 file, cliff yields
> **₹24,000** and marginal yields **₹29,000** from the same slab table. Confirm
> in writing which the business means.

| # | Step | Role | Expected | Result |
|---|---|---|---|---|
| 7.1 | Calculate commission on a disbursed file | `finance.mgr@` | Matches a hand calculation | ☐ |
| 7.2 | Check rule selection when several match | `finance.mgr@` | **Most specific** rule wins | ☐ |
| 7.3 | Check a slab calculation | `finance.mgr@` | Bands applied per the agreed `is_cliff` | ☐ |
| 7.4 | Check tax deduction | `finance.mgr@` | TDS/GST per the configured rate | ☐ |
| 7.5 | Check partner hierarchy override | `partner.master@` | Master earns the override on a sub's file | ☐ |
| 7.6 | Approve a commission | `finance.mgr@` | Status advances; ledger entry created | ☐ |
| 7.7 | Reverse a commission (clawback) | `finance.mgr@` | Negative entry; original untouched | ☐ |
| 7.8 | Create a payout below ₹25,000 | `accounts@` | Routed to **finance_manager** | ☐ |
| 7.9 | Create a payout ₹25,000–₹1,00,000 | `accounts@` | Routed to **CFO** | ☐ |
| 7.10 | Create a payout above ₹1,00,000 | `accounts@` | Routed to **MD** | ☐ |
| 7.11 | Approve a payout **you prepared** | `finance.mgr@` | **Refused** — segregation of duties | ☐ |
| 7.12 | Approve a payout someone else prepared | `cfo@` | Allowed | ☐ |
| 7.13 | Record payment with a UTR | `accounts@` | Marked paid; ledger updated | ☐ |
| 7.14 | Fail a payout, then retry | `accounts@` | Reason recorded; retry works | ☐ |
| 7.15 | Check the trial balance | `accounts@` | **Exactly ₹0.00** | ☐ |
| 7.16 | Attempt to edit a posted ledger entry | `accounts@` | **Refused** — ledger is immutable | ☐ |

> **7.11 and 7.16 are the audit-critical steps.** They are enforced in the
> database, not the UI, so they hold even against a direct API call.

---

## 8 · Finance & Accounts ✅ *(screens)* / ⛔ *(with real money)*

| # | Step | Role | Expected | Result |
|---|---|---|---|---|
| 8.1 | Open the Finance dashboard | `finance.mgr@` | Live figures, correct period | ☐ |
| 8.2 | Open the Finance verification queue | `finance.mgr@` | Files awaiting finance review | ☐ |
| 8.3 | Record a finance review | `finance.mgr@` | Saved; file advances | ☐ |
| 8.4 | Record a lender receipt | `accounts@` | Receivable reduces | ☐ |
| 8.5 | Post an adjustment | `accounts@` | Requires reason; appears in ledger | ☐ |
| 8.6 | Open the Accounts dashboard | `accounts@` | Ledger, payments, settlements | ☐ |
| 8.7 | Confirm the ledger-balance alarm is absent | `accounts@` | No red banner = books balance | ☐ |
| 8.8 | Open each financial report | `cfo@` | Commission · Payout · Revenue · Outstanding | ☐ |
| 8.9 | Export a report | `cfo@` | File matches the on-screen figures | ☐ |
| 8.10 | Change a report's date range | `cfo@` | Figures update correctly | ☐ |

---

## 9 · Notifications & Realtime ✅

36 tables are published to realtime. Test **9.4–9.6 with two browsers side by
side**, logged in as different users.

| # | Step | Role | Expected | Result |
|---|---|---|---|---|
| 9.1 | Trigger an approval request | `accounts@` | Approver is notified | ☐ |
| 9.2 | Check the notification bell | approver | Unread count is correct | ☐ |
| 9.3 | Mark all as read | any | Count clears and stays cleared | ☐ |
| 9.4 | User A changes a lead; watch User B's screen | two users | Updates **without a refresh** | ☐ |
| 9.5 | User A approves; watch the queue on B's screen | two users | Item leaves B's queue live | ☐ |
| 9.6 | Disconnect the network, reconnect | any | Reconnects and catches up | ☐ |
| 9.7 | Mention a colleague in a comment | any | They are notified | ☐ |
| 9.8 | Check the notification respects permissions | any | Nobody is told about a file they cannot see | ☐ |

> **9.8 matters.** A notification that leaks a customer name to someone without
> access is a data breach even if they cannot open the file.

---

## 10 · Reports & Analytics ✅ *(will be empty until data exists)*

| # | Step | Role | Expected | Result |
|---|---|---|---|---|
| 10.1 | Open Analytics | `head.sales@` | Loads; figures match source screens | ☐ |
| 10.2 | Employee productivity report | `head.sales@` | Correct per-person figures | ☐ |
| 10.3 | Pending applications report | `head.ops@` | Matches the queues | ☐ |
| 10.4 | Legal / Technical / Credit reports | respective heads | Correct and scope-limited | ☐ |
| 10.5 | Revenue by product / lender / partner | `cfo@` | Dimension switch works | ☐ |
| 10.6 | Export any report | any permitted | CSV opens cleanly in Excel | ☐ |
| 10.7 | Run a report as a scoped role | `branch.indore@` | Sees **only** their branch | ☐ |

---

## 11 · Administration ✅

| # | Step | Role | Expected | Result |
|---|---|---|---|---|
| 11.1 | Create a user | `superadmin@` | Created; can log in | ☐ |
| 11.2 | Assign and remove roles | `superadmin@` | Menu and access change accordingly | ☐ |
| 11.3 | Suspend a user | `superadmin@` | They cannot log in | ☐ |
| 11.4 | Reactivate a user | `superadmin@` | Access restored | ☐ |
| 11.5 | Review the audit log | `auditor@` | Every admin action recorded | ☐ |
| 11.6 | Attempt to alter the audit log | `superadmin@` | **Refused** — append-only | ☐ |
| 11.7 | Change a system setting | `superadmin@` | Applies; recorded in audit | ☐ |
| 11.8 | Review the workflow configuration | `superadmin@` | Stages and transitions visible | ☐ |
| 11.9 | Open Admin as a non-admin | `rm1@` | **Refused** | ☐ |

---

## 12 · Security & Permissions ✅ — **do not skip**

This section is what separates UAT from a demo.

| # | Step | Role | Expected | Result |
|---|---|---|---|---|
| 12.1 | For each role, try 5 URLs outside their menu | every role | All refused | ☐ |
| 12.2 | View another branch's data | `branch.bhopal@` | Cannot see Indore | ☐ |
| 12.3 | View another RM's customer | `rm2@` | Refused | ☐ |
| 12.4 | Partner attempts to see another partner | `partner.sub@` | Refused | ☐ |
| 12.5 | Customer attempts to see another customer | `customer@` | Refused | ☐ |
| 12.6 | Open a document URL without a session | — | Refused | ☐ |
| 12.7 | Approve your own submission | any maker | Refused wherever segregation applies | ☐ |
| 12.8 | Escalate beyond your approval limit | any approver | Refused | ☐ |
| 12.9 | Confirm no customer PAN/Aadhaar is visible to an unrelated role | any | Not visible | ☐ |
| 12.10 | Check that a suspended user's session dies | `superadmin@` | Immediate | ☐ |

---

## 13 · Usability, Mobile & Accessibility ✅

**No browser testing has been performed on this system in any phase.** Every UI
claim to date is a claim about source code. This section is therefore the
highest-risk part of UAT — budget real time for it.

| # | Step | Expected | Result |
|---|---|---|---|
| 13.1 | Open every screen on a phone (360 px) | Usable, nothing clipped, no sideways scrolling | ☐ |
| 13.2 | Open every screen on a tablet (768 px) | Layout adapts | ☐ |
| 13.3 | Open every screen on a laptop (1366 px) | Layout adapts | ☐ |
| 13.4 | Tap every primary action on a phone | Targets big enough to hit accurately | ☐ |
| 13.5 | Complete a full lead entry on a phone | Achievable without frustration | ☐ |
| 13.6 | Navigate a form with the keyboard only | Reachable and submittable | ☐ |
| 13.7 | Check focus is always visible | Yes, on every control | ☐ |
| 13.8 | Check status is never colour-only | Icon or text accompanies colour | ☐ |
| 13.9 | Test in dark mode | Readable throughout | ☐ |
| 13.10 | Check every loading state | Skeletons, not blank screens | ☐ |
| 13.11 | Check every empty state | Explains what to do next | ☐ |
| 13.12 | Check every error message | Says what went wrong and what to do | ☐ |
| 13.13 | Test in Chrome, Edge, Safari and Firefox | Consistent | ☐ |
| 13.14 | Test on a slow connection | Degrades gracefully | ☐ |

> **13.11 note:** some dashboard tiles legitimately read "No data yet" —
> *Transactions*, *KYC Approved*, *Open Tickets*, and the employee task
> counters. No metric has been defined for these, so they show an honest empty
> state rather than a fabricated number. **Not a defect.** Tell us what these
> should measure and they will be wired.

---

## 14 · Data Integrity ✅

| # | Step | Expected | Result |
|---|---|---|---|
| 14.1 | Submit the same form twice quickly | One record, not two | ☐ |
| 14.2 | Two users edit the same record at once | Neither silently loses their work | ☐ |
| 14.3 | Check reference numbers across many records | Unique, no gaps that suggest loss | ☐ |
| 14.4 | Delete something with dependants | Refused or cascaded deliberately | ☐ |
| 14.5 | Enter amounts at the boundaries (0, min, max) | Handled per the product rules | ☐ |
| 14.6 | Enter dates at boundaries (today, past, future) | Validated sensibly | ☐ |
| 14.7 | Paste text with symbols, emoji, other scripts | Stored and displayed correctly | ☐ |
| 14.8 | Check every money figure for rounding | Correct to the paisa | ☐ |

---

## Sign-off

| Section | Testable | Pass | Fail | Blocked | Owner | Date |
|---|---|---|---|---|---|---|
| 1 · Authentication | ✅ | | | | | |
| 2 · Navigation & Access | ✅ | | | | | |
| 3 · Leads | ✅ | | | | | |
| 4 · Onboarding | ✅ | | | | | |
| 5 · Application Lifecycle | ⛔ | | | | | |
| 6 · Department Queues | Partial | | | | | |
| 7 · Commission & Payouts | ⛔ | | | | | |
| 8 · Finance & Accounts | Partial | | | | | |
| 9 · Notifications & Realtime | ✅ | | | | | |
| 10 · Reports | ✅ | | | | | |
| 11 · Administration | ✅ | | | | | |
| 12 · Security | ✅ | | | | | |
| 13 · Usability & Mobile | ✅ | | | | | |
| 14 · Data Integrity | ✅ | | | | | |

**UAT is accepted when:** every ✅ section passes, no Critical or High defect is
open, and the three blocked areas have been retested after master data is
loaded.

---

**Business Sign-off** _______________________  Date __________

**Technical Sign-off** ______________________  Date __________

---

## Appendix — What to do first

To unblock Sections 5, 6 and 7 in a single day:

1. Fill in `docs/templates/01`–`04` (categories, products, lenders, lender
   products).
2. **Confirm `is_cliff`** — cliff or marginal — in writing.
3. Fill in `docs/templates/05`–`06` with the real commission rates.
4. Run the loader per `docs/templates/README.md`.
5. Re-run Sections 5, 6 and 7.

Until step 3 happens, the commission engine will keep refusing to pay. That is
the system protecting you from paying partners a number nobody approved.
