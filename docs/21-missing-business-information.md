# 21 — Missing Business Information

**Status: BLOCKING for production use of the finance and credit modules.**

The Phase 04 instruction was explicit: *"If business information is missing,
STOP. Document it instead of making assumptions."*

All 29 client documents were read in full. The schema in
`database/migrations/` structurally supports everything they describe. What
follows is every business rule that is **absent, illustrative-only, or
self-contradictory** across those documents, and therefore could not be
populated without inventing a number.

**Nothing in this register has been guessed.** Where a value is unknown, the
schema holds the shape and no row.

---

## Severity key

| | Meaning |
|---|---|
| 🔴 **Blocker** | Cannot go live without it; money or compliance is at risk |
| 🟠 **High** | Blocks a module from functioning correctly |
| 🟡 **Medium** | Workable with a default, but the default should be a client decision |

---

## 🔴 Blockers

### MB-01 · Commission rates and slab boundaries

**Where it should be:** Phase 10 §Partner Commission Structure.
**What the document says:**

> Percentage Based — **Example:** Home Loan = 0.35%, LAP = 0.75%, Business Loan = 2.00%
> Fixed Amount — **Example** ₹5,000 per login, ₹10,000 per disbursement
> Slab-wise — **Example** ₹0–50 Lakh, ₹50 Lakh–1 Crore, ₹1–5 Crore, Above ₹5 Crore

Every figure is explicitly labelled *"Example"*. The slab bands are given
without any rate attached to them.

**Still needed:**
1. Actual rate per product **per lender** (rates differ materially by lender).
2. Rate per slab band, and whether slabs are **cliff** (whole amount at the
   band rate) or **marginal** (each portion at its own rate). The schema
   supports both via `commission_rule_slabs.is_cliff`; the business answer
   changes payouts by lakhs at the boundaries.
3. Differential rates by partner tier (Bronze → Diamond).
4. Whether a Master DSA earns an **override** on sub-partner business, and at
   what rate. *(See also MB-21.)*
5. What Borofirst earns **from** the lender, as distinct from what it pays the
   partner — the margin is the business model and no document states it.

**Schema status:** `commission_rules`, `commission_rule_slabs` complete and
effective-dated. **Zero rows seeded.**
**Blocked until answered:** partner payouts, employee incentives, revenue
recognition, profitability reporting, the entire Finance module.

---

### MB-02 · Credit approval matrix — the two documents contradict each other

This is not a gap; it is a **conflict**, and it must be resolved by the client.

| Loan amount | *Borofirst required information 2* §9 | *Phase 5* §13 |
|---|---|---|
| Up to ₹25 Lakh | **Credit Executive** | **Credit Manager** |
| ₹25–75 Lakh | **Credit Manager** | **Senior Credit Manager** |
| ₹75 Lakh – ₹2 Crore | **Senior Credit Manager** | **Head – Credit** |
| Above ₹2 Crore | Head Credit / Bank Credit Committee | Credit Committee / Management |

The two ladders are offset by exactly one seniority level throughout. Under one
reading a Credit Executive may approve a ₹25 lakh file alone; under the other
they may approve nothing.

**Still needed:** which ladder is authoritative. If it is the second, the
Credit Executive role has no approval authority at all and the UI should not
offer it.

**Schema status:** `approval_matrix` holds thresholds as data with
`enforce_segregation`. **Zero rows seeded** — seeding either version would
encode a guess about who may commit the firm to a ₹25 lakh decision.

**Payout matrix by contrast is consistent** across documents (≤ ₹25,000 Finance
Manager; ₹25,001–₹1,00,000 CFO; above ₹1,00,000 MD/CFO) and can be seeded once
MB-01 is resolved.

---

### MB-03 · Commission clawback — entirely absent

**Searched:** all 29 documents. The words *clawback*, *recovery*, *reversal*
and *foreclosure penalty* appear **nowhere** in a commission context.

Standard DSA agreements claw back commission when a loan forecloses or the
borrower defaults within a defined window (commonly 6–12 months). If Borofirst's
lender agreements contain such a clause — and they almost certainly do — then
paying partners without provisioning for it creates a real liability.

