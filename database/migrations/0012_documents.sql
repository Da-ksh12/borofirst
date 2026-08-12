-- ═══════════════════════════════════════════════════════════════════════════
-- 0012 — DOCUMENT MANAGEMENT SYSTEM (DMS)
-- Ref: Phase 15 Document Management System & Digital Vault
-- ═══════════════════════════════════════════════════════════════════════════
-- Phase 15: "No document should be permanently overwritten." Documents are
-- therefore append-only logical records with an explicit version chain; a
-- replacement creates a new version and supersedes the old one.
-- ═══════════════════════════════════════════════════════════════════════════

create table documents (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references companies (id) on delete restrict,
  document_type_id    uuid not null references document_types (id) on delete restrict,

  -- Ownership: exactly one owning subject.
  customer_id         uuid references customers (id) on delete cascade,
  partner_id          uuid references partners (id) on delete cascade,
  employee_id         uuid references employees (id) on delete cascade,
  property_id         uuid references properties (id) on delete cascade,
  lender_id           uuid references lenders (id) on delete cascade,

  title               text not null,
  description         text,

  -- Storage. bucket + object_path together locate the file in Supabase Storage.
  bucket              text not null,
  object_path         text not null,
  file_name           text not null,
  mime_type           text not null,
  file_size_bytes     bigint not null check (file_size_bytes > 0),
  -- SHA-256 of the file, for duplicate detection (Phase 15 quality controls).
  content_hash        text,

  classification      data_classification not null default 'confidential',

  -- Versioning (Ref: Phase 15 §Version Control)
  version             integer not null default 1 check (version > 0),
  supersedes_id       uuid references documents (id) on delete set null,
  replacement_reason  text,

  status              document_status not null default 'uploaded',

  -- Verification
  verified_by         uuid references employees (id) on delete set null,
  verified_at         timestamptz,
  rejection_reason_id uuid references reason_codes (id) on delete set null,
  rejection_notes     text,

  -- Expiry (Ref: Phase 15 §Document Expiry Management)
  issued_on           date,
  expires_on          date,
  expiry_reminder_sent_at timestamptz,

  -- OCR (Ref: Phase 15 §OCR & Indexing) — extracted values require human
  -- confirmation before being trusted, hence ocr_reviewed.
  ocr_status          verification_status not null default 'not_applicable',
  ocr_extracted       jsonb,
  ocr_confidence      numeric(5,2),
  ocr_reviewed        boolean not null default false,
  ocr_reviewed_by     uuid references employees (id) on delete set null,

  -- Compliance
  is_legal_hold       boolean not null default false,
  retention_until     date,

  uploaded_by         uuid references users (id) on delete set null,
  -- customer_portal | partner_portal | employee_portal | mobile_app
  -- | branch_scanner | bulk_upload | api
  upload_source       text not null default 'employee_portal',

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null,
  deleted_at          timestamptz,

  constraint documents_owner_present check (
    num_nonnulls(customer_id, partner_id, employee_id, property_id, lender_id) >= 1),
  constraint documents_upload_source check (upload_source in
    ('customer_portal','partner_portal','employee_portal','mobile_app',
     'branch_scanner','bulk_upload','api')),
  constraint documents_expiry_after_issue check (
    issued_on is null or expires_on is null or expires_on >= issued_on),
  constraint documents_rejection check (
    status <> 'rejected' or rejection_reason_id is not null),
  constraint documents_no_self_supersede check (supersedes_id is null or supersedes_id <> id)
);

create unique index uq_documents_object on documents (bucket, object_path) where deleted_at is null;
create index idx_documents_customer on documents (customer_id) where deleted_at is null and customer_id is not null;
create index idx_documents_partner  on documents (partner_id)  where deleted_at is null and partner_id is not null;
create index idx_documents_employee on documents (employee_id) where deleted_at is null and employee_id is not null;
create index idx_documents_property on documents (property_id) where deleted_at is null and property_id is not null;
create index idx_documents_type     on documents (document_type_id) where deleted_at is null;
create index idx_documents_status   on documents (status) where deleted_at is null;
create index idx_documents_expiry   on documents (expires_on)
  where deleted_at is null and expires_on is not null and status = 'approved';
create index idx_documents_hash     on documents (content_hash) where content_hash is not null;
create index idx_documents_ocr      on documents using gin (ocr_extracted) where ocr_extracted is not null;

comment on column documents.bucket is
  'One of the eight configured buckets. Chosen from document_types.classification '
  'and the owning subject — see docs/20-storage-architecture.md.';
comment on column documents.content_hash is
  'SHA-256. Ref: Phase 15 quality controls — duplicate document detection.';

-- ═══════════════════════════════════════════════════════════════════════════
-- DOCUMENT LINKS
-- ═══════════════════════════════════════════════════════════════════════════
-- A single document (e.g. a PAN card) is frequently relevant to several
-- applications. Linking rather than re-uploading is what makes the DMS "the
-- single source of truth" required by Phase 15.

