# 62 — Commission Engine

**Phase 10 · Steps 4, 5**
Migration: `database/migrations/0043_commission_engine.sql`
Tests: `database/tests/financial_operations_test.sql` — F1–F6

---

## 1. ⚠ The engine ships with ZERO rates, deliberately

Every commission figure in the client's Phase 10 document is labelled
**"Example"**:

> **Percentage Based** — *Example:* Home Loan = 0.35%, LAP = 0.75%, Business Loan = 2.00%
> **Fixed Amount** — *Example* ₹5,000 per login, ₹10,000 per disbursement
> **Slab-wise** — *Example* ₹0–50 Lakh, ₹50 Lakh–1 Crore, ₹1–5 Crore, Above ₹5 Crore

The slab bands are given **with no rate attached to any of them**.

So `commission_rules` has no rows, and `calculate_commissions()` raises
`NO_COMMISSION_RULE` rather than falling back to a default. **F1 asserts this** —
it fails the build if rules are ever seeded, because a default rate would pay
partners an invented number and look authoritative doing it.

This is MB-01, the first entry in the missing-information register.

---

## 2. Rule resolution

`commission_rules` (Phase 04) carries exactly the ten dimensions the document
names under §Commission Calculation Engine:

> "Product, Lender, Branch, State, Partner Category, Employee Role, Loan Amount,
>  Disbursed Amount, Campaign, Effective Date"

`resolve_commission_rule()` finds the single applicable rule. A NULL scope
column means *"applies unless something more specific exists"*.

### Specificity is weighted by powers of two

| Dimension | Weight |
|---|---|
| Partner | 64 |
| Lender | 32 |
| Product | 16 |
| Campaign | 8 |
| Partner category / Designation | 4 |
| Product category | 3 |
| Partner tier / State | 2 |
| Org unit | 1 |

Powers of two so a narrow match can never be outvoted by several broad ones: a
partner-specific rule (64) beats product + lender + state combined (16+32+2=50).
Ties fall to `priority`, then to the most recently effective rule.

### Two things F2 asserts beyond specificity

- **Only APPROVED rules resolve.** `commission_rules.approval_status` carries
  the maker-checker required by §Financial Controls. A draft rate pays nobody.
- **Effective dating uses the DISBURSEMENT date, not today.** A payout computed
  now for a loan disbursed in March must use March's rate. That is the entire
  reason the table is effective-dated.

---

## 3. Calculation

| `calc_type` | Behaviour |
|---|---|
| `percentage` | `base × rate ÷ 100` |
| `fixed` | Flat amount |
| `slab` | Banded — see below |
| `campaign_bonus` | Either shape, whichever is configured |

`min_payout` / `max_payout` clamp the result when set.

### Cliff vs marginal — a ₹5,000 difference on the same loan

The documentation gives the bands but never says which reading applies:

- **CLIFF** — the whole amount at the matched band's rate
- **MARGINAL** — each portion at its own band's rate, like income tax

On ₹60 lakh with bands at 0.50% / 0.40%, **F3 asserts both exactly**:

```
cliff    60,00,000 × 0.40%                    = ₹24,000
marginal 50,00,000 × 0.50% + 10,00,000 × 0.40% = ₹29,000
```

`commission_rule_slabs.is_cliff` carries the choice per rule. It is **not
defaulted** — a guess here is worth lakhs at the boundaries across a portfolio.
MB-01 item 2.

---

## 4. Three kinds of earning

`calculate_commissions()` produces up to three per disbursement. They are
genuinely different things and are never conflated:

| Kind | Meaning |
|---|---|
| `lender_receivable` | What Borofirst **earns from** the lender |
| `partner_payable` | What Borofirst **pays** the sourcing partner |
| `employee_incentive` | What Borofirst **pays** the sourcing employee |

**The margin between the first and the rest is the business model, and no
document states it** (MB-01 item 5). So nothing assumes a relationship between
them — each resolves its own rule independently.

Idempotent: `uq_commission_earnings_live` prevents a second live earning for the
same (disbursement, beneficiary, kind), so re-running after a partial failure
tops up rather than duplicating. **F4 asserts this.**

---

## 5. Hierarchy override

Ref: Phase 12 documents a real four-level DSA hierarchy —
**National Master DSA → Regional Master DSA → Branch DSA → Individual DSA** —
and `partners.parent_partner_id` models it.

`calculate_hierarchy_overrides()` walks the chain upward, resolving a rule at
each level. **Whether a parent earns on a child's business, and at what rate, is
NOT documented** (MB-21), so it pays only where a rule exists and pays nothing
otherwise.