**Still needed:**
1. Do lender agreements contain a clawback clause? Which lenders, what window?
2. Does Borofirst pass the clawback through to the partner?
3. Is it recovered from future payouts, invoiced separately, or absorbed?
4. Is a reserve withheld from each payout against future clawback?

**Schema status:** `commission_status` includes `clawed_back`;
`commission_earnings.clawback_of_id` and `clawback_reason_id` exist. **No
automatic trigger is implemented**, because the triggering condition is unknown.

---

### MB-04 · Lead duplicate detection and ownership

**Where it should be:** Phase 4 (lifecycle includes a "Duplicate Check" stage),
Phase 12 (partner lead submission), Phase 19 §6 (fraud controls).

All three require duplicate detection. **None defines the rule.**

**Still needed:**
1. **The dedupe key** — mobile? PAN? mobile *and* name? Families share mobile
   numbers; the schema therefore enforces uniqueness on PAN but only *indexes*
   mobile.
2. **The lookback window** — is a lead submitted 14 months ago still a duplicate?
3. **Ownership on conflict** — if Partner A submits a customer on Monday and
   Partner B submits the same customer on Wednesday, who owns the lead, and who
   is paid if it disburses? This is the single most common source of partner
   disputes in DSA operations.
4. Does a *walk-in* customer override an existing partner claim?

**Schema status:** `leads.is_duplicate` and `duplicate_of_lead_id` exist, with
supporting indexes on phone and PAN. Population is left to application logic,
which cannot be written until the rule exists.

---

### MB-05 · TDS and GST treatment

**Where it should be:** Phase 10 §GST Management, §TDS Management.
Both sections list *what to track*. Neither states a rate, threshold or rule.

**Still needed:**
1. TDS rate on partner commission, and the section applied (194H is typical for
   commission).
2. Higher TDS rate for partners who have not furnished a PAN.
3. Threshold below which TDS is not deducted.
4. GST: is Borofirst raising the invoice on the lender (forward charge), or is
   the lender self-invoicing (reverse charge)? This changes the entire flow.
5. CGST+SGST vs IGST determination — `invoices.place_of_supply` exists but the
   rule for deriving it is not stated.
6. Are partners without GST registration handled differently?

**Schema status:** `commission_earnings` stores `gst_rate`/`tds_rate` **per row
as applied**, so a future rate change never retroactively alters a settled
payout. `tax_registers` supports the statutory registers. **No rates configured.**

---

### MB-06 · Credit bureau licensing

**Where it should be:** the roadmap says *"CIBIL/Credit Bureau Integration
**(subject to licensing)**"* and Phase 17 §2 describes a configurable adapter.

**Still needed:** does Borofirst hold a credit institution / specified user
membership with CIBIL, Experian, CRIF or Equifax?

**Why it matters:** if not, Borofirst **cannot legally pull bureau reports
itself**. The credit workflow then changes fundamentally — eligibility is
assessed on declared data and the bureau pull happens at the lender after login.
That is a different product, not a configuration flag.

**Schema status:** `credit_bureau_reports` and `consents` support a compliant
pull. Whether it may be executed is a licensing question, not a technical one.

---

### MB-07 · Aadhaar eKYC authorisation

**Where it should be:** Phase 17 §1 — *"Aadhaar eKYC (through an authorized
provider)"*; roadmap — *"UIDAI-authorized through a licensed Authentication User
Agency/eKYC provider"*.

**Still needed:** which licensed AUA/KUA is contracted, and what the contract
permits Borofirst to store.

**Why it matters:** the schema deliberately stores **no full Aadhaar number
anywhere** — only `aadhaar_last4` and a provider reference. If the client
expects full Aadhaar storage, that is a compliance decision requiring explicit
sign-off, and the schema would need a documented change. It has not been made
silently in either direction.

---

## 🟠 High

### MB-08 · Document retention periods

Phase 15 requires a *"Document retention policy"*; Phase 19 requires
*"Document retention schedules"*. **No duration appears in any document.**