create table document_links (
  id              uuid primary key default gen_random_uuid(),
  document_id     uuid not null references documents (id) on delete cascade,

  application_id  uuid references applications (id) on delete cascade,
  query_id        uuid references application_queries (id) on delete cascade,
  legal_review_id uuid references legal_reviews (id) on delete cascade,
  technical_review_id uuid references technical_reviews (id) on delete cascade,
  sanction_id     uuid references sanctions (id) on delete cascade,
  disbursement_id uuid references disbursements (id) on delete cascade,

  -- Which checklist requirement this document satisfies.
  requirement_id  uuid references document_requirements (id) on delete set null,
  -- applicant | co_applicant | guarantor | property | business
  applies_to      text,

  linked_by       uuid references users (id) on delete set null,
  created_at      timestamptz not null default now(),

  constraint document_links_target_present check (
    num_nonnulls(application_id, query_id, legal_review_id,
                 technical_review_id, sanction_id, disbursement_id) >= 1)
);

create index idx_document_links_document on document_links (document_id);
create index idx_document_links_application on document_links (application_id)
  where application_id is not null;
create unique index uq_document_link_app on document_links (document_id, application_id)
  where application_id is not null;

-- ═══════════════════════════════════════════════════════════════════════════
-- CHECKLIST STATE  (what is still missing on a given application)
-- Ref: Phase 15 §Product-wise Document Checklist; Phase 6 Login Readiness
-- ═══════════════════════════════════════════════════════════════════════════

create table application_document_checklist (
  id                uuid primary key default gen_random_uuid(),
  application_id    uuid not null references applications (id) on delete cascade,
  document_type_id  uuid not null references document_types (id) on delete restrict,
  requirement_id    uuid references document_requirements (id) on delete set null,

  applies_to        text not null default 'applicant',
  -- Which applicant this line item is for, when several are on the file.
  customer_id       uuid references customers (id) on delete cascade,

  is_mandatory      boolean not null default true,
  required_count    smallint not null default 1,
  received_count    smallint not null default 0,
  status            document_status not null default 'requested',

  waived            boolean not null default false,
  waived_by         uuid references employees (id) on delete set null,
  waiver_reason     text,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint app_doc_checklist_waiver check (waived = false or waiver_reason is not null),
  constraint app_doc_checklist_counts check (received_count >= 0 and required_count >= 0)
);

create unique index uq_app_doc_checklist on application_document_checklist (
  application_id, document_type_id, applies_to,
  coalesce(customer_id, '00000000-0000-0000-0000-000000000000'::uuid)
);
create index idx_app_doc_checklist_app on application_document_checklist (application_id);
create index idx_app_doc_checklist_missing on application_document_checklist (application_id)
  where is_mandatory and not waived and received_count = 0;

-- ═══════════════════════════════════════════════════════════════════════════
-- DOCUMENT ACCESS LOG  (Ref: Phase 15 §Audit Trail — viewed/downloaded by)
-- ═══════════════════════════════════════════════════════════════════════════
-- Lives in the audit schema: append-only, retained under its own policy.

create table audit.document_access_logs (
  id            uuid primary key default gen_random_uuid(),
  document_id   uuid not null,
  user_id       uuid,
  -- view | download | print | share | delete | restore
  action        text not null,
  ip_address    inet,
  user_agent    text,
  device_id     text,
  -- Why the access was permitted, captured at read time for later review.
  access_basis  text,
  occurred_at   timestamptz not null default now(),

  constraint document_access_logs_action check (action in
    ('view','download','print','share','delete','restore'))
);

create index idx_doc_access_document on audit.document_access_logs (document_id, occurred_at desc);
create index idx_doc_access_user on audit.document_access_logs (user_id, occurred_at desc);

comment on table audit.document_access_logs is
  'Ref: Phase 15 §Audit Trail and Phase 19 §5. Deliberately NOT foreign-keyed '
  'to documents: the access record must survive document deletion.';

-- ═══════════════════════════════════════════════════════════════════════════
-- Deferred FKs from earlier migrations
-- ═══════════════════════════════════════════════════════════════════════════

alter table partner_agreements       add constraint fk_partner_agreements_document
  foreign key (document_id) references documents (id) on delete set null;
alter table partner_certifications   add constraint fk_partner_certifications_document
  foreign key (certificate_document_id) references documents (id) on delete set null;
alter table credit_bureau_reports    add constraint fk_bureau_reports_document
  foreign key (report_document_id) references documents (id) on delete set null;
alter table legal_reviews            add constraint fk_legal_reviews_document
  foreign key (opinion_document_id) references documents (id) on delete set null;
alter table technical_reviews        add constraint fk_technical_reviews_document
  foreign key (report_document_id) references documents (id) on delete set null;
alter table technical_review_photos  add constraint fk_tech_photos_document
  foreign key (document_id) references documents (id) on delete set null;
alter table sanctions                add constraint fk_sanctions_document
  foreign key (sanction_letter_document_id) references documents (id) on delete set null;
alter table sanction_conditions      add constraint fk_sanction_conditions_document
  foreign key (evidence_document_id) references documents (id) on delete set null;
alter table disbursements            add constraint fk_disbursements_document
  foreign key (advice_document_id) references documents (id) on delete set null;
