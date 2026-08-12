# 17 — Database Schema

**Borofirst Services Private Limited — Enterprise Corporate DSA Platform**
Phase 04 deliverable · PostgreSQL 17 / Supabase
Status: **complete and validated against a live PostgreSQL 17.2 instance**

---

## 1. Verified build

Every migration in `database/migrations/` was applied to a real PostgreSQL 17.2
server, from an empty database, in filename order, with `ON_ERROR_STOP=1`.

| Metric | Count |
|---|---|
| Tables | **160** (154 `public`, 6 `audit`) |
| Enum types | **61** |
| Indexes | **564** |
| Foreign keys | **600** |
| CHECK constraints | **300** |
| RLS policies | **319** |
| Triggers | **168** |
| Functions | **285** |
| Migration failures | **0** |

Tables with RLS **enabled and forced**: 160 / 160.
Tables with zero policies (i.e. unreachable): 0.

`database/tests/rls_smoke_test.sql` additionally proves at runtime: closure-table
maintenance, reporting-cycle rejection, stage-history generation, disbursement
roll-up, field-level audit capture, double-entry balance enforcement, gapless
number allocation, the soft-delete guard, and RLS deny-by-default plus positive
access for both a super admin and an assigned relationship manager.

### Applying the migrations

```bash
# Supabase — skip 0000, which only exists for local validation
for f in database/migrations/0[1-9]*.sql database/migrations/00[1-9]*.sql; do
  psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f "$f"
done

# Local PostgreSQL — include 0000, which stubs auth.* and storage.*
psql -d borofirst -v ON_ERROR_STOP=1 -f database/migrations/0000_local_validation_shim.sql
```

> `0000_local_validation_shim.sql` creates `auth.users`, `auth.uid()`,
> `storage.buckets` and the `anon`/`authenticated`/`service_role` roles.
> Supabase already provides all of these. **Never apply 0000 to Supabase.**

---

## 2. Design principles

### 2.1 Enum vs lookup table — the governing decision