**F5 asserts both halves**: with no parent rule, zero overrides; with rules
configured, exactly two overrides at the correct amounts.

Safety: depth is capped at 5 (the documented hierarchy is 4 deep) and a `seen`
array blocks cycles. `partners_no_self_parent` stops the one-step case but not a
longer ring.

### ⚠ A correction to the brief

Phase 10 Step 5 asks for partner commission covering
*"DSA, BSM, ZSM, RSM, NSM, Referral, Channel Partner, Super Distributor"*.

Checked against all 29 documents:

| Named in brief | Reality |
|---|---|
| DSA, Referral, Channel Partner | ✅ Documented partner categories (Phase 12) |
| **BSM, ZSM, RSM, NSM** | ❌ **Employee sales roles**, not partners — Department Structure Manual: National Sales Manager → Zonal → Regional → Business → Area |
| **Super Distributor** | ❌ **Appears in zero documents** |

Treating employee sales roles as partner types would put staff into the partner
commission chain. They earn **incentives** (`employee_incentive`), which the
document lists separately. The engine keeps them distinct.

---

## 6. Tax — unconfigured by design

`commission_tax()` reads `settings` (`category='finance'`,
`key='commission_tax_rates'`). The row is seeded with **zero** rates and an
explicit note.

**MB-05**: Phase 10 §GST Management and §TDS Management list *what to track*.
Neither states a rate, a threshold, or which party invoices. Unknown:

1. TDS rate and section (194H is typical for commission)
2. The higher rate where no PAN is furnished
3. The threshold below which TDS is not deducted
4. Forward charge vs reverse charge
5. CGST+SGST vs IGST derivation

Zero is **visibly** wrong. An invented 18% GST / 5% TDS would be **invisibly**
wrong, would look authoritative on every payout statement, and would surface
only at a tax audit. **F4 asserts tax is zero and net equals gross.**

Rates are stored **per earning as applied**, so a future rate change never
retroactively alters a settled payout.

---

## 7. Approval, reversal, adjustment

| Function | Authority | Notes |
|---|---|---|
| `approve_commission` | `commissions.approve` | approve / dispute / cancel; reason required for the latter two |
| `reverse_commission` | `commissions.approve` | Writes a **contra entry**; reason mandatory |
| `adjust_commission` | `commissions.approve` | Standalone earning outside the rule engine |

### Reversal never mutates the original

A settled payout is a financial record. Editing it would destroy the audit trail
and make a historic statement irreproducible. So a reversal creates a **negative
earning** linked by `clawback_of_id`, and the original is marked `clawed_back`.

**F6 asserts** the contra is the exact negative, that it links to the original,
and that the original's `gross_amount` is unchanged.

> **Schema change required.** Phase 04 declared `gross_amount >= 0` and
> `net_amount >= 0`, which is right for an ordinary earning but forbids a contra
> entry. The constraints were **narrowed, not dropped**: negative is permitted
> only on a row that links to what it reverses. Storing reversals as positives
> and flipping the sign at read time would put the sign in every consumer, and
> the first report that forgot it would overstate commission paid.

### ⚠ Clawback has no automatic trigger — MB-03

The words *clawback*, *recovery*, *reversal* and *foreclosure penalty* appear
**nowhere in a commission context** across all 29 documents.

Standard DSA agreements claw back on foreclosure or early default within 6–12
months. If Borofirst's lender agreements contain such a clause — and they almost
certainly do — paying partners without provisioning for it creates a real
liability.

So reversal is **manual** with an explicit reason. No trigger fires it, because
the triggering condition is unknown: a guessed window would either claw back
money the partner is owed, or fail to recover money the business owes.

---

## 8. What the client must supply

| ID | Needed | Blocks |
|---|---|---|
| **MB-01** | Rate per product **per lender**; rate per slab band; cliff or marginal; tier differentials; Borofirst's own margin | All commission calculation |
| **MB-03** | Clawback clause, window, pass-through, reserve | Automatic recovery |
| **MB-05** | TDS rate/section/threshold; GST charge mechanism; place-of-supply rule | Every net payout figure |
| **MB-14** | Employee incentive formulas (categories are listed, formulas are not) | Staff incentives |
| **MB-21** | Master DSA override rate | Hierarchy commission |

Until MB-01 is answered, the engine is structurally complete and functionally
inert — the same posture as `approval_matrix` for credit (MB-02) and the lender
panel (MB-12).