RBI DSA guidelines, the DPDP Act, PMLA and individual lender agreements each
impose different minimums.

**Still needed:** retention period per document category; whether it runs from
upload, disbursement or closure; legal-hold triggers.

**Schema status:** `documents.retention_until`, `is_legal_hold` exist. **Nothing
is purged.** Storage therefore grows without bound (~585 GB/year at the volumes
in `20-storage-architecture.md` §8).

---

### MB-09 · Lead scoring rules

Phase 4 §9 gives parameter **weights** summing to 100 (CIBIL 20, Income 20,
Property 15, Documents 15, Employment Stability 10, Existing Relationship 10,
Loan Amount 10) and grade bands (A 90–100, B 75–89, C 60–74, D below 60).

It does **not** say how points are awarded *within* a parameter. What CIBIL
score earns 20 points versus 10 versus 0? What income? What property type?

**Schema status:** `lead_score_parameters` and `lead_scores` model the weights
and per-parameter awards with a `basis` field for auditability. The scoring
function cannot be written.

---

### MB-10 · Partner tier criteria and benefits

Phase 12 defines five tiers with qualitative descriptions only — *"New Partner"*,
*"Consistent Business"*, *"High Performance"*, *"Strategic Partner"*,
*"National Partner"*.

Benefits are equally unquantified: *"Better commission slabs, Priority support,
Faster payouts, Exclusive campaigns, Dedicated relationship manager."*

**Still needed:** the numeric thresholds for each tier (disbursed volume? case
count? over what period?), the review cadence, demotion rules, and the actual
commission uplift per tier.

---

### MB-11 · Working-day definition — an assumption is currently encoded

**This one is flagged because a choice was unavoidable.**

Every documented SLA is in *working* days. `add_working_days()` in migration
0019 currently treats **Saturday and Sunday as non-working**.

Many Indian financial services firms work a six-day week, or alternate
Saturdays. If Borofirst does, **every SLA in the system is currently
miscalculated** — a "3 working day" legal review would be given ~4.2 calendar
days too many.

**Still needed:** the working week, per branch if it varies.
**Schema status:** `working_hours` supports per-branch, per-day configuration
and is the correct place for the answer. The function's weekend assumption
should be replaced with a lookup against it once the answer is known.

---

### MB-12 · Empanelled lender panel and real credit policies

The roadmap claims *"100+ Banks, HFCs, NBFCs and Insurance Partners"* and
*"300+ Eligibility Rules"*. No lender is named anywhere; no actual FOIR, LTV,
CIBIL cutoff, or age limit is given for any lender.

**Still needed:** the empanelled list at go-live, with per-lender/per-product
policy sheets.

**Schema status:** `lenders`, `lender_products`, `lender_coverage`,
`eligibility_rules` are complete and effective-dated. Without real policies the
lender recommendation engine has nothing to match against — it is the core of
Phase 5 and cannot function.

---

### MB-13 · Product go-live scope

Phase 2 enumerates ~180 products (20 Home Loan, 18 LAP, 20 Business Loan, 12
Personal Loan, plus vehicle, education, gold, professional, agriculture, working
capital, project finance, credit cards, insurance, government schemes).

**Still needed:** which are live on day one. Building document checklists,
eligibility rules and commission rules for 180 products before validating one
end-to-end is a poor sequencing decision.

**Recommendation:** start with Home Loan (HL-01 Purchase), LAP-01 and BL-01.

---

### MB-14 · Employee incentive formulas

Phase 10 and Phase 11 list incentive *types* — login, sanction, disbursement,
revenue, cross-sell, team, branch, quarterly and annual bonus — for every
department. **No amount or formula for any of them.**

Phase 11 additionally lists per-department KPIs (File Quality Bonus, TAT Bonus,
Approval Ratio Bonus…) with no measurement definition.

---

### MB-15 · Insurance regulatory posture

Products include Life, Health and General insurance, and the signed development
agreement calls the system a *"Finance & Insurance Management Portal"*.