The business documentation repeatedly requires policy change *without* a
deployment (Phase 3 Master Setup; Phase 20: *"No software deployment should be
required for policy changes"*). That single requirement determines the shape of
the whole schema:

| | PostgreSQL `enum` | Lookup table |
|---|---|---|
| **Used for** | Fixed state machines the application branches on | Every business-configurable domain |
| **Examples** | `application_stage`, `payout_status`, `kyc_status`, `credit_risk_grade` | products, lenders, lead sources, document types, departments, roles, reason codes, partner categories |
| **Changing a value** | `ALTER TYPE` + code change + release | An INSERT by an administrator |

61 enums encode genuine state machines. Everything an administrator might
plausibly want to add on a Tuesday afternoon is a row.

### 2.2 Conventions applied uniformly

| Concern | Decision |
|---|---|
| Primary keys | `uuid` + `gen_random_uuid()`. Exception: `audit.record_changes` and `audit.api_logs` use `bigserial` — highest-volume tables, and a monotonic key materially helps insert throughput and future partitioning |
| Timestamps | `timestamptz` everywhere. Never naked `timestamp` |
| Money | `numeric(18,2)`. Never float |
| Percentages | `numeric(7,4)`; commission rates `numeric(9,6)` (basis-point precision) |
| Soft delete | `deleted_at timestamptz`, with **partial** unique indexes `WHERE deleted_at IS NULL` so deleting a record frees its business key for reuse |
| Audit columns | `created_at`, `updated_at`, `created_by`, `updated_by` |
| `updated_at` | Maintained by trigger on all 100+ tables that carry it — never trusted from the client |

### 2.3 Data minimisation on identity documents

Phase 19 §3 classifies Aadhaar as *Restricted*. Accordingly:

- **The full Aadhaar number is not stored anywhere in this schema.**
  `customer_kyc` / `partner_kyc` / `employees` hold `aadhaar_last4` plus the KYC
  provider's transaction reference, which is not itself an identity document.
- `watchlists` entries of type `aadhaar_hash` store a **salted hash**, so
  duplicate detection works without retaining the identifier.
- PAN **is** stored — it is the invoicing identity and is required on every
  bureau pull and commission invoice — and is uniquely indexed per live
  customer/partner, which implements the documented duplicate-PAN fraud control.
- Credit bureau report **payloads** are never stored in a column; the PDF lives
  in the `kyc` bucket and only the decisioning fields are extracted into
  `credit_bureau_reports`.

---

## 3. Module map

| # | Migration | Domain | Key tables |
|---|---|---|---|
| 0001 | Extensions & enums | — | 61 enum types, `pgcrypto`, `pg_trgm`, `btree_gist` |
| 0002 | Core / org / RBAC | Phase 20 | `companies`, `org_units`, `org_unit_closure`, `departments`, `designations`, `users`, `roles`, `permissions`, `role_permissions`, `user_roles`, `employees`, `employee_hierarchy_closure`, `user_devices` |
| 0003 | Geography & masters | Phase 3 | `states`, `districts`, `cities`, `pincodes`, `constitutions`, `occupations`, `industries`, `property_types`, `income_programs`, `lead_sources`, `campaigns`, `document_categories`, `document_types`, `holidays`, `working_hours`, `reason_codes` |
| 0004 | Products & lenders | Phase 2, 7 | `product_categories`, `products`, `product_variants`, `eligibility_parameters`, `eligibility_rules`, `document_requirements`, `lenders`, `lender_contacts`, `lender_products`, `lender_coverage` |
| 0005 | Partners | Phase 12 | `partner_categories`, `partners`, `partner_hierarchy_closure`, `partner_kyc`, `partner_bank_accounts`, `partner_agreements`, `partner_product_mappings`, `partner_certifications`, `partner_performance_snapshots` |
| 0006 | Customers | Phase 13 | `customers`, `customer_addresses`, `customer_employments`, `customer_kyc`, `customer_liabilities`, `customer_relations` |
| 0007 | Leads & CRM | Phase 4 | `leads`, `lead_assignments`, `activities`, `followups`, `lead_score_parameters`, `lead_scores` |
| 0008 | LOS | Phase 14, 6 | `applications`, `application_resubmissions`, `application_applicants`, `application_stage_history`, `application_assignments`, `application_queries`, `application_query_responses` |
| 0009 | Credit | Phase 5 | `credit_bureau_reports`, `income_assessments`, `banking_analyses`, `credit_assessments`, `lender_recommendations`, `policy_deviations`, `watchlists` |
| 0010 | Property / Legal / Technical | Phase 8, 9 | `properties`, `application_properties`, `property_owners`, `panel_vendors`, `legal_reviews`, `technical_reviews`, `technical_review_photos` |
| 0011 | Banking | Phase 7 | `bank_logins`, `bank_login_stage_history`, `sanctions`, `sanction_conditions`, `disbursements`, `lender_performance_snapshots` |
| 0012 | DMS | Phase 15 | `documents`, `document_links`, `application_document_checklist`, `audit.document_access_logs` |
| 0013 | Finance & commission | Phase 10 | `commission_rules`, `commission_rule_slabs`, `commission_earnings`, `invoices`, `invoice_lines`, `lender_receipts`, `receipt_allocations`, `payouts`, `payout_items`, `vendors`, `ledger_accounts`, `journal_entries`, `journal_lines`, `tax_registers` |
| 0014 | HRMS | Phase 11 | `job_requisitions`, `candidates`, `interviews`, `salary_structures`, `attendance`, `leave_types`, `leave_balances`, `leave_requests`, `payroll_runs`, `payslips`, `employee_targets`, `performance_reviews`, `training_programs`, `employee_trainings`, `employee_transfers`, `employee_exits` |
| 0015 | Workflow & SLA | Phase 14, 20 | `workflow_definitions`, `workflow_stages`, `workflow_transitions`, `workflow_instances`, `workflow_history`, `sla_trackers`, `escalation_rules`, `escalations`, `approval_matrix`, `approval_requests` |
| 0016 | Notifications & support | Phase 13, 20 | `notification_templates`, `notifications`, `notification_deliveries`, `notification_preferences`, `ticket_categories`, `tickets`, `ticket_comments`, `cross_sell_opportunities` |
| 0017 | Audit & compliance | Phase 19 | `audit.activity_logs`, `audit.record_changes`, `audit.login_history`, `audit.api_logs`, `audit.webhook_logs`, `consents`, `compliance_requirements`, `compliance_records`, `security_incidents` |
| 0018 | System configuration | Phase 20, 16, 17 | `settings`, `setting_change_requests`, `feature_flags`, `integrations`, `company_bank_accounts`, `scheduled_jobs`, `job_runs`, `job_queue`, `report_definitions`, `report_schedules`, `report_runs`, `number_series` |
| 0019 | Functions & triggers | — | 12 trigger families |
| 0020 | RLS helpers | Phase 19 | 12 `SECURITY DEFINER` helper functions |
| 0021 | RLS policies | Phase 19 | 319 policies across all 160 tables |

---

## 4. Decisions that shape the model

### 4.1 Lead and Application are separate tables

A lead is an *enquiry*; an application is a *funded request against one product
and one lender*. Keeping them separate is what makes these correct:

- one enquiry legitimately becomes several applications (multi-lender
  submission, or a cross-sold second product two years later);
- a lead's raw capture fields survive conversion, so lead-source quality can be
  audited against what was actually submitted;
- lender-wise conversion metrics stay honest, because a file re-submitted to a
  different lender is a **new** application row linked through
  `application_resubmissions` rather than a mutation of the original.

### 4.2 Closure tables for the three hierarchies

`org_unit_closure`, `employee_hierarchy_closure` and `partner_hierarchy_closure`
materialise the transitive closure of trees that RLS must traverse on *every row
read*: "is this case inside my branch?", "does this employee report to me?",
"is this a sub-DSA of mine?".

A recursive CTE evaluated per row inside a policy is the single most common way
an RLS-based system becomes unusable at scale. The closure tables turn each of
those questions into an indexed lookup. They are maintained by trigger; a
reporting cycle is rejected before it is written.

### 4.3 Effective dating on everything that decides money or eligibility

`eligibility_rules`, `lender_products`, `commission_rules`, `document_requirements`
and `approval_matrix` all carry `effective_from` / `effective_to`.

**Rules are superseded, never updated.** A sanctioned application must remain
explainable against the policy in force on its decision date — that is an audit
requirement (Phase 5: *"Version history of recommendations"*), not a nicety.
The same applies to `credit_assessments`, `legal_reviews` and `technical_reviews`,
which are versioned with an `is_current` flag rather than overwritten.

### 4.4 Receivable and payable are separate

`commission_earnings.rule_kind` distinguishes:

- `lender_receivable` — what Borofirst earns **from** a lender
- `partner_payable` — what Borofirst owes a partner
- `employee_incentive` — what Borofirst owes an employee

Netting these into one table would make the most important finance question for
a DSA — *"which disbursements have we not been paid for?"* — unanswerable.
`invoices` → `lender_receipts` → `receipt_allocations` tracks the receivable
side; `payouts` → `payout_items` tracks the payable side.

Two structural protections worth naming:

- `uq_payout_item_earning` — a unique index on `payout_items.commission_earning_id`
  makes double-paying an earning **impossible**, rather than something
  application logic is trusted to avoid (Phase 10: *"Automatic duplicate payment
  detection"*).
- `payout_enforce_maker_checker()` — rejects a payout whose approver is also its
  preparer (Phase 10: *"Maker–Checker approval process"*).

### 4.5 Disbursement is many-per-sanction

Construction, builder and project finance disburse in tranches, and Phase 14
explicitly recognises *"Partially Disbursed"*. `applications.disbursed_amount` is
therefore **derived** — maintained by trigger as the sum of live `disbursements`
rows — and never written by application code.

### 4.6 Working-day SLA arithmetic

Every documented SLA is expressed in **working** days or hours. Calendar
arithmetic would overstate breaches across every weekend and public holiday, so
`add_working_days()` consults `holidays` (national, state and branch-level) and
`working_hours`. This is why `holidays` and `working_hours` are core tables and
not an afterthought.

### 4.7 Double-entry ledger with enforced balance

`journal_entries` / `journal_lines` implement double-entry with analytical
dimensions (org unit, product, lender, partner, employee, application) so
Phase 10's profitability-by-any-axis requirement is a `GROUP BY`, not an ETL job.

Balance is enforced by a **deferred constraint trigger**, so lines may be
inserted in any order within a transaction but an unbalanced posted journal can
never commit.

---

## 5. Scheduler — the one gap Supabase does not fill

Phase 20 §9 requires scheduled jobs; Phase 17 requires API retry with back-off.
Supabase provides **no durable scheduler** (this was flagged in
`PHASE_03_MIGRATION_REPORT.md` §2.1 and remains true).

The schema provides the storage half of the solution:

- `scheduled_jobs` — the cron registry (expression, handler, timezone)
- `job_runs` — execution history with duration and outcome
- `job_queue` — a **durable work queue** with `run_after`, `attempt_number`,
  `max_attempts` and `locked_by`, designed to be claimed with
  `FOR UPDATE SKIP LOCKED` so multiple workers are safe

The execution half — a `pg_cron` entry that drains `job_queue`, or an external
scheduler — is an implementation task for Phase 05. It is **not** built here,
because this phase is schema only.

---

## 6. Trigger inventory

| Trigger family | Purpose |
|---|---|
| `app_set_updated_at` | `updated_at` on every table that has one |
| `org_unit_closure_rebuild` | Maintains org closure on insert / parent change |
| `employee_closure_rebuild` | Maintains reporting closure |
| `employee_prevent_cycle` | Rejects reporting loops |
| `partner_closure_rebuild` | Maintains Master-DSA closure |
| `application_stage_derive` (BEFORE) | Derives `status_group` and milestone timestamps |
| `application_stage_history_write` (AFTER) | Writes `application_stage_history` with dwell time |
| `disbursement_rollup` | Recomputes `applications.disbursed_amount` |
| `journal_must_balance` | Deferred double-entry balance check |
| `payout_enforce_maker_checker` | Segregation of duties on payouts |
| `audit_record_change` | Field-level before/after audit on 31 sensitive tables |
| `prevent_delete_with_open_applications` | Blocks soft-deleting a customer with live cases |

`application_stage_*` is deliberately split BEFORE/AFTER: deriving fields
requires modifying `NEW` (BEFORE), while writing history requires the row to
exist (AFTER) or the foreign key fails on INSERT.

---

## 7. Performance notes

- **RLS helper calls must be wrapped in a scalar subquery** — `(select
  can_access_case(...))`, never bare. PostgreSQL then evaluates the helper once
  per statement as an initPlan instead of once per row. Calling it bare turns a
  10 ms query into a 10 s query on a large table. Every policy in 0021 follows
  this rule.
- Partial indexes carry `WHERE deleted_at IS NULL`, so soft-deleted rows do not
  bloat the index used by every live query.
- `pg_trgm` GIN indexes support fuzzy name/address search on `customers`,
  `partners` and `properties` — the duplicate-detection surface.
- `audit.record_changes` and `audit.api_logs` are the growth tables. They use
  `bigserial` keys and are **candidates for monthly range partitioning** once
  volume justifies it; no application change is required to adopt it.
- `commission_rule_slabs` uses a GiST exclusion constraint to guarantee
  non-overlapping amount bands. `salary_structures` uses the same technique for
  non-overlapping effective periods.

---

## 8. What this schema deliberately does **not** contain

Per the phase instruction to document rather than assume:

- **No seed data with invented business values.** Commission rates, approval
  thresholds, TDS/GST rates, partner tier criteria and lead-scoring rules are
  all *structurally* supported but **not populated**, because the documentation
  labels its figures "Example" or omits them. See `21-missing-business-information.md`.
- **No EMI schedule, collections or NPA tables.** Borofirst is a Corporate DSA;
  the lender services the loan. Adding them would model a business Borofirst
  does not operate.
- **No placeholder or demo tables.** Every table maps to a documented business
  entity.

---

## 9. Related documents

| Document | Contents |
|---|---|
| `18-er-diagram.md` | Entity relationships and cardinalities |
| `19-rls-strategy.md` | Per-table access control model |
| `20-storage-architecture.md` | Buckets, paths, retention |
| `21-missing-business-information.md` | **Open questions blocking production use** |
