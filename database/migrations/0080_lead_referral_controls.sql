-- ═══════════════════════════════════════════════════════════════════════════
-- 0080 — LEAD REFERRAL CONTROLS  (Channel Partner SOP §4)
-- ═══════════════════════════════════════════════════════════════════════════
-- The SOP says every referral must enter through a controlled registration step
-- "to prevent duplicate leads, unclear ownership and commission disputes":
--
--   • the partner must confirm the customer gave permission for their contact
--     details and loan enquiry to be shared with BOROFIRST
--   • duplicates and existing customers/leads are checked before acceptance
--
-- Neither existed: consent was a UI checkbox that never reached the database,
-- and `is_duplicate` was documented as "set by application logic" that nothing
-- ever ran. Both are now enforced by the database.
--
-- DUPLICATES ARE FLAGGED, NOT BLOCKED. The SOP gives the Branch Sales Manager
-- the decision ("accepts, returns for correction, or flags a duplicate"), and a
-- hard block would also let one partner probe whether a customer is already on
-- the books. The first lead keeps its ownership (and commission attribution);
-- the later one is linked to it via duplicate_of_lead_id for the BSM to settle.
-- ═══════════════════════════════════════════════════════════════════════════

begin;

alter table leads
  add column if not exists consent_confirmed    boolean not null default false,
  add column if not exists consent_confirmed_at timestamptz;

comment on column leads.consent_confirmed is
  'The submitter confirmed the customer permitted sharing their contact details '
  'and loan enquiry with Borofirst. Mandatory for partner-submitted leads.';

create index if not exists idx_leads_phone_open on leads (company_id, phone)
  where deleted_at is null;

-- SECURITY DEFINER on purpose: a partner can only SEE their own leads under
-- RLS, so a check running as the partner would never find a duplicate that came
-- from another partner or an employee. The function only ever writes two
-- columns on the row being inserted; it returns nothing about other leads.
create or replace function leads_referral_controls()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_partner uuid := auth_partner_id();
  v_dup     uuid;
begin
  -- 1. Consent. Partners cannot submit without it.
  if v_partner is not null and new.consent_confirmed is not true then
    raise exception 'Confirm that the customer has given permission to share their contact details with Borofirst'
      using errcode = '22023';
  end if;
  if new.consent_confirmed and new.consent_confirmed_at is null then
    new.consent_confirmed_at := now();
  end if;

  -- 2. Duplicate check: same mobile, still live, within 90 days.
  if new.phone is not null then
    select l.id into v_dup
      from leads l
     where l.company_id = new.company_id
       and l.phone = new.phone
       and l.deleted_at is null
       and l.id <> new.id
       and l.created_at > now() - interval '90 days'
       and coalesce(l.status::text, '') not in ('lost', 'rejected', 'closed')
     order by l.created_at
     limit 1;
    if v_dup is not null then
      new.is_duplicate := true;
      new.duplicate_of_lead_id := v_dup;
    end if;
  end if;

  return new;
end;
$$;

-- Trigger names fire alphabetically; 'leads_before_insert' (0048/0077) fills
-- company_id and ownership first, so this one ('zz_…') sees a complete row.
drop trigger if exists zz_leads_referral_controls on leads;
create trigger zz_leads_referral_controls
  before insert on leads
  for each row execute function leads_referral_controls();

revoke all on function leads_referral_controls() from public, anon, authenticated;

commit;
