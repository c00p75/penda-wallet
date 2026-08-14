-- Re-engagement nudges: a daily cron that sends a soft "we miss you" push to
-- users who have stopped opening the app. All existing gates (opt-in, quiet
-- hours, adaptive cadence, rate limit) still apply through notifyUser; this
-- migration only adds the tracking column, the client-callable bump RPC, and
-- the daily schedule.

alter table profiles
  add column if not exists last_active_at timestamptz;

comment on column profiles.last_active_at is
  'Wall-clock of the last time the user opened the app. Bumped via bump_last_active(); used by reengagement-nudge.';

-- Backfill existing users so the first cron pass doesn't fire a burst of
-- "long time no see" pushes at rows that just don't have a value yet.
update profiles
  set last_active_at = greatest(coalesce(last_active_at, created_at), created_at)
  where last_active_at is null;

create index if not exists profiles_last_active_at_idx
  on profiles (last_active_at)
  where notification_opt_in;

-- Cheap RPC: authenticated user marks themselves active. Throttled client-side
-- (once per app open / foreground return), and the actual write only happens
-- when the previous value is older than 15 minutes to keep write volume low.
create or replace function bump_last_active()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Not authenticated';
  end if;

  update profiles
    set last_active_at = now()
    where id = v_user
      and (last_active_at is null or last_active_at < now() - interval '15 minutes');
end;
$$;

revoke all on function bump_last_active() from public;
grant execute on function bump_last_active() to authenticated;

-- Daily re-engagement sweep at 16:00 UTC (afternoon in Africa/Europe/Asia,
-- morning in the Americas). Auth matches other crons (Vault cron_secret).
select
  cron.schedule(
    'daily-reengagement-nudge',
    '0 16 * * *',
    $$
    select net.http_post(
      url := 'https://vnlfnepnhbkgwqthzxds.supabase.co/functions/v1/reengagement-nudge',
      headers := jsonb_build_object(
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key'),
        'X-Cron-Secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret'),
        'Content-Type', 'application/json'
      ),
      body := '{}'::jsonb
    );
    $$
  );
