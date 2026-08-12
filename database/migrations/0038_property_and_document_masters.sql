-- ═══════════════════════════════════════════════════════════════════════════
-- 0038 — PROPERTY & DOCUMENT MASTERS
-- Phase 09 · Steps 4, 5
-- ═══════════════════════════════════════════════════════════════════════════
-- Every row below appears verbatim in a source document:
--   Property types      Phase 8 "Property Types Covered" + Phase 9 "Property Categories"
--   Document catalogue  Phase 15 DMS "Document Categories"
--   Panel roles         Phase 8 / Phase 9 organisation charts
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. PROPERTY TYPES
-- ═══════════════════════════════════════════════════════════════════════════
-- requires_legal_review / requires_technical_review follow the documented rule
-- that every SECURED property passes both departments (Phase 8, Phase 9).
-- Agricultural land is flagged, per Phase 9, as "subject to lender policy".

insert into property_types (code, name, category, requires_legal_review,
                            requires_technical_review, sort_order)
values
  -- Residential (Phase 8 + Phase 9)
  ('RES_FLAT',        'Flat / Apartment',      'residential',   true, true, 10),
  ('RES_HOUSE',       'Independent House',     'residential',   true, true, 20),
  ('RES_VILLA',       'Villa',                 'residential',   true, true, 30),
  ('RES_PLOT',        'Residential Plot',      'residential',   true, true, 40),
  ('RES_ROW',         'Row House',             'residential',   true, true, 50),

  -- Commercial
  ('COM_SHOP',        'Shop',                  'commercial',    true, true, 60),
  ('COM_OFFICE',      'Office',                'commercial',    true, true, 70),
  ('COM_SHOWROOM',    'Showroom',              'commercial',    true, true, 80),
  ('COM_MALL_UNIT',   'Mall Unit',             'commercial',    true, true, 90),
  ('COM_COMPLEX',     'Commercial Complex',    'commercial',    true, true, 100),

  -- Industrial
  ('IND_FACTORY',     'Factory',               'industrial',    true, true, 110),
  ('IND_WAREHOUSE',   'Warehouse',             'industrial',    true, true, 120),
  ('IND_SHED',        'Industrial Shed',       'industrial',    true, true, 130),

  -- Institutional
  ('INS_SCHOOL',      'School',                'institutional', true, true, 140),
  ('INS_HOSPITAL',    'Hospital',              'institutional', true, true, 150),
  ('INS_HOTEL',       'Hotel',                 'institutional', true, true, 160),
  ('INS_COLLEGE',     'College',               'institutional', true, true, 170),

  -- Agricultural (Phase 9: "subject to lender policy")
  ('AGR_FARM',        'Farm Land',             'agricultural',  true, true, 180),
  ('AGR_PLANTATION',  'Plantation',            'agricultural',  true, true, 190),
  ('AGR_DAIRY',       'Dairy Unit',            'agricultural',  true, true, 200)
on conflict (code) do update
  set name = excluded.name,
      category = excluded.category,
      requires_legal_review = excluded.requires_legal_review,
      requires_technical_review = excluded.requires_technical_review;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. DOCUMENT CATEGORIES  (Phase 15 DMS §Document Categories)
-- ═══════════════════════════════════════════════════════════════════════════

insert into document_categories (code, name, sort_order)
values
  ('KYC',           'KYC Documents',                 10),
  ('ADDRESS',       'Address Proof',                 20),
  ('INCOME_SAL',    'Income Documents (Salaried)',   30),
  ('INCOME_SE',     'Income Documents (Self-Employed)', 40),
  ('BUSINESS',      'Business Documents',            50),
  ('PROPERTY',      'Property Documents',            60),
  ('LEGAL',         'Legal Documents',               70),
  ('TECHNICAL',     'Technical Documents',           80),
  ('BANKING',       'Banking Documents',             90),
  ('FINANCE',       'Finance Documents',            100)
on conflict (code) do update set name = excluded.name;

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. DOCUMENT TYPES  (Phase 15 DMS)
-- ═══════════════════════════════════════════════════════════════════════════
-- classification follows Phase 19 §3: identity documents are `restricted`,
-- everything else defaults to `confidential`.

insert into document_types (
  category_id, code, name, classification, has_expiry, default_validity_days,
  supports_ocr, requires_masking, sort_order
)
select dc.id, x.code, x.name, x.cls::data_classification,
       x.expiry, x.validity, x.ocr, x.mask, x.ord
