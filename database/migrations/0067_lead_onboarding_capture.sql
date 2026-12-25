-- ═══════════════════════════════════════════════════════════════════════════
-- 0067 — STOP DISCARDING SELF-SERVICE ONBOARDING DATA
-- ═══════════════════════════════════════════════════════════════════════════
-- Found during the pre-UAT audit: the customer self-onboarding wizard
-- (src/pages/onboarding/customer/page.tsx) collects date of birth, gender,
-- employment type/category, monthly income, existing EMI, business name and
-- the requested product — then shows "Application Submitted!" — but only
-- first_name/last_name/phone/email/pincode/state_id/requested_amount/
-- property_location/pan are actually written to `leads`. None of the fields
-- above have a first-class column on `leads` (they belong on `customers` /
-- `customer_employments`, populated once a human does full data entry at
-- conversion), so every one of them was silently thrown away between the
-- browser and the database — a genuine data-loss defect, not a display gap.
--
-- Fix: a single jsonb column that captures the wizard's raw answers verbatim,
-- in the spirit already documented on `leads` ("Raw capture fields — retained
-- verbatim even after conversion so lead quality ... can be audited against
-- what was actually submitted", 0007). This is not a new relational model for
-- employment/income — that already exists (customer_employments, Phase 5/13)
-- and is populated by a human during conversion — it only stops the self-
-- reported values from vanishing before that human ever sees them.
-- ═══════════════════════════════════════════════════════════════════════════

alter table leads add column onboarding_capture jsonb;

comment on column leads.onboarding_capture is
  'Raw answers from the customer self-onboarding wizard that have no first-class column on leads (dob, gender, employment_type, employment_category, monthly_income, existing_emi, business_name, requested product label). Reference only — an RM copies the relevant values into customers/customer_employments during conversion; this column is never read by workflow logic.';
