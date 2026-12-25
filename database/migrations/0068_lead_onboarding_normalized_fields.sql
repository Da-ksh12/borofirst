-- ═══════════════════════════════════════════════════════════════════════════
-- 0068 — NORMALIZE SELF-ONBOARDING FIELDS INSTEAD OF JSON-ONLY
-- ═══════════════════════════════════════════════════════════════════════════
-- 0067 stopped the customer onboarding wizard's DOB/gender/employment/income/
-- business-name/requested-product from being silently discarded by capturing
-- them into a single `onboarding_capture` jsonb column. Correct as a rescue
-- from data loss, but a JSON blob is not where operational LOS data should
-- live — nothing downstream (credit assessment, reporting, RLS-filtered
-- queries) can filter, aggregate or type-check against it.
--
-- Two of the fields the wizard collects (`date_of_birth`, `gender`) have an
-- exact, already-typed home on `customers` (0006) — `gender_type` here is the
-- literal same enum. Those get real columns and, from 0069, are copied onto
-- the customer record `convert_lead_to_application()` creates.
--
-- The rest (employment type/category, monthly income, existing EMI, business
-- name) belong on `customer_employments` (0006 again), but that table also
-- carries `profile_type`/`employer_category` classification that only a
-- human should assign — the wizard's free-text choices ("Business Owner",
-- "Professional (CA, Doctor, etc.)"...) don't map 1:1 onto
-- `salaried | self_employed_professional | self_employed_business |
-- pensioner` without a judgment call. Auto-inserting a guessed-classification
-- employment row would trade "data loss" for "confidently wrong data", which
-- is worse. These get real, typed, queryable columns on `leads` instead —
-- structured for the RM who reviews the lead (already surfaced in the
-- Self-Submitted Details panel, 0067) to copy correctly into
-- `customer_employments` alongside the classification only they can make.
--
-- Requested product is similarly real but not resolvable to a `product_id`
-- right now: production holds exactly one real product row today ("Home
-- Loan — Purchase"), and the wizard's eight generic category labels don't
-- match product names — matching them would be a guess, not a fix. Stored as
-- the customer's own stated intent, normalized as a plain column rather than
-- buried in JSON, for the RM to resolve to a real product/lender by hand.
-- ═══════════════════════════════════════════════════════════════════════════

alter table leads
  add column date_of_birth        date,
  add column gender               gender_type,
  add column requested_product_label text,
  add column employment_type      text,
  add column employment_category  text,
  add column monthly_income       numeric(18,2) check (monthly_income is null or monthly_income >= 0),
  add column existing_emi         numeric(18,2) check (existing_emi is null or existing_emi >= 0),
  add column business_name        text;

comment on column leads.date_of_birth is 'Self-declared at onboarding; not yet identity-verified. Copied onto customers.date_of_birth at conversion (0069).';
comment on column leads.gender is 'Self-declared at onboarding. Copied onto customers.gender at conversion (0069).';
comment on column leads.requested_product_label is 'Free-text product the customer picked in the onboarding wizard — not a product_id. The wizard''s generic category labels ("Home Loan", "Business Loan"...) do not match real product names, and there is exactly one real product row in production as of this migration, so auto-resolving to product_id would be a guess. An RM resolves this to a real product/lender by hand.';
comment on column leads.employment_type is 'Self-declared employment type/occupation from onboarding (e.g. "Salaried", "Self-Employed", "Business Owner"). Free text, not customer_employments.profile_type''s constrained vocabulary — an RM classifies it correctly when building the full employment record.';
comment on column leads.employment_category is 'Self-declared employer category from onboarding (e.g. "Government / PSU", "Private Sector"). Same caveat as employment_type.';
comment on column leads.monthly_income is 'Self-declared monthly income from onboarding — not yet income-verified.';
comment on column leads.existing_emi is 'Self-declared existing EMI obligation from onboarding.';
comment on column leads.business_name is 'Self-declared employer/business name from onboarding.';
