-- ═══════════════════════════════════════════════════════════════════════════
-- 0047 — SCHEDULE THE EVENT WORKER  (BUG-02)
-- ═══════════════════════════════════════════════════════════════════════════
-- `scheduled_jobs` has described the cadence since 0025 ('* * * * *',
-- 'edge:event-worker'), but that table is DECLARATIVE — a statement of intent
-- with nothing executing it. Neither pg_cron nor pg_net was installed, so the
-- outbox has never been drained. Every event ever emitted would have sat in
-- `event_deliveries` forever.
--
-- This migration makes the declaration real:
--   1. pg_cron  — runs the schedule
--   2. pg_net   — issues the HTTP call from inside Postgres
--   3. Vault    — holds the worker secret and the URL, so neither is in
--                 cron.job.command in plaintext for anyone with pg_cron access
--
-- ── Why not just trust the network ──────────────────────────────────────────
-- The worker is service_role end to end. Its own guard (`callerIsService`)
-- refuses anything without the secret, verified against the deployed function:
-- the anon key gets 403. This migration is the other half — the only holder of
-- the secret is the scheduler, and it reads it from Vault at call time rather
-- than embedding it in the job definition.
--
-- ── Usage ───────────────────────────────────────────────────────────────────
--   psql "$CONN" -v ON_ERROR_STOP=1 \
--        -v worker_secret="$(cat secret)" \
--        -f database/migrations/0047_schedule_event_worker.sql
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on

begin;

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- ── Secrets ─────────────────────────────────────────────────────────────────
-- Vault encrypts at rest; `vault.decrypted_secrets` is readable only by
-- postgres/service_role, so the secret never appears in a job listing.
select set_config('borofirst.worker_secret', :'worker_secret', false);
select set_config('borofirst.anon_key', :'anon_key', false);

do $$
declare
  v_secret text := current_setting('borofirst.worker_secret', true);
  v_anon   text := current_setting('borofirst.anon_key', true);
  v_url    text := 'https://pdvsmxnznbubsbgdcdjy.supabase.co/functions/v1/event-worker';
begin
  if v_secret is null or btrim(v_secret) = '' then
    raise exception
      'worker_secret is required: psql -v worker_secret=... (must match the '
      'EVENT_WORKER_SECRET set with `supabase secrets set`)';
  end if;

  -- Replace rather than duplicate, so re-running rotates cleanly.
  if exists (select 1 from vault.secrets where name = 'event_worker_secret') then
    perform vault.update_secret(
      (select id from vault.secrets where name = 'event_worker_secret'), v_secret);
  else
    perform vault.create_secret(v_secret, 'event_worker_secret',
      'Shared secret the scheduler presents to the event-worker Edge Function.');
  end if;

  if exists (select 1 from vault.secrets where name = 'event_worker_url') then
    perform vault.update_secret(
      (select id from vault.secrets where name = 'event_worker_url'), v_url);
  else
    perform vault.create_secret(v_url, 'event_worker_url',
      'Endpoint of the event-worker Edge Function.');
  end if;

  -- The anon key is PUBLIC — it ships in the browser bundle — and is stored
  -- here only because the dispatcher needs it to satisfy the gateway's
  -- `verify_jwt` check. It grants nothing: the worker's own guard rejects it
  -- (verified: anon alone returns 403). The authorisation is x-worker-secret.
  if v_anon is not null and btrim(v_anon) <> '' then
    if exists (select 1 from vault.secrets where name = 'event_worker_anon_key') then
      perform vault.update_secret(
        (select id from vault.secrets where name = 'event_worker_anon_key'), v_anon);
    else
      perform vault.create_secret(v_anon, 'event_worker_anon_key',
        'Public anon key; satisfies the Edge gateway verify_jwt check only.');
    end if;
  end if;
end
$$;

-- ── The dispatcher ──────────────────────────────────────────────────────────
-- A function rather than an inline cron command, so the secret is read at call
-- time and `cron.job.command` stays free of credentials.
create or replace function public.dispatch_event_worker()
returns bigint
language plpgsql
security definer
set search_path = public, net, vault, pg_temp
as $$
declare
  v_secret  text;
  v_anon    text;
  v_url     text;
  v_request bigint;
begin
  select decrypted_secret into v_secret
    from vault.decrypted_secrets where name = 'event_worker_secret';
  select decrypted_secret into v_url
    from vault.decrypted_secrets where name = 'event_worker_url';
  select decrypted_secret into v_anon
    from vault.decrypted_secrets where name = 'event_worker_anon_key';

  if v_secret is null or v_url is null then
    raise exception 'event_worker secret/url missing from Vault; re-run 0047';
  end if;

  -- Fire and forget. pg_net is async: the response lands in net._http_response
  -- and the worker's own logging is the record of what it did. Blocking a cron
  -- tick on a 50-second drain would stack ticks behind each other.
  select net.http_post(
    url     := v_url,
    -- Authorization satisfies the gateway's verify_jwt; x-worker-secret is
    -- what actually authorises the call.
    headers := jsonb_build_object(
                 'Content-Type',    'application/json',
                 'Authorization',   'Bearer ' || coalesce(v_anon, ''),
                 'x-worker-secret', v_secret),
    body    := '{}'::jsonb,
    timeout_milliseconds := 55000
  ) into v_request;

  update scheduled_jobs
     set last_run_at = now(),
         next_run_at = now() + interval '1 minute'
   where code = 'dispatch_events';

  return v_request;
end
$$;

comment on function public.dispatch_event_worker is
  'Invoked every minute by pg_cron. Reads the worker secret from Vault and '
  'POSTs to the event-worker Edge Function. See migration 0047.';

revoke execute on function public.dispatch_event_worker() from public, anon, authenticated;

-- ── The schedule ────────────────────────────────────────────────────────────
do $$
begin
  -- Unschedule first so re-running does not accumulate duplicate jobs, each
  -- draining the same outbox concurrently.
  if exists (select 1 from cron.job where jobname = 'dispatch_events') then
    perform cron.unschedule('dispatch_events');
  end if;

  perform cron.schedule(
    'dispatch_events',
    '* * * * *',
    $cron$select public.dispatch_event_worker();$cron$
  );

  -- 0025 also declared a SQL-only job; it needs no HTTP hop.
  if exists (select 1 from cron.job where jobname = 'reclaim_stale_deliveries') then
    perform cron.unschedule('reclaim_stale_deliveries');
  end if;

  perform cron.schedule(
    'reclaim_stale_deliveries',
    '*/5 * * * *',
    $cron$select public.reclaim_stale_deliveries(10);$cron$
  );
end
$$;

-- ── Assertions ──────────────────────────────────────────────────────────────
do $$
declare v_jobs int;
begin
  select count(*) into v_jobs
    from cron.job
   where jobname in ('dispatch_events', 'reclaim_stale_deliveries')
     and active;

  if v_jobs <> 2 then
    raise exception 'expected 2 active cron jobs, found %', v_jobs;
  end if;

  if not exists (select 1 from vault.decrypted_secrets where name = 'event_worker_secret') then
    raise exception 'event_worker_secret not readable from Vault';
  end if;

  raise notice 'Event worker scheduled: % active cron jobs, secret in Vault.', v_jobs;
end
$$;

commit;
