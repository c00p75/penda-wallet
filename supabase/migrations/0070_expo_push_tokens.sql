-- Native push on mobile via Expo's push service. Stored separately from
-- push_subscriptions (which is Web Push VAPID) because the token shape,
-- expiry semantics, and delivery HTTP contract are all different. Fan-out
-- code in _shared/pushDeliver.ts iterates both tables per user.

create table if not exists expo_push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  token text not null unique,
  platform text not null check (platform in ('ios', 'android')),
  device_name text,
  app_version text,
  last_seen_at timestamptz not null default now(),
  failure_count integer not null default 0,
  disabled_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists expo_push_tokens_user_active_idx
  on expo_push_tokens (user_id)
  where disabled_at is null;

alter table expo_push_tokens enable row level security;

-- Users can see and manage only their own device tokens; the service role
-- (edge functions) bypasses RLS to fan out sends.
create policy "select own expo push tokens"
  on expo_push_tokens for select
  using (user_id = auth.uid());

create policy "insert own expo push tokens"
  on expo_push_tokens for insert
  with check (user_id = auth.uid());

create policy "update own expo push tokens"
  on expo_push_tokens for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "delete own expo push tokens"
  on expo_push_tokens for delete
  using (user_id = auth.uid());