**Still needed:** is Borofirst an IRDAI **Corporate Agent** or a **Broker**?
The two carry different regulatory regimes, different commission caps, and
different restrictions on how many insurers may be represented. Insurance
commission may not be modelled the same way as loan commission.

---

## 🟡 Medium

### MB-16 · Organisational reality

The Department Structure Manual defines 12 departments but marks **IT** and
**Compliance & Audit** as *"(Recommended Addition)"* — i.e. proposed, not
existing. The sales hierarchy spans 13 levels (NSH → NSM → ZSM → RSM → BSM →
ASM → BrSM → TL → SRM → RM → SO → FSE → Telecaller), and the org chart shows
only North, South and East zones (no West or Central).

**Still needed:** current headcount, which levels are actually filled, and the
real branch list. A 13-level hierarchy modelled for a 30-person firm produces
an unusable UI.

---

### MB-17 · Number series formats

No document specifies the format of lead, application, invoice, payout or
customer numbers.

**Still needed:** prefix, padding, whether numbering resets per financial year,
and whether it is per-branch.
**Schema status:** `number_series` supports all of these; `next_business_number()`
allocates transactionally. No series seeded.

---

### MB-18 · Cash salaried — accepting lenders

*"Borofirst required information 2"* §D describes the Cash Salaried programme in
detail and closes with: *"Availability of cash salaried programs depends
entirely on the lender's underwriting policy."*

**Still needed:** which empanelled lenders accept it, and under what conditions.

---

### MB-19 · Corporate structure and currency

- `companies` is modelled as a table. Is there one legal entity, or a group?
- INR is assumed throughout. An **NRI Home Loan** product exists — is any
  foreign-currency handling required, or is it INR-only with overseas income
  documents?

---

### MB-20 · SLA values are stated inconsistently

TATs appear in Phase 4, 6, 7, 8, 9 and 14 with overlapping and occasionally
differing values, and every document notes they *"should be configurable by
product and lender"*.

**Still needed:** one authoritative table of SLA targets per stage, product and
lender. The schema stores them per `workflow_stage` and per `lender_product`;
which values are authoritative is a business decision.

---

### MB-21 · Master DSA override commission

`partners.parent_partner_id` and `partner_hierarchy_closure` model the Master
DSA → Branch DSA network, and Phase 12 describes the hierarchy — but no document
states whether a Master DSA **earns an override** on its sub-partners' business.

**Still needed:** yes/no, and if yes the rate and whether it is deducted from
the sub-partner's share or paid additionally by Borofirst.

---

### MB-22 · Cross-sell trigger rules

The signed agreement lists *"Cross-selling automation"* in scope. Phase 13 lists
candidate products. No document states what **triggers** a cross-sell
opportunity, who it is assigned to, or how the resulting commission is
attributed between the original RM and the cross-selling RM.

**Schema status:** `cross_sell_opportunities` exists with `origin` and
`rule_note`. No rules configured.

---

### MB-23 · Rejection reasons for Legal and Technical are inferred

*Raised in Phase 09.*

The documents describe risk grades (L1–L4, T1–T4) and outcomes, but never
enumerate the **reasons** a property may be declined. Phase 09 seeded twelve
codes as the minimum set implied by the scrutiny checklist: `TITLE_DEFECT`,
`ENCUMBRANCE`, `LITIGATION`, `UNAPPROVED_CONSTRUCTION`, `NON_MARKETABLE`,
`VALUATION_SHORTFALL`, `BLACKLISTED_PROPERTY`, three query codes and two hold
codes.

These are **inferred, not sourced.** They appear in every rejection dropdown and
in `report_legal()` / `report_technical()`, so a wrong vocabulary distorts the
decline analysis permanently.

**Still needed:** the client's own list of decline reasons for each department.

**Schema status:** seeded in `0042`, marked here for correction.

---

### MB-24 · Required title chain period is not stated

*Raised in Phase 09.*

`legal_reviews.chain_years_verified` captures how many years of title chain the
advocate traced, but **no source document states the required minimum**. Thirty
years is the common Indian standard; it appears nowhere in the 29 documents.

