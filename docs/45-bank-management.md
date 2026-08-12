# 45 — Bank / NBFC / HFC Management

Phase 08 · Step 4
Ref: Phase 7 "Lender Master"; Phase 20 §5 "Lender Configuration"

---

## 1. Structure (built in Phase 04, surfaced in Phase 08)

| Table | Holds |
|---|---|
| `lenders` | Bank / HFC / NBFC / insurance master, empanelment, portal URL |
| `lender_products` | Per-product commercial terms and policy caps |
| `lender_contacts` | National / Regional / Local RM, escalation levels |
| `lender_coverage` | State and city serviceability |

`lender_type` enum: `bank`, `hfc`, `nbfc`, `insurance`, `fintech` — covering
Step 4's "Banks, NBFC, HFC".

---

## 2. What `lender_products` carries

Every field Phase 7 §"Lender Master" and Phase 20 §5 name:

| Concern | Columns |
|---|---|
| Amount / tenure | `min_amount`, `max_amount`, `min_tenure_months`, `max_tenure_months` |
| Policy caps | `max_ltv_percent`, `max_foir_percent`, `min_cibil_score`, `min_age_years`, `max_age_years`, `min_business_vintage_months` |
| Pricing | `interest_rate_min/max`, `processing_fee_percent`, `processing_fee_min/max`, `legal_charges`, `technical_charges` |
| TAT | `login_to_sanction_tat_days`, `sanction_to_disbursement_tat_days` |
| Requirements | `requires_legal_review`, `requires_technical_review` |
| Validity | `effective_from`, `effective_to` |

**Effective-dated.** A rate change supersedes rather than overwrites, so a
sanction recorded last quarter remains explainable against the terms in force
that day.

---

## 3. Relationship managers

`lender_contacts.contact_role` covers the documented roles: `national_rm`,
`regional_rm`, `local_rm`, `credit`, `legal`, `technical`, `operations`, and
`escalation_l1` … `escalation_l3`.

Contacts are geographically scoped (`state_id`, `city_id`, `org_unit_id`), so a
branch resolves *its* RM rather than a national contact list — which is the
practical need when a file stalls.

---

## 4. Read API

```sql
-- Catalogue for the Banking screens
select * from v_lender_catalogue;

-- Who can take this product, at this amount, in this city?
select * from eligible_lenders_for(:product_id, :amount, :city_id, :state_id);

-- Scorecard
select * from lender_performance('2026-05-01', '2026-08-01');
```

`eligible_lenders_for()` filters by empanelment, product mapping, effective
dates, amount band and coverage — ordered by lowest indicative rate. Where a
lender has no `lender_coverage` rows it is assumed serviceable, because absence
of coverage data should not silently hide a lender.

---

## 5. ⚠ No lender is seeded

**This is the significant gap in Phase 08, and it is a documentation gap, not an
implementation one.**

The roadmap claims *"100+ Banks, HFCs, NBFCs and Insurance Partners"* and
*"300+ Eligibility Rules"*. Across all 29 business documents:

- **No lender is named.** Not one.
- **No FOIR, LTV, CIBIL cutoff, age limit or vintage requirement** is stated for
  any lender.
- **No processing fee or interest rate** is given.
- Phase 5 §10 shows a lender-match table with percentages (98%, 95%, 90%) but
  labels the lenders "Bank A", "Bank B", "NBFC C" — placeholders.

Seeding invented lenders would put fictional credit policy into a production
system, where it would look authoritative in every eligibility check and lender
recommendation.

### What that means operationally

| Function | Behaviour today |
|---|---|
| `v_lender_catalogue` | Empty |
| `eligible_lenders_for()` | Returns nothing |
| `recommend_lenders()` | Writes zero recommendations |
| `submit_to_lender()` | Works — but there is no lender to submit to |
| `lender_performance()` | Empty |

The Credit module's lender-matching step is therefore **structurally complete
and functionally inert** until real lenders are loaded.

Tracked as **MB-12**.

---

## 6. What is needed from the client

1. The empanelled lender list at go-live — name, type, agreement date.
2. Per lender, per product: amount band, tenure band, max LTV, max FOIR, min
   CIBIL, age limits, business vintage.
3. Pricing: interest rate range, processing fee, legal and technical charges.
4. TAT commitments: login → sanction, sanction → disbursement.
5. RM contacts with geographic scope and the escalation ladder.
6. State / city serviceability where it is not national.

Loading this is configuration — `INSERT` statements against tables that already
exist and are already tested. No code change.

---

## 7. Onboarding a lender, once the data exists

```sql
-- 1. Master
insert into lenders (code, name, lender_type, is_empanelled, empanelled_on,
                     login_portal_url, agreement_valid_till)
values ('HDFC', 'HDFC Bank Ltd', 'bank', true, '2026-01-15',
        'https://...', '2027-01-14');

-- 2. Product terms, effective-dated
insert into lender_products (lender_id, product_id, min_amount, max_amount,
                             max_ltv_percent, max_foir_percent, min_cibil_score,
                             interest_rate_min, processing_fee_percent,
                             login_to_sanction_tat_days, effective_from)
values (:lender, :home_loan, 500000, 50000000, 80, 55, 700, 8.50, 0.50, 7,
        current_date);

-- 3. RM contacts
insert into lender_contacts (lender_id, contact_role, full_name, phone,
                             state_id, escalation_level, is_primary)
values (:lender, 'regional_rm', 'A. Sharma', '9800000000', :mp_state, 1, true);

-- 4. Coverage
insert into lender_coverage (lender_id, state_id, is_serviceable)
values (:lender, :mp_state, true);
```

`recommend_lenders()` and `eligible_lenders_for()` start returning results
immediately — no deployment.