from (values
  -- ── KYC (Phase 15 §1) ────────────────────────────────────────────────────
  ('KYC','PAN_CARD',        'PAN Card',                'restricted',   false, null, true,  true,  10),
  ('KYC','AADHAAR',         'Aadhaar Card',            'restricted',   false, null, true,  true,  20),
  ('KYC','PASSPORT',        'Passport',                'restricted',   true,  3650, true,  true,  30),
  ('KYC','DRIVING_LICENCE', 'Driving Licence',         'restricted',   true,  7300, true,  true,  40),
  ('KYC','VOTER_ID',        'Voter ID',                'restricted',   false, null, true,  true,  50),
  ('KYC','PHOTOGRAPH',      'Passport-size Photograph','confidential', false, null, false, false, 60),
  ('KYC','SIGNATURE',       'Signature Specimen',      'confidential', false, null, false, false, 70),

  -- ── Address proof (Phase 15 §2) ──────────────────────────────────────────
  ('ADDRESS','ELECTRICITY_BILL','Electricity Bill',    'confidential', true,  90,  true,  false, 10),
  ('ADDRESS','WATER_BILL',      'Water Bill',          'confidential', true,  90,  true,  false, 20),
  ('ADDRESS','GAS_BILL',        'Gas Bill',            'confidential', true,  90,  true,  false, 30),
  ('ADDRESS','LANDLINE_BILL',   'Landline Bill',       'confidential', true,  90,  true,  false, 40),
  ('ADDRESS','RENT_AGREEMENT',  'Registered Rent Agreement','confidential', true, 365, false, false, 50),

  -- ── Income: salaried (Phase 15 §3) ───────────────────────────────────────
  ('INCOME_SAL','SALARY_SLIP',      'Salary Slip',              'confidential', false, null, true,  false, 10),
  ('INCOME_SAL','FORM_16',          'Form 16',                  'confidential', false, null, true,  false, 20),
  ('INCOME_SAL','SALARY_CERTIFICATE','Salary Certificate',      'confidential', false, null, false, false, 30),
  ('INCOME_SAL','SALARY_ACCT_STMT', 'Salary Account Statement', 'confidential', false, null, true,  false, 40),
  ('INCOME_SAL','EMPLOYMENT_LETTER','Employment Confirmation Letter','confidential', false, null, false, false, 50),
  ('INCOME_SAL','APPOINTMENT_LETTER','Appointment Letter',      'confidential', false, null, false, false, 60),

  -- ── Income: self-employed (Phase 15 §4) ──────────────────────────────────
  ('INCOME_SE','ITR',            'Income Tax Return',        'confidential', false, null, true,  false, 10),
  ('INCOME_SE','COMPUTATION',    'Computation of Income',     'confidential', false, null, true,  false, 20),
  ('INCOME_SE','BALANCE_SHEET',  'Balance Sheet',             'confidential', false, null, true,  false, 30),
  ('INCOME_SE','PROFIT_LOSS',    'Profit & Loss Account',     'confidential', false, null, true,  false, 40),
  ('INCOME_SE','GSTR1',          'GSTR-1',                    'confidential', false, null, true,  false, 50),
  ('INCOME_SE','GSTR3B',         'GSTR-3B',                   'confidential', false, null, true,  false, 60),
  ('INCOME_SE','BIZ_BANK_STMT',  'Business Bank Statement',   'confidential', false, null, true,  false, 70),
  ('INCOME_SE','CA_CERTIFICATE', 'CA Certificate',            'confidential', false, null, false, false, 80),

  -- ── Business (Phase 15 §5) ───────────────────────────────────────────────
  ('BUSINESS','GST_CERTIFICATE', 'GST Registration Certificate','confidential', false, null, true,  false, 10),
  ('BUSINESS','UDYAM',           'Udyam Registration',        'confidential', false, null, true,  false, 20),
  ('BUSINESS','PARTNERSHIP_DEED','Partnership Deed',          'confidential', false, null, false, false, 30),
  ('BUSINESS','LLP_AGREEMENT',   'LLP Agreement',             'confidential', false, null, false, false, 40),
  ('BUSINESS','MOA',             'Memorandum of Association', 'confidential', false, null, false, false, 50),
  ('BUSINESS','AOA',             'Articles of Association',   'confidential', false, null, false, false, 60),
  ('BUSINESS','BOARD_RESOLUTION','Board Resolution',          'confidential', false, null, false, false, 70),
  ('BUSINESS','SHOP_ESTABLISHMENT','Shop & Establishment Certificate','confidential', true, 1825, false, false, 80),
  ('BUSINESS','TRADE_LICENCE',   'Trade Licence',             'confidential', true,  365, false, false, 90),

  -- ── Property (Phase 15 §6 + Phase 8 checklist) ───────────────────────────
  ('PROPERTY','SALE_DEED',       'Registered Sale Deed',      'confidential', false, null, true,  false, 10),
  ('PROPERTY','GIFT_DEED',       'Gift Deed',                 'confidential', false, null, false, false, 20),
  ('PROPERTY','PARTITION_DEED',  'Partition Deed',            'confidential', false, null, false, false, 30),
  ('PROPERTY','RELEASE_DEED',    'Release Deed',              'confidential', false, null, false, false, 40),
  ('PROPERTY','CONVEYANCE_DEED', 'Conveyance Deed',           'confidential', false, null, false, false, 50),
  ('PROPERTY','ALLOTMENT_LETTER','Allotment Letter',          'confidential', false, null, false, false, 60),
  ('PROPERTY','POSSESSION_LETTER','Possession Letter',        'confidential', false, null, false, false, 70),
  ('PROPERTY','CHAIN_DOCUMENTS', 'Chain of Title Documents',  'confidential', false, null, false, false, 80),
  ('PROPERTY','MUTATION',        'Mutation Record',           'confidential', false, null, false, false, 90),
  ('PROPERTY','PROPERTY_TAX',    'Property Tax Receipt',      'confidential', true,  365, true,  false, 100),
  ('PROPERTY','KHATA',           'Khata / Municipal Record',  'confidential', false, null, false, false, 110),
  ('PROPERTY','LAND_REVENUE',    'Land Revenue Receipt',      'confidential', true,  365, false, false, 120),
  ('PROPERTY','APPROVED_PLAN',   'Approved Building Plan',    'confidential', false, null, false, false, 130),
  ('PROPERTY','LAYOUT_PLAN',     'Layout Approval',           'confidential', false, null, false, false, 140),
  ('PROPERTY','OC',              'Occupancy Certificate',     'confidential', false, null, false, false, 150),
  ('PROPERTY','CC',              'Completion Certificate',    'confidential', false, null, false, false, 160),
  ('PROPERTY','DEV_AUTH_APPROVAL','Development Authority Approval','confidential', false, null, false, false, 170),
  ('PROPERTY','ENCUMBRANCE_CERT','Encumbrance Certificate',   'confidential', true,  90,  false, false, 180),
  ('PROPERTY','SOCIETY_NOC',     'Society NOC',               'confidential', true,  180, false, false, 190),
  ('PROPERTY','BUILDER_NOC',     'Builder NOC',               'confidential', true,  180, false, false, 200),
  ('PROPERTY','SHARE_CERTIFICATE','Share Certificate',        'confidential', false, null, false, false, 210),
  ('PROPERTY','MAINTENANCE_CLEARANCE','Maintenance Clearance','confidential', true,  180, false, false, 220),

  -- ── Legal (Phase 15 §7) ──────────────────────────────────────────────────
  ('LEGAL','LEGAL_OPINION',   'Legal Opinion',            'confidential', false, null, false, false, 10),
  ('LEGAL','ADVOCATE_REPORT', 'Advocate Report',          'confidential', false, null, false, false, 20),
  ('LEGAL','TITLE_SEARCH',    'Title Search Report',      'confidential', false, null, false, false, 30),
  ('LEGAL','LITIGATION_SEARCH','Litigation Search Report','confidential', false, null, false, false, 40),
  ('LEGAL','MORTGAGE_DOCS',   'Mortgage Documents',       'confidential', false, null, false, false, 50),

  -- ── Technical (Phase 15 §8) ──────────────────────────────────────────────
  ('TECHNICAL','VALUATION_REPORT','Valuation Report',       'confidential', false, null, false, false, 10),
  ('TECHNICAL','SITE_INSPECTION', 'Site Inspection Report', 'confidential', false, null, false, false, 20),
  ('TECHNICAL','PROPERTY_PHOTOS', 'Property Photographs',   'confidential', false, null, false, false, 30),
  ('TECHNICAL','MEASUREMENT_SHEET','Measurement Sheet',     'confidential', false, null, false, false, 40),
  ('TECHNICAL','CONSTRUCTION_STAGE','Construction Stage Report','confidential', false, null, false, false, 50),

  -- ── Banking (Phase 15 §9) ────────────────────────────────────────────────
  ('BANKING','LOAN_APPLICATION','Loan Application Form',    'confidential', false, null, false, false, 10),
  ('BANKING','SANCTION_LETTER', 'Sanction Letter',          'confidential', false, null, false, false, 20),
  ('BANKING','LOGIN_ACK',       'Login Acknowledgement',    'confidential', false, null, false, false, 30),
  ('BANKING','BANK_QUERY',      'Bank Query',               'confidential', false, null, false, false, 40),
  ('BANKING','QUERY_REPLY',     'Query Reply',              'confidential', false, null, false, false, 50),
  ('BANKING','DISBURSEMENT_ADVICE','Disbursement Advice',   'confidential', false, null, false, false, 60)
) as x(cat, code, name, cls, expiry, validity, ocr, mask, ord)
join document_categories dc on dc.code = x.cat
on conflict (code) do update
  set name = excluded.name,
      classification = excluded.classification,
      has_expiry = excluded.has_expiry,
      default_validity_days = excluded.default_validity_days;

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. PANEL COORDINATOR ROLES
-- ═══════════════════════════════════════════════════════════════════════════
-- Phase 8 and Phase 9 organisation charts both name a coordinator sitting
-- between the officer and the external panel member. Phase 05 seeded the
-- manager and officer roles but not these.

