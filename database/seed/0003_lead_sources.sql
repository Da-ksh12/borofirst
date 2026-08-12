-- ═══════════════════════════════════════════════════════════════════════════
-- SEED — LEAD SOURCES
-- ═══════════════════════════════════════════════════════════════════════════
-- Verbatim from "Borofirst master business requirement document.md",
-- STEP 9 — LEAD MANAGEMENT, "All Lead Sources (as documented)". This is a
-- fixed enumeration the client already wrote down, not a rate or a business
-- decision pending approval — the same category as the states seed (BUG-03),
-- not the same category as commission rates (which stay at zero).
--
-- `is_automated` is set only for the two sources the document itself
-- describes as system-to-system feeds ("API", "Import (bulk upload)").
-- `is_paid` is set only for the three sources the document names as paid
-- advertising ("Facebook Ads", "Instagram Ads", "Google Ads"). Both are read
-- directly off the source's own name, not inferred.
--
-- Without this seed, `leads.lead_source_id` — NOT NULL, no default — cannot
-- be satisfied by any lead, staff-entered or customer self-service. That was
-- the second of two reasons lead creation returned nothing before this sprint
-- (the first being CreateLeadModal.tsx never calling Supabase at all).
-- ═══════════════════════════════════════════════════════════════════════════

insert into lead_sources (code, name, channel_group, is_automated, is_paid, sort_order) values
  -- Digital
  ('WEBSITE',        'Company Website',        'digital', false, false, 10),
  ('MOBILE_APP',      'Mobile App',              'digital', false, false, 20),
  ('WHATSAPP',        'WhatsApp',                'digital', false, false, 30),
  ('FACEBOOK_ADS',    'Facebook Ads',            'digital', false, true,  40),
  ('INSTAGRAM_ADS',   'Instagram Ads',           'digital', false, true,  50),
  ('GOOGLE_ADS',      'Google Ads',              'digital', false, true,  60),
  ('GOOGLE_BUSINESS', 'Google Business Profile', 'digital', false, false, 70),
  ('LINKEDIN',        'LinkedIn',                'digital', false, false, 80),
  ('YOUTUBE',         'YouTube',                 'digital', false, false, 90),
  ('EMAIL_CAMPAIGN',  'Email Campaign',          'digital', false, false, 100),
  -- Offline
  ('WALKIN',          'Walk-in Customer',        'offline', false, false, 110),
  ('BRANCH_VISIT',    'Branch Visit',            'offline', false, false, 120),
  ('TELECALLING',     'Telecalling',             'offline', false, false, 130),
  ('EXHIBITION',      'Property Exhibition',     'offline', false, false, 140),
  ('LOAN_CAMP',       'Loan Camp',               'offline', false, false, 150),
  ('CORPORATE_CAMP',  'Corporate Camp',          'offline', false, false, 160),
  -- Partner
  ('MASTER_DSA',      'Master DSA',              'partner', false, false, 170),
  ('BRANCH_DSA',      'Branch DSA',              'partner', false, false, 180),
  ('CHANNEL_PARTNER', 'Channel Partner',         'partner', false, false, 190),
  ('CONNECTOR',       'Connector',               'partner', false, false, 200),
  ('REFERRAL_PARTNER','Referral Partner',        'partner', false, false, 210),
  ('BUILDER',         'Builder',                 'partner', false, false, 220),
  ('PROPERTY_DEALER', 'Property Dealer',         'partner', false, false, 230),
  ('CA_CS_CMA',       'CA/CS/CMA',               'partner', false, false, 240),
  ('INSURANCE_PARTNER','Insurance Partner',      'partner', false, false, 250),
  -- Internal
  ('API',             'API',                     'internal', true,  false, 260),
  ('IMPORT',          'Import (bulk upload)',    'internal', true,  false, 270),
  ('MANUAL_ENTRY',    'Manual Entry',            'internal', false, false, 280),
  ('PHONE',           'Phone',                   'internal', false, false, 290),
  ('CUSTOMER_REFERRAL','Existing Customer Referral','internal',false, false, 300),
  ('EMPLOYEE_REFERENCE','Employee Reference',    'internal', false, false, 310)
on conflict (code) do update
   set name = excluded.name,
       channel_group = excluded.channel_group,
       is_automated = excluded.is_automated,
       is_paid = excluded.is_paid,
       sort_order = excluded.sort_order,
       updated_at = now();

do $$
begin
  raise notice 'Lead sources seeded: %', (select count(*) from lead_sources);
end
$$;
