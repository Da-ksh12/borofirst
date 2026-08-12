-- ═══════════════════════════════════════════════════════════════════════════
-- 0001 — EXTENSIONS & ENUM TYPES
-- Borofirst Services Pvt Ltd — Enterprise Corporate DSA Platform
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ENUM vs LOOKUP TABLE — the governing decision for this schema
-- ---------------------------------------------------------------------------
-- The business documentation states repeatedly that policy must be changeable
-- WITHOUT a software deployment (Phase 3 Master Setup, Phase 20 Admin Console:
-- "No software deployment should be required for policy changes").
--
-- Therefore:
--   * PostgreSQL ENUM  -> only for FIXED state machines that application code
--                         branches on. Adding a value is a code change anyway.
--   * LOOKUP TABLE     -> for every business-configurable domain (products,
--                         lead sources, document types, departments, roles,
--                         partner categories, complaint categories, ...).
--
-- Adding an enum value requires ALTER TYPE and cannot be done inside a
-- transaction block in older PG versions; it is deliberately rare here.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── Extensions ─────────────────────────────────────────────────────────────
create extension if not exists "pgcrypto";      -- gen_random_uuid(), digest()
create extension if not exists "pg_trgm";       -- fuzzy search on names/addresses
create extension if not exists "btree_gist";    -- exclusion constraints (rate periods)
create extension if not exists "unaccent";      -- normalised text search

-- ── Schemas ────────────────────────────────────────────────────────────────
-- public   : business tables
-- audit    : append-only audit + log tables (separate for retention/permissions)
create schema if not exists audit;

comment on schema audit is
  'Append-only audit, activity, API and login logs. Separated from public so '
  'retention policy and privileges can be governed independently.';

-- ═══════════════════════════════════════════════════════════════════════════
-- IDENTITY & ACCESS
-- ═══════════════════════════════════════════════════════════════════════════

create type user_status as enum (
  'pending_activation', 'active', 'inactive', 'suspended', 'locked'
);

create type principal_type as enum (
  'employee', 'partner', 'customer', 'system'
);

-- ═══════════════════════════════════════════════════════════════════════════
-- ORGANISATION STRUCTURE
-- ═══════════════════════════════════════════════════════════════════════════
-- Modelled as ONE self-referencing tree (org_units) rather than four separate
-- tables, because Phase 20 requires administrators to reconfigure the branch
-- hierarchy without a deployment. Ref: "required information" — National /
-- Zone / Region / Area / Branch.
create type org_unit_type as enum (
  'company', 'zone', 'region', 'area', 'branch'
);

-- ═══════════════════════════════════════════════════════════════════════════
-- PERSON / DEMOGRAPHIC
-- ═══════════════════════════════════════════════════════════════════════════

create type gender_type as enum ('male', 'female', 'other', 'prefer_not_to_say');

create type marital_status_type as enum ('single', 'married', 'divorced', 'widowed');

-- Customer segmentation. Ref: "Borofirst required information 2", Income Program
-- Framework; Phase 5 Credit — Customer Category.
create type customer_category as enum (
  'salaried', 'cash_salaried', 'sep', 'senp', 'nri', 'pensioner'
);

-- ═══════════════════════════════════════════════════════════════════════════
-- LEAD / CRM   (Ref: Phase 4 — Lead Status Master)
-- ═══════════════════════════════════════════════════════════════════════════

create type lead_status as enum (
  'new',
  'assigned',
  'contacted',
  'follow_up',
  'interested',
  'documents_pending',
  'documents_received',
  'credit_review',
  'login_ready',
  'logged_in',
  'sanctioned',
  'disbursed',
  'closed',
  'lost',
  'rejected'
);

-- Ref: Phase 4 — Lead Grades (A 90-100, B 75-89, C 60-74, D below 60)
create type lead_grade as enum ('A', 'B', 'C', 'D');

create type priority_level as enum ('low', 'medium', 'high', 'urgent');

-- Ref: Phase 4 — Follow-up Status
create type followup_status as enum (
  'scheduled', 'completed', 'rescheduled', 'no_response',
  'customer_busy', 'not_interested'
);

-- Ref: Phase 4 — Follow-up Types / CRM Activities
create type activity_type as enum (
  'call', 'whatsapp', 'sms', 'email', 'meeting',
  'branch_visit', 'video_meeting', 'site_visit', 'note', 'document_shared'
);

-- ═══════════════════════════════════════════════════════════════════════════
-- LOAN ORIGINATION   (Ref: Phase 14 LOS — Loan Status Master)
-- ═══════════════════════════════════════════════════════════════════════════