Nothing validates the field, so a 12-year chain and a 30-year chain are
currently indistinguishable to the system.

**Still needed:** the minimum chain period, and whether it varies by property
type or by lender.

**Schema status:** column exists, unvalidated by design.

---

### MB-25 · No valuation or construction-deviation tolerance

*Raised in Phase 09.*

Two thresholds that every lender has, and no document states:

1. **Valuation shortfall.** How far may the assessed market value fall below the
   declared value before the file is reworked or declined?
2. **Construction deviation.** How far may actual construction depart from the
   sanctioned plan before `UNAPPROVED_CONSTRUCTION` applies?

Both values are captured (`market_value` vs `property_value`;
`construction_stage_percent`, `building_plan_approved`). Neither is checked,
because any number chosen would be invented.

**Consequence:** `record_valuation()` writes the assessed value onto the
application and recomputes LTV, but nothing flags a shortfall. The officer sees
the numbers and decides unaided.

**Still needed:** both tolerances, and whether they are Borofirst policy or
per-lender.

---

### MB-26 · Customer correction turnaround is not stated

*Raised in Phase 09.*

When a document is rejected or a deficiency raised, the customer is asked to
supply a correction. **No document gives a response window.**
`raise_deficiency()` defaults to 48 hours, converted to working days via
`add_working_days()` — an assumption, and one that drives
`escalate_overdue_deficiencies()`.

**Still needed:** the expected customer turnaround, and what happens when it
expires — escalate only, or auto-decline the file?

**Note:** this compounds with **MB-11** (working week). If Borofirst works
Saturdays, every deficiency due date is roughly a day per week generous.

---

### MB-27 · DTI is requested but never defined

*Raised in Phase 10.*