do $$
declare v_company uuid;
begin
  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;
  if v_company is null then return; end if;

  insert into roles (company_id, code, name, description, principal_type, scope_level)
  values
    (v_company, 'panel_advocate_coordinator', 'Panel Advocate Coordinator',
     'Assigns cases to panel advocates and tracks legal report submission.',
     'employee', 'department'),
    (v_company, 'panel_valuer_coordinator', 'Panel Valuer Coordinator',
     'Assigns inspections to panel valuers and tracks report submission.',
     'employee', 'department')
  on conflict (company_id, code) where deleted_at is null do nothing;

  -- Permission mapping, mirroring the officer roles plus vendor management.
  insert into role_permissions (role_id, permission_id)
  select r.id, p.id
  from (values
    ('panel_advocate_coordinator',
     array['dashboard.view','legal.view','legal.edit','properties.view',
           'applications.view','documents.view','documents.create','reports.view']),
    ('panel_valuer_coordinator',
     array['dashboard.view','technical.view','technical.edit','properties.view',
           'applications.view','documents.view','documents.create','reports.view'])
  ) as x(role_code, perms)
  join roles r on r.code = x.role_code
              and r.company_id = v_company
              and r.deleted_at is null
  join permissions p on p.code = any (x.perms)
  on conflict (role_id, permission_id) do nothing;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. PROPERTY DOCUMENT CHECKLIST  (Phase 8 "Property Document Checklist")