-- The canonical application lifecycle. Ordered to match the documented file
-- movement: Sales -> Credit -> Operations -> Legal/Technical -> Banking ->
-- Lender -> Finance -> Customer Success.
create type application_stage as enum (
  'draft',
  'customer_registered',
  'documents_pending',
  'documents_received',
  'credit_review',
  'credit_approved',
  'operations_review',
  'legal_review',
  'technical_review',
  'login_ready',
  'logged_in',
  'query_raised',
  'query_resolved',
  'under_lender_credit',
  'sanctioned',
  'sanction_accepted',
  'documentation_pending',
  'documentation_complete',
  'disbursement_initiated',
  'partially_disbursed',
  'fully_disbursed',
  'commission_processed',
  'customer_handover',
  'closed',
  'rejected',
  'cancelled',
  'on_hold'
);

-- Coarse grouping for dashboards/funnels without re-deriving from the stage.
create type application_status_group as enum (
  'lead', 'processing', 'lender', 'disbursement', 'closure', 'terminated'
);

-- ═══════════════════════════════════════════════════════════════════════════
-- KYC / VERIFICATION / DOCUMENTS
-- ═══════════════════════════════════════════════════════════════════════════

create type kyc_status as enum (
  'not_started', 'in_progress', 'submitted', 'under_review',
  'approved', 'rejected', 'expired'
);

create type verification_status as enum (
  'pending', 'in_progress', 'verified', 'failed', 'not_applicable'
);

-- Ref: Phase 15 DMS — Document Verification Workflow
create type document_status as enum (
  'requested', 'uploaded', 'under_review', 'approved',
  'rejected', 'expired', 'archived', 'superseded'
);

-- Ref: Phase 19 — Data Classification
create type data_classification as enum (
  'public', 'internal', 'confidential', 'restricted'
);

-- ═══════════════════════════════════════════════════════════════════════════
-- CREDIT   (Ref: Phase 5 Credit; "required information 2" §17 Risk Categories)
-- ═══════════════════════════════════════════════════════════════════════════

create type credit_risk_grade as enum ('A', 'B', 'C', 'D', 'E');

-- Ref: Phase 5 §12 Credit Decision
create type credit_decision as enum (
  'recommended', 'recommended_with_conditions', 'hold', 'query', 'declined'
);

create type credit_bureau as enum ('cibil', 'experian', 'crif_highmark', 'equifax');

-- Ref: Phase 5 §3 DPD Analysis
create type dpd_bucket as enum (
  'current', 'dpd_1_30', 'dpd_31_60', 'dpd_61_90', 'dpd_90_plus'
);

-- ═══════════════════════════════════════════════════════════════════════════
-- PROPERTY / LEGAL / TECHNICAL   (Ref: Phase 8, Phase 9)
-- ═══════════════════════════════════════════════════════════════════════════

create type legal_risk_grade as enum ('L1', 'L2', 'L3', 'L4');

create type technical_risk_grade as enum ('T1', 'T2', 'T3', 'T4');

create type property_ownership_type as enum (
  'freehold', 'leasehold', 'government_lease', 'society'
);

create type property_stage as enum (
  'ready', 'under_construction', 'self_construction'
);

-- Ref: Phase 9 — Construction Quality Assessment
create type quality_rating as enum ('excellent', 'good', 'average', 'poor');

create type utility_status as enum ('complete', 'partial', 'not_installed');

-- Ref: Phase 9 — Property Usage
create type occupancy_status as enum (
  'self_occupied', 'vacant', 'tenant_occupied',
  'commercial_use', 'industrial_use', 'mixed_use'
);

-- Ref: Phase 9 — Neighborhood Assessment
create type neighbourhood_grade as enum (
  'prime', 'good', 'developing', 'rural', 'high_risk'
);

-- ═══════════════════════════════════════════════════════════════════════════
-- BANKING / LENDER   (Ref: Phase 7)
-- ═══════════════════════════════════════════════════════════════════════════

create type lender_type as enum ('bank', 'hfc', 'nbfc', 'insurance', 'fintech');

-- Ref: Phase 7 — Bank Processing Stages
create type bank_login_status as enum (
  'preparing', 'logged_in', 'initial_scrutiny', 'under_credit',
  'legal_review', 'technical_review', 'approval_committee',
  'sanctioned', 'rejected', 'withdrawn', 'expired'
);

create type disbursement_type as enum ('full', 'partial', 'tranche');

-- ═══════════════════════════════════════════════════════════════════════════
-- QUERY MANAGEMENT   (Ref: Phase 6 §Query Management, Phase 7)
-- ═══════════════════════════════════════════════════════════════════════════

create type query_source as enum (
  'customer', 'lender', 'credit', 'operations', 'legal', 'technical', 'finance'
);

create type query_status as enum (
  'open', 'assigned', 'responded', 'resolved', 'closed', 'escalated'
);

-- ═══════════════════════════════════════════════════════════════════════════
-- APPROVALS   (generic, used by workflow + maker-checker)
-- ═══════════════════════════════════════════════════════════════════════════

create type approval_status as enum (
  'pending', 'approved', 'rejected', 'on_hold', 'conditional', 'withdrawn'
);

