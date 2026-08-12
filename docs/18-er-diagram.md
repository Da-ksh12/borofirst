# 18 — Entity Relationship Diagrams

Borofirst Corporate DSA Platform · 160 tables
Diagrams are split by domain; a single 160-table diagram is unreadable and
therefore useless as documentation.

---

## 1. Relationship inventory

### 1.1 One-to-one

| Parent | Child | Enforced by | Why |
|---|---|---|---|
| `users` | `employees` | `unique (user_id)` | One login = one staff record |
| `users` | `partners` | `unique (user_id)` | One login = one partner |
| `users` | `customers` | `unique (user_id)` | One login = one customer |
| `customers` | `customer_kyc` | `unique (customer_id)` | One KYC dossier per customer |
| `partners` | `partner_kyc` | `unique (partner_id)` | Same |
| `employees` | `employee_exits` | `unique (employee_id)` | One exit event |
| `bank_logins` | `sanctions` | `unique (bank_login_id)` | A login yields at most one sanction |
| `applications` | `credit_assessments` | `unique (application_id) where is_current` | One *current* assessment; history retained |

### 1.2 One-to-many (principal chains)

```
companies ──< org_units ──< employees ──< applications
customers ──< applications ──< bank_logins ──< sanctions ──< disbursements
partners  ──< leads
products  ──< product_variants
lenders   ──< lender_products
```

### 1.3 Many-to-many (all via explicit join tables — no implicit arrays)

| Left | Join table | Right | Extra attributes on the join |
|---|---|---|---|
| `users` | `user_roles` | `roles` | org unit, department, validity window |
| `roles` | `role_permissions` | `permissions` | granted_by, granted_at |
| `applications` | `application_applicants` | `customers` | role (primary/co-applicant/guarantor), income clubbing |
| `applications` | `application_properties` | `properties` | collateral role, declared value |
| `documents` | `document_links` | applications, queries, reviews, sanctions | which checklist item it satisfies |
| `partners` | `partner_product_mappings` | `products` | lender restriction, effective dates |
| `lenders` | `lender_products` | `products` | full commercial terms |
| `lenders` | `lender_coverage` | states / cities | serviceability |
| `payouts` | `payout_items` | `commission_earnings` | amount |
| `invoices` | `invoice_lines` | `commission_earnings` | HSN/SAC |
| `lender_receipts` | `receipt_allocations` | `invoices` | allocated amount |

### 1.4 Self-referencing hierarchies (each with a closure table)

| Tree | Column | Closure table |
|---|---|---|
| Organisation | `org_units.parent_id` | `org_unit_closure` |
| Reporting line | `employees.reporting_manager_id` | `employee_hierarchy_closure` |
| Partner network | `partners.parent_partner_id` | `partner_hierarchy_closure` |
| Departments | `departments.parent_id` | — (shallow) |
| Chart of accounts | `ledger_accounts.parent_id` | — (shallow) |

---

## 2. Core: identity, organisation, RBAC

```mermaid
erDiagram
    companies      ||--o{ org_units    : "contains"
    companies      ||--o{ departments  : "defines"
    companies      ||--o{ designations : "defines"
    org_units      ||--o{ org_units    : "parent of"
    org_units      ||--o{ org_unit_closure : "closure"

    users          ||--o| employees    : "is"
    users          ||--o{ user_roles   : "granted"
    roles          ||--o{ user_roles   : "granted to"
    roles          ||--o{ role_permissions : "has"
    permissions    ||--o{ role_permissions : "in"

    employees      ||--o{ employees    : "reports to"
    employees      ||--o{ employee_hierarchy_closure : "closure"
    departments    ||--o{ employees    : "staffs"
    designations   ||--o{ employees    : "titles"
    org_units      ||--o{ employees    : "posts"

    companies {
        uuid id PK
        text legal_name
        text cin
        text gstin
    }
    org_units {
        uuid id PK
        uuid parent_id FK
        enum unit_type "company|zone|region|area|branch"
        text code
    }
    users {
        uuid id PK
        uuid auth_user_id FK "null until first login"
        enum principal_type
        enum status
    }
    employees {
        uuid id PK
        uuid user_id FK
        uuid reporting_manager_id FK
        uuid org_unit_id FK
        enum status
    }
    roles {
        uuid id PK
        text code
        text scope_level "self|team|branch|department|company"
    }
```

**Note on `users.auth_user_id`** — nullable by design. HR and Partner teams
pre-provision accounts before the person ever signs in; the row is linked to a
Supabase identity on first login. This reproduces the `pending:{email}`
promotion behaviour of the legacy system.

---

## 3. Loan origination — the central spine

