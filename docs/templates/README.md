# Master Data Import Templates

These eight CSVs are how master data enters Borofirst. They exist because
**the system ships with no products, no lenders and no commission rates** —
not as an oversight, but because those are the client's numbers and the
platform will not invent them.

Fill in the files, run the loader, done.

---

## What is already loaded

| Data | State |
|---|---|
| **36 states / UTs** with GST state codes | ✅ Loaded — public reference data, nothing to supply |
| **4 Madhya Pradesh districts + cities** | ✅ Loaded — the documented operating footprint |
| **73 document types** | ✅ Loaded |
| Everything below | ⬜ **Awaiting client input** |

---

## The files, in load order

Order matters — later files reference earlier ones by code.

| # | File | Feeds | Blocked on |
|---|---|---|---|
| 01 | `01_product_categories.csv` | `product_categories` | — |
| 02 | `02_products.csv` | `products` | 01 |
| 03 | `03_lenders.csv` | `lenders` | — |
| 04 | `04_lender_products.csv` | `lender_products` | 02, 03 |
| 05 | `05_commission_rules.csv` | `commission_rules` | 02, 03 · **MB-01** |
| 06 | `06_commission_rule_slabs.csv` | `commission_rule_slabs` | 05 · **MB-01** |
| 07 | `07_geography_districts_cities.csv` | `districts`, `cities` | — |
| 08 | `08_pincodes.csv` | `pincodes` | 07 |

---

## How to fill them in

**Rows whose first column starts with `#` are examples and are skipped.**
Delete them or leave them; either way they are never imported. They are
column-complete so that a spreadsheet program opens the file cleanly.

**Blank means "not supplied"**, and every optional column may be left blank.
Blank and whitespace are treated identically.

**Booleans** are `TRUE` / `FALSE`. **Dates** are `YYYY-MM-DD`.
**Percentages are percentages** — `8.5` means 8.5%, not 0.085.
**Amounts are rupees**, no commas, no symbol: `5000000` not `₹50,00,000`.

### Controlled vocabularies

Values outside these lists are rejected by the database.

| Column | Allowed values |
|---|---|
| `lender_type` | `bank` · `hfc` · `nbfc` · `insurance` · `fintech` |
| `rule_kind` | `lender_receivable` · `partner_payable` · `employee_incentive` |
| `calc_type` | `percentage` · `fixed` · `slab` · `campaign_bonus` |
| `base` | `disbursed_amount` · `sanctioned_amount` · `loan_amount` · `processing_fee` · `net_revenue` |
| `trigger_event` | `login` · `sanction` · `disbursement` · `payout_received` · `month_end` · `quarter_end` · `year_end` |
| `partner_tier` | `bronze` · `silver` · `gold` · `platinum` · `diamond` |

### Rules the database enforces

These will stop the import with a named error rather than accept bad data.

| Rule | Where |
|---|---|
| `is_empanelled=TRUE` requires `empanelled_on` | 03 |
| `max_amount >= min_amount`; `max_tenure >= min_tenure` | 02, 04 |
| `min_cibil_score` between 300 and 900 | 04 |
| `max_ltv_percent` / `max_foir_percent` between 0 and 100 | 04 |
| `interest_rate_max >= interest_rate_min` | 04 |
| `effective_to >= effective_from` | 04, 05 |
| `calc_type=percentage` requires `rate_percent`; `fixed` requires `fixed_amount` | 05 |
| Each slab needs `rate_percent` **or** `fixed_amount`; `to_amount > from_amount` | 06 |
| Pincode must match `^[1-9][0-9]{5}$` — six digits, not starting with 0 | 08 |

---

## Two decisions worth making deliberately

### 1. Commission rule specificity

Leave `lender_code`, `product_code` or `partner_tier` **blank** to make a rule
apply more broadly. When several rules match a transaction, the engine picks
the **most specific** one — partner beats lender beats product beats category.

That means a blank column is not "any value is fine", it is "this rule is the
fallback". A rule with every column blank is the catch-all and will apply
wherever nothing more specific exists.

Full resolution order: `docs/61-commission-engine.md`.

### 2. Cliff versus marginal slabs — `is_cliff`

This is the single most consequential flag in these files, and the two
readings give materially different money on the same loan:

| `is_cliff` | Meaning | On ₹60,00,000 |
|---|---|---|
| `TRUE` | The **whole** amount pays at the band's rate | **₹24,000** |
| `FALSE` | **Marginal** — each band's rate applies only to its own slice | **₹29,000** |

A ₹5,000 difference per file, in one direction, forever. Confirm which the
client means before loading, and confirm it in writing.

---

## Running the loader

The loader reads the CSVs from **your** working directory, so run it from
here. (`\copy` in psql performs no variable substitution on the path — this is
why the directory cannot simply be passed as an argument.)

```bash
cd docs/templates
psql "$CONN" -v ON_ERROR_STOP=1 -f ../../database/seed/0002_import_master_data.sql
```

It prints a count per table when it finishes.

**Re-running is safe.** Every row is keyed on its natural code and updated in
place, so correcting a typo and re-running fixes the row rather than
duplicating it. The one exception is slabs: all bands for a rule are deleted
and re-inserted together, because a half-updated slab table would silently
change every future calculation.

**It is all-or-nothing.** The whole import is one transaction. Any error rolls
back everything, so a partial load cannot leave the system half-configured.

### If it fails

Errors name the offending value:

```
ERROR:  Unknown category_code in 02_products.csv: NOSUCHCAT
ERROR:  Unknown lender_code in 05_commission_rules.csv: HDFC2
ERROR:  new row for relation "lenders" violates check constraint
        "lenders_empanelment_consistency"
```

Fix the named cell and run again. Nothing was written.

---

## Until 05 and 06 are filled in

The commission engine **refuses to calculate any payout** and the loader ends
with a warning saying so. This is deliberate and is asserted by test F1 in
`database/tests/financial_operations_test.sql`: the build fails if placeholder
rates are ever seeded.

Every commission figure in the client documentation to date is labelled
"Example". They cannot be used. **MB-01** has been open since Phase 02 and
gates commissions, payouts and the revenue dashboard.