-- ═══════════════════════════════════════════════════════════════════════════
-- Which property documents are mandatory for a secured file. Scoped to
-- applies_to='property' so they attach to the collateral, not the applicant.

insert into document_requirements (
  document_type_id, applies_to, is_mandatory, min_count, notes
)
select dt.id, 'property', x.mandatory, 1, x.note
from (values
  ('SALE_DEED',      true,  'Ownership: registered instrument of title'),
  ('CHAIN_DOCUMENTS',true,  'Chain of title for the documented period'),
  ('MUTATION',       true,  'Revenue record in the current owner name'),
  ('PROPERTY_TAX',   true,  'Latest paid receipt'),
  ('APPROVED_PLAN',  true,  'Sanctioned building plan'),
  ('ENCUMBRANCE_CERT', true,'Encumbrance certificate for the documented period'),
  ('OC',             false, 'Occupancy certificate - completed buildings'),
  ('CC',             false, 'Completion certificate - completed buildings'),
  ('SOCIETY_NOC',    false, 'Society NOC - apartments and society properties'),
  ('BUILDER_NOC',    false, 'Builder NOC - under-construction properties'),
  ('KHATA',          false, 'Municipal record where applicable'),
  ('LAYOUT_PLAN',    false, 'Layout approval for plots')
) as x(code, mandatory, note)
join document_types dt on dt.code = x.code
where not exists (
  select 1 from document_requirements dr
  where dr.document_type_id = dt.id
    and dr.applies_to = 'property'
    and dr.product_id is null
);

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. DEFICIENCY MANAGEMENT  (Phase 09 Step 6)
-- ═══════════════════════════════════════════════════════════════════════════
-- A deficiency is a document-level defect found during verification. It is
-- distinct from a query (`application_queries`), which is a question about a
-- file: a deficiency always names a specific document requirement and has a
-- correction cycle attached.
--
-- Types are documented across Phase 15 DMS ("Missing Documents Report",
-- "Document Rejection Report", "Expiring Documents Report", "Duplicate document
-- detection", "Image quality checks").
--
-- It reuses the task, notification and timeline engines rather than
-- reimplementing them.

create table deficiencies (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references companies (id) on delete restrict,
  deficiency_number text,

  -- What it is about. An application is always present; the document and
  -- property narrow it.
  application_id    uuid not null references applications (id) on delete cascade,
  document_id       uuid references documents (id) on delete set null,
  document_type_id  uuid references document_types (id) on delete set null,
  property_id       uuid references properties (id) on delete set null,
  -- Which verification raised it.
  legal_review_id   uuid references legal_reviews (id) on delete set null,
  technical_review_id uuid references technical_reviews (id) on delete set null,

  -- missing | incorrect | expired | unreadable | duplicate
  deficiency_type   text not null,
  severity          priority_level not null default 'medium',
  -- Blocks the verification from completing until cleared.
  is_blocking       boolean not null default true,

  title             text not null,
  description       text,
  required_action   text,

  -- open | sent | in_progress | resolved | waived | cancelled
  status            text not null default 'open',

  raised_by         uuid references users (id) on delete set null,
  raised_by_department_id uuid references departments (id) on delete set null,
  raised_at         timestamptz not null default now(),

  -- Who must fix it.
  assigned_to_employee_id uuid references employees (id) on delete set null,
  assigned_to_department_id uuid references departments (id) on delete set null,
  -- Correction requests reach the customer or the partner.
  notify_customer   boolean not null default false,
  notify_partner    boolean not null default false,

  due_at            timestamptz,
  sent_at           timestamptz,
  resolved_at       timestamptz,
  resolved_by       uuid references users (id) on delete set null,
  resolution_notes  text,
  -- The replacement document supplied to clear it.
  resolution_document_id uuid references documents (id) on delete set null,

  waived_by         uuid references users (id) on delete set null,
  waiver_reason     text,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,

  constraint deficiencies_type check (deficiency_type in
    ('missing','incorrect','expired','unreadable','duplicate')),
  constraint deficiencies_status check (status in
    ('open','sent','in_progress','resolved','waived','cancelled')),
  constraint deficiencies_waiver check (status <> 'waived' or waiver_reason is not null),
  constraint deficiencies_resolution check (status <> 'resolved' or resolved_at is not null),
  -- A 'missing' deficiency has no document yet; every other type must name one.
  constraint deficiencies_document_present check (
    deficiency_type = 'missing' or document_id is not null or document_type_id is not null)
);

create unique index uq_deficiencies_number on deficiencies (company_id, deficiency_number)
  where deficiency_number is not null and deleted_at is null;
create index idx_deficiencies_application on deficiencies (application_id)
  where deleted_at is null;
create index idx_deficiencies_open on deficiencies (application_id)
  where deleted_at is null and status in ('open','sent','in_progress');
create index idx_deficiencies_legal on deficiencies (legal_review_id)
  where legal_review_id is not null;
create index idx_deficiencies_technical on deficiencies (technical_review_id)
  where technical_review_id is not null;
create index idx_deficiencies_due on deficiencies (due_at)
  where deleted_at is null and status in ('open','sent','in_progress');
create index idx_deficiencies_document on deficiencies (document_id)
  where document_id is not null;

comment on table deficiencies is
  'Document-level defects found during verification. Distinct from '
  'application_queries: a query asks a question about a file, a deficiency '
  'names a specific document defect and carries a correction cycle.';

comment on column deficiencies.is_blocking is
  'A blocking deficiency prevents its legal/technical review from being '
  'approved. Checked by decide_legal() and decide_technical().';

-- ═══════════════════════════════════════════════════════════════════════════
-- 7. SUMMARY
-- ═══════════════════════════════════════════════════════════════════════════

do $$
declare v_pt int; v_dt int; v_dr int;
begin
  select count(*) into v_pt from property_types;
  select count(*) into v_dt from document_types;
  select count(*) into v_dr from document_requirements where applies_to='property';
  raise notice '0038: % property types, % document types, % property checklist items',
    v_pt, v_dt, v_dr;
end
$$;