The Phase 10 brief asks Finance to assess **DTI (debt-to-income)**. The client
documentation never mentions it — Phase 5 specifies **FOIR** and **LTV** only,
and gives thresholds for neither (see MB-02's neighbours).

`finance_file_summary()` therefore **derives and displays** DTI from stored
figures but **enforces no threshold**, because none exists to enforce.

**Still needed:** is DTI actually used at Borofirst, or was it named in the
brief by analogy? If used: the threshold, and whether it differs by product or
lender.

---

### MB-28 · "MD / CFO" — either, or both?

*Raised in Phase 10.*

Phase 10 §Payout Approval Matrix gives the top band as:

> Above ₹1,00,000 — **MD / CFO**

**The schema cannot express "either of these two."**
`approval_steps.role_id` holds a single role, and `uq_approval_matrix` permits
one authority per (activity, level, amount band). Both available encodings say
something the document does not:

| Encoding | What it actually means |
|---|---|
| Two rows, same level | Collapses — only one survives the unique index |
| Two rows, levels 1 and 2 | **Both** must approve, sequentially |

Nothing indicates dual sign-off, and requiring two named people would stall
every payout above ₹1 lakh. **Seeded with MD alone** — the authority the
document names first — and recorded here rather than resolved by guessing.

**Still needed:** which is intended.
- *Either may approve* → needs a role-group mechanism on `approval_steps`.
- *Both must approve* → one line: add CFO at level 2.

**Note:** the lower two bands are seeded exactly as written and need no
confirmation. Deployed and verified on `pdvsmxnznbubsbgdcdjy`.

---

### MB-29 · Financial reason codes are inferred

*Raised in Phase 10.*

As with MB-23 for Legal/Technical, the documentation never enumerates reasons
for a commission dispute, a payout rejection or a clawback. Eleven codes were
seeded as the minimum set the documented workflow implies —
`LOAN_FORECLOSED`, `EARLY_DEFAULT`, `LENDER_REVERSAL`, `CALCULATION_ERROR`,
`DUPLICATE_PAYMENT`, `RATE_MISMATCH`, `MISSING_INVOICE`,
`BANK_DETAILS_INVALID`, `PAN_NOT_FURNISHED`, and two hold codes.

These appear in every rejection dropdown and in the commission reports, so a
wrong vocabulary distorts the analysis permanently.

**Still needed:** the client's own list.

---

### MB-30 · "Partially Paid" and "Refunded" payment statuses

*Raised in Phase 10.*

The brief's Step 8 lists payment statuses including **Partially Paid** and
**Refunded**. Neither is in the `payout_status` enum, and neither appears in the
client documentation.

As built:
- A **partial settlement** is two payouts, not one row with a running balance —
  so each transfer keeps its own UTR. A single row with a balance loses the bank
  references, which is what reconciliation depends on.
- A **refund** is a contra ledger entry, not a status.

**Still needed:** confirmation that this modelling is acceptable, or the
business rule that requires the statuses instead.

---

### MB-31 · Customer refunds are undefined

*Raised in Phase 10.*

Step 3 lists "Refunds" under the Accounts Department. No document states what
triggers a refund to a customer, which account it is drawn from, who approves
it, or whether it relates to processing fees, insurance premiums or something
else.

`record_adjustment()` can post one, but nothing automates it.

**Still needed:** the refund scenarios, the approval authority, and the ledger
accounts involved.

---

### MB-32 · The brief's partner list contradicts the documentation

*Raised in Phase 10.*

Phase 10 Step 5 asks for partner commission covering
*"DSA, BSM, ZSM, RSM, NSM, Referral, Channel Partner, Super Distributor"*.

Checked against all 29 documents:

| In the brief | Reality |
|---|---|
| DSA, Referral, Channel Partner | ✅ Documented partner categories (Phase 12) |
| **BSM, ZSM, RSM, NSM** | ❌ **Employee sales roles** — Department Structure Manual: National Sales Manager → Zonal → Regional → Business → Area Sales Manager |
| **Super Distributor** | ❌ **Appears in no document at all** |

This matters structurally: employees earn `employee_incentive`, partners earn
`partner_payable`, and the two have different tax treatment, different approval
paths and different beneficiaries. Putting sales staff into the partner
commission chain would misclassify staff remuneration as partner commission.

**Still needed:** confirmation that the brief's list was written loosely, and
whether "Super Distributor" is a real partner tier that the documentation
omits.

---

## Summary

| Severity | Count | Items |
|---|---|---|
| 🔴 Blocker | 7 | MB-01 … MB-07 |
| 🟠 High | 8 | MB-08 … MB-15 |
| 🟡 Medium | 7 | MB-16 … MB-22 |
| 🟠 High *(Phase 09)* | 3 | MB-23, MB-25, MB-26 |
| 🟡 Medium *(Phase 09)* | 1 | MB-24 |
| 🔴 Blocker *(Phase 10)* | 1 | MB-32 |
| 🟠 High *(Phase 10)* | 3 | MB-28, MB-29, MB-31 |
| 🟡 Medium *(Phase 10)* | 2 | MB-27, MB-30 |
| **Total** | **32** | |

### Phase 10 did not add new blockers — it hit the existing ones

MB-01 (commission rates), MB-03 (clawback), MB-05 (TDS/GST) and MB-14 (employee
incentives) were all raised in Phase 02 and all block Phase 10 directly. The
commission engine is complete and **inert**: `calculate_commissions()` raises
`NO_COMMISSION_RULE` for every disbursement until real rates are configured.

**One financial rule WAS documented and is now live**: the payout approval
matrix (₹25,000 / ₹1,00,000 thresholds), seeded in `0046_finance_config.sql`.

### Two findings that need a decision, not just an answer

1. **MB-02 is a contradiction between two client documents**, not an omission.
   Someone at Borofirst must choose which credit approval ladder is real.
2. **MB-11 is an assumption currently encoded in shipped code.** The working-day
   function treats Saturday as a holiday. If Borofirst works Saturdays, every
   SLA target in the system is wrong until this is corrected.

### Recommended sequence

1. Resolve the 7 blockers — they gate the Finance and Credit modules entirely.
2. Confirm MB-11 before any SLA is measured against staff performance.
3. Narrow MB-13 to three products for the first end-to-end build.
4. Treat MB-06 and MB-07 as legal/licensing workstreams; they may take longer
   than the software.
