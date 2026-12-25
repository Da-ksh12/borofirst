-- ═══════════════════════════════════════════════════════════════════════════
-- 0062 — ACTIVATE A USER'S PROFILE ROW WHEN THEY ACCEPT THEIR INVITE
-- ═══════════════════════════════════════════════════════════════════════════
-- Found live: a real invited user could sign in, but every self-service write
-- (profile edit, avatar, anything routed through auth_user_id()) failed with
-- "new row violates row-level security policy". Root cause traced to
-- auth_user_id() (0020) itself:
--
--   select u.id from users u
--   where u.auth_user_id = auth.uid() and u.status = 'active' limit 1;
--
-- `admin-create-user` inserts every new profile as status = 'pending_activation'
-- (by design — the account shouldn't count as active until the invite is
-- actually accepted). But nothing, anywhere in this codebase — not the
-- client (AuthCallback.tsx just redirects to /dashboard), not the database —
-- ever flipped that status to 'active' afterwards. auth_user_id() requiring
-- 'active' then means it returns NULL for every real invitee forever, which
-- breaks not just the profile page but get_my_auth_context() itself and
-- every RLS policy built on auth_user_id() (users_self_update among them —
-- exactly the error reported). This had never been caught because every
-- account used for testing this session was seeded directly as 'active',
-- never carried through the real invite-acceptance path.
--
-- Supabase sets auth.users.email_confirmed_at the moment someone accepts an
-- invite and sets their password — the standard signal that a signup was
-- actually completed. This trigger watches exactly that transition and
-- activates the matching public.users row, the same way admin-create-user's
-- own SECURITY DEFINER pattern already reaches across the auth/public
-- boundary elsewhere in this schema.
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on
begin;

create or replace function activate_user_on_email_confirmation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.email_confirmed_at is not null and old.email_confirmed_at is null then
    update public.users
    set status = 'active'
    where auth_user_id = new.id
      and status = 'pending_activation';
  end if;
  return new;
end;
$$;

comment on function activate_user_on_email_confirmation is
  'Flips a users row from pending_activation to active the moment its '
  'matching auth.users row confirms email (invite accepted / signup '
  'completed) — without this, auth_user_id() never resolves for that '
  'person and every self-service RLS policy built on it silently refuses '
  'them, forever, with no path to self-recover.';

drop trigger if exists trg_activate_user_on_email_confirmation on auth.users;
create trigger trg_activate_user_on_email_confirmation
  after update of email_confirmed_at on auth.users
  for each row execute function activate_user_on_email_confirmation();

commit;