```mermaid
erDiagram
    leads          ||--o| customers    : "converts to"
    customers      ||--o{ applications : "applies"
    applications   ||--o{ application_applicants : "has"
    customers      ||--o{ application_applicants : "is applicant on"
    products       ||--o{ applications : "for"
    lenders        ||--o{ applications : "selected"
    partners       ||--o{ leads        : "sources"

    applications   ||--o{ application_stage_history : "audit"
    applications   ||--o{ application_queries       : "raises"
    applications   ||--o{ credit_assessments        : "assessed by"
    applications   ||--o{ application_properties    : "secured by"
    properties     ||--o{ application_properties    : "collateral for"
    applications   ||--o{ legal_reviews             : "legal"
    applications   ||--o{ technical_reviews         : "technical"
    applications   ||--o{ bank_logins               : "submitted via"
    bank_logins    ||--o| sanctions                 : "yields"
    sanctions      ||--o{ disbursements             : "disbursed in"
    sanctions      ||--o{ sanction_conditions       : "conditional on"
    disbursements  ||--o{ commission_earnings       : "earns"

    credit_assessments ||--o{ lender_recommendations : "recommends"
    credit_assessments ||--o{ policy_deviations      : "deviates"

    applications {
        uuid id PK
        text application_number
        uuid customer_id FK
        uuid product_id FK
        uuid lender_id FK "null until selected"
        numeric requested_amount
        numeric approved_amount
        numeric disbursed_amount "DERIVED by trigger"
        enum stage
        enum status_group
        timestamptz sla_due_at
    }
    credit_assessments {
        uuid id PK
        smallint version "superseded, never updated"
        boolean is_current
        numeric foir_percent
        numeric ltv_percent
        enum risk_grade
        enum decision
    }
    sanctions {
        uuid id PK
        numeric sanctioned_amount
        numeric interest_rate
        date valid_until
        boolean accepted_by_customer
    }
    disbursements {
        uuid id PK
        enum disbursement_type "full|partial|tranche"
        smallint tranche_number
        numeric amount
        text utr_reference
    }
```

### Stage progression

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> customer_registered
    customer_registered --> documents_pending
    documents_pending --> documents_received
    documents_received --> credit_review
    credit_review --> credit_approved
    credit_review --> rejected
    credit_approved --> operations_review
    operations_review --> legal_review : secured products
    operations_review --> login_ready : unsecured
    legal_review --> technical_review
    technical_review --> login_ready
    login_ready --> logged_in
    logged_in --> query_raised
    query_raised --> query_resolved
    query_resolved --> under_lender_credit
    logged_in --> under_lender_credit
    under_lender_credit --> sanctioned
    under_lender_credit --> rejected
    sanctioned --> sanction_accepted
    sanction_accepted --> documentation_complete
    documentation_complete --> disbursement_initiated
    disbursement_initiated --> partially_disbursed
    partially_disbursed --> fully_disbursed
    disbursement_initiated --> fully_disbursed
    fully_disbursed --> commission_processed
    commission_processed --> customer_handover
    customer_handover --> closed
    closed --> [*]
    rejected --> [*]
