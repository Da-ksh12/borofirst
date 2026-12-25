-- ═══════════════════════════════════════════════════════════════════════════
-- 0081 — HARDEN TABLE PRIVILEGES ON THE ONBOARDING + HR TABLES  (follow-up to 0078/0079)
-- ═══════════════════════════════════════════════════════════════════════════
-- Supabase grants every new public table to the `anon` and `authenticated`
-- roles by default. 0078/0079 rely on row level security to keep these tables
-- safe, and that holds — but the grants themselves were wider than needed:
--
--   • `anon` (not signed in) has no business with any of these tables.
--   • `authenticated` only ever READS them directly. Every write goes through
--     a SECURITY DEFINER workflow function, which runs as the table owner and
--     is unaffected by this change.
--
-- Removing the unused privileges means a future mistaken policy cannot expose
-- or modify these records — the privilege layer refuses first.
-- ═══════════════════════════════════════════════════════════════════════════

begin;

revoke all on
  onboarding_fee_config, onboarding_applications, onboarding_events,
  onboarding_checks, onboarding_documents,
  hr_manpower_requests, hr_candidates, hr_candidate_sensitive, hr_interviews, hr_events
from anon;

revoke insert, update, delete, truncate, references, trigger on
  onboarding_fee_config, onboarding_applications, onboarding_events,
  onboarding_checks, onboarding_documents,
  hr_manpower_requests, hr_candidates, hr_candidate_sensitive, hr_interviews, hr_events
from authenticated;

commit;