-- ═══════════════════════════════════════════════════════════════════════════
-- PARTNER   (Ref: Phase 12 PMS)
-- ═══════════════════════════════════════════════════════════════════════════

create type partner_status as enum (
  'prospect', 'registered', 'kyc_pending', 'agreement_pending',
  'active', 'inactive', 'suspended', 'blacklisted', 'expired'
);

-- Ref: Phase 12 — Partner Levels
create type partner_tier as enum (
  'bronze', 'silver', 'gold', 'platinum', 'diamond'
);

-- ═══════════════════════════════════════════════════════════════════════════
-- FINANCE / COMMISSION   (Ref: Phase 10 FMS)
-- ═══════════════════════════════════════════════════════════════════════════

create type commission_calc_type as enum (
  'percentage', 'fixed', 'slab', 'campaign_bonus'
);

-- Full lifecycle from earning through to payment, including clawback.
-- NOTE: clawback triggers are NOT defined in the business documentation —
-- see docs/21-missing-business-information.md, item MB-03.
create type commission_status as enum (
  'accrued', 'calculated', 'pending_approval', 'approved',
  'invoiced', 'received_from_lender', 'payable',
  'paid', 'disputed', 'cancelled', 'clawed_back'
);

create type payout_status as enum (
  'draft', 'pending_approval', 'approved', 'processing',
  'completed', 'failed', 'cancelled', 'on_hold'
);

create type payout_beneficiary_type as enum ('partner', 'employee', 'vendor');

create type invoice_status as enum (
  'draft', 'raised', 'sent', 'partially_paid', 'paid', 'cancelled', 'written_off'
);

create type payment_method as enum (
  'bank_transfer', 'neft', 'rtgs', 'imps', 'upi', 'cheque', 'cash', 'adjustment'
);

create type ledger_entry_type as enum ('debit', 'credit');

-- ═══════════════════════════════════════════════════════════════════════════
-- HRMS   (Ref: Phase 11)
-- ═══════════════════════════════════════════════════════════════════════════

create type employment_type as enum (
  'permanent', 'probation', 'contract', 'intern', 'consultant', 'part_time'
);

create type employee_status as enum (
  'applicant', 'offered', 'joined', 'probation', 'confirmed',
  'on_notice', 'exited', 'terminated', 'absconded'
);

-- Ref: Phase 11 — Attendance Status
create type attendance_status as enum (
  'present', 'absent', 'half_day', 'leave', 'weekly_off',
  'holiday', 'work_from_home', 'on_duty'
);

create type leave_status as enum ('pending', 'approved', 'rejected', 'cancelled');

create type exit_type as enum (
  'resignation', 'retirement', 'termination', 'end_of_contract', 'absconded'
);

-- ═══════════════════════════════════════════════════════════════════════════
-- WORKFLOW & SLA   (Ref: Phase 14 LOS SLA engine, Phase 20 Workflow Designer)
-- ═══════════════════════════════════════════════════════════════════════════

create type workflow_instance_status as enum (
  'active', 'completed', 'cancelled', 'on_hold', 'failed'
);

create type sla_status as enum ('on_track', 'at_risk', 'breached', 'met', 'waived');

create type escalation_status as enum ('raised', 'acknowledged', 'resolved', 'closed');

-- ═══════════════════════════════════════════════════════════════════════════
-- NOTIFICATIONS   (Ref: Phase 20 §8)
-- ═══════════════════════════════════════════════════════════════════════════

create type notification_channel as enum (
  'in_app', 'email', 'sms', 'whatsapp', 'push'
);

create type notification_status as enum (
  'queued', 'sent', 'delivered', 'read', 'failed', 'bounced'
);

-- ═══════════════════════════════════════════════════════════════════════════
-- SUPPORT   (Ref: Phase 13 CMS — Complaint Management)
-- ═══════════════════════════════════════════════════════════════════════════

create type ticket_status as enum (
  'open', 'assigned', 'in_progress', 'pending_customer',
  'resolved', 'closed', 'reopened'
);

create type ticket_type as enum ('complaint', 'service_request', 'support_query');

-- ═══════════════════════════════════════════════════════════════════════════
-- INTEGRATION / AUDIT   (Ref: Phase 17, Phase 19)
-- ═══════════════════════════════════════════════════════════════════════════

create type api_call_status as enum (
  'success', 'failure', 'timeout', 'retrying', 'circuit_open'
);

create type integration_environment as enum ('sandbox', 'uat', 'production');

create type audit_severity as enum ('low', 'medium', 'high', 'critical');

create type audit_operation as enum ('insert', 'update', 'delete', 'restore');

-- Ref: Phase 19 §8 Consent Management
create type consent_purpose as enum (
  'identity_verification', 'credit_bureau_enquiry', 'data_sharing_with_lender',
  'electronic_communication', 'digital_signature', 'marketing'
);