```

`legal_review` and `technical_review` run **in parallel** in practice; the
workflow engine models this with `workflow_stages.is_parallel` and
`parallel_group`. The linear diagram above shows the dominant path.

---

## 4. Finance and commission

```mermaid
erDiagram
    commission_rules     ||--o{ commission_rule_slabs : "banded by"
    commission_rules     ||--o{ commission_earnings   : "computed by"
    disbursements        ||--o{ commission_earnings   : "triggers"
    partners             ||--o{ commission_earnings   : "earns"
    employees            ||--o{ commission_earnings   : "earns"

    commission_earnings  ||--o| invoice_lines : "billed on"
    invoices             ||--o{ invoice_lines : "contains"
    lenders              ||--o{ invoices      : "billed to"
    lenders              ||--o{ lender_receipts : "pays"
    lender_receipts      ||--o{ receipt_allocations : "allocated to"
    invoices             ||--o{ receipt_allocations : "settled by"

    commission_earnings  ||--o| payout_items : "paid via"
    payouts              ||--o{ payout_items : "contains"
    partners             ||--o{ payouts      : "receives"
    partner_bank_accounts ||--o{ payouts     : "credited to"

    journal_entries      ||--o{ journal_lines : "balanced"
    ledger_accounts      ||--o{ journal_lines : "posted to"

    commission_earnings {
        uuid id PK
        text rule_kind "lender_receivable|partner_payable|employee_incentive"
        numeric gross_amount
        numeric gst_amount
        numeric tds_amount
        numeric net_amount "CHECK: gross+gst-tds-other"
        enum status
        uuid clawback_of_id FK
    }
    payouts {
        uuid id PK
        enum beneficiary_type
        numeric net_amount
        enum status
        uuid prepared_by FK
        uuid approved_by FK "must differ - maker-checker trigger"
    }
```

**Money flow, left to right:**

```
disbursement → commission_earnings (receivable) → invoice → lender_receipt
                                                                  │
                        commission_earnings (payable) ← verified ─┘
                                     │
                              payout → journal_entries
```

Structural guarantees on this path:

- `payout_items.commission_earning_id` is **unique** — an earning cannot be paid
  twice.
- `payouts.approved_by ≠ payouts.prepared_by` — enforced by trigger.
- A posted `journal_entry` must balance — enforced by deferred constraint trigger.

---

## 5. Partner network

```mermaid
erDiagram
    partner_categories ||--o{ partners : "classifies"
    partners           ||--o{ partners : "master DSA of"
    partners           ||--o{ partner_hierarchy_closure : "closure"
    partners           ||--o| partner_kyc : "verified by"
    partners           ||--o{ partner_bank_accounts : "paid to"
    partners           ||--o{ partner_agreements : "signs"
    partners           ||--o{ partner_product_mappings : "may sell"
    products           ||--o{ partner_product_mappings : "sold by"
    partners           ||--o{ leads : "submits"
    partners           ||--o{ partner_performance_snapshots : "measured by"

    partners {
        uuid id PK
        text partner_code
        uuid parent_partner_id FK "Master DSA"
        enum status
        enum tier "bronze..diamond"
        text pan "UNIQUE - duplicate control"
    }
```

The Master-DSA closure is what lets a parent partner see its sub-partners'
cases in RLS, and is the structure override commission would be computed over
(the override *rates* are not documented — see MB-01).

---

## 6. Documents

```mermaid
erDiagram
    document_categories ||--o{ document_types : "groups"
    document_types      ||--o{ documents      : "typed as"
    document_types      ||--o{ document_requirements : "required by"
    products            ||--o{ document_requirements : "for"

    customers  ||--o{ documents : "owns"
    partners   ||--o{ documents : "owns"
    employees  ||--o{ documents : "owns"
    properties ||--o{ documents : "owns"

    documents  ||--o{ document_links : "linked to"
    applications ||--o{ document_links : "uses"
    documents  ||--o| documents : "supersedes"

    applications ||--o{ application_document_checklist : "checklist"
    documents  ||--o{ document_access_logs : "accessed"

    documents {
        uuid id PK
        text bucket
        text object_path
        text content_hash "SHA-256, duplicate detection"
        integer version
        uuid supersedes_id FK "never overwritten"
        enum status
        enum classification
        date expires_on
    }
```

A document is uploaded **once** and *linked* to many applications — that is what
makes the DMS "the single source of truth" required by Phase 15, instead of the
same PAN card existing in six places.

---

## 7. Workflow, SLA and approvals

```mermaid
erDiagram
    workflow_definitions ||--o{ workflow_stages      : "has"
    workflow_definitions ||--o{ workflow_transitions : "allows"
    workflow_stages      ||--o{ workflow_transitions : "from/to"
    workflow_definitions ||--o{ workflow_instances   : "instantiated as"
    workflow_instances   ||--o{ workflow_history     : "records"
    workflow_stages      ||--o{ sla_trackers         : "timed by"
    sla_trackers         ||--o{ escalations          : "breaches raise"
    escalation_rules     ||--o{ escalations          : "governs"
    approval_matrix      ||--o{ approval_requests    : "authorises"

    workflow_stages {
        uuid id PK
        integer sequence
        boolean is_parallel
        text parallel_group
        jsonb entry_condition "e.g. secured products only"
        integer sla_hours "WORKING hours"
        boolean requires_maker_checker
    }
    approval_matrix {
        uuid id PK
        text activity
        smallint level
        numeric min_amount
        numeric max_amount
        boolean enforce_segregation
    }
```

The workflow is **data**, not code: Phase 20 requires administrators to add
stages, change routing and configure parallel approvals without a deployment.

---

## 8. Audit and compliance

```mermaid
erDiagram
    activity_logs    }o--|| users : "actor"
    record_changes   }o--|| users : "actor"
    login_history    }o--|| users : "subject"
    api_logs         }o--|| integrations : "via"
    document_access_logs }o--|| documents : "subject (no FK)"
    consents         }o--|| customers : "given by"

    record_changes {
        bigserial id PK
        text table_name
        uuid record_id "null for composite PKs"
        jsonb record_key
        enum operation
        jsonb changed_fields "only what changed"
        jsonb old_values
        jsonb new_values
    }
    consents {
        uuid id PK
        enum purpose
        boolean is_granted
        text consent_text_version
        text capture_method
        timestamptz withdrawn_at
    }
```

`audit.document_access_logs` deliberately has **no foreign key** to `documents`:
the record of who read a document must survive that document's deletion.

`consents` lives in `public`, not `audit`, because it is queried at decision time
("may we pull this bureau report?"), not merely written for the record.

---

## 9. Cardinality summary for the critical path

| Relationship | Cardinality | Note |
|---|---|---|
| customer → applications | 1 : N | Repeat and cross-sell business |
| application → applicants | 1 : N | Primary + co-applicants + guarantors |
| application → properties | 1 : N | Multiple collateral supported |
| application → bank_logins | 1 : N | Multi-lender submission |
| bank_login → sanction | 1 : 0..1 | At most one |
| sanction → disbursements | 1 : N | **Tranches** |
| disbursement → commission_earnings | 1 : N | Receivable + partner + employee |
| commission_earning → payout_item | 1 : 0..1 | **Unique — paid once only** |
