# Push notifications runbook

Everything you need to check when push notifications aren't firing, plus a
quick tour of the three delivery paths: web push, native mobile push, and
re-engagement.

## Delivery paths

| Channel | Table | Sender | Fires from |
|---|---|---|---|
| Web PWA (VAPID) | `push_subscriptions` | `_shared/push.ts` → `web-push` npm | Any `notifyUser()` call |
| Native mobile (Expo) | `expo_push_tokens` | `_shared/expoPush.ts` → `https://exp.host/--/api/v2/push/send` | Any `notifyUser()` call |
| In-app inbox | `notifications` | `notifyUser()` insert | Always, even when push is off |

`pushDeliver.deliverPushToUser()` fans out over both push tables. In-app
inbox rows are inserted regardless, so users still see notifications even
without a delivery channel.

## Scheduled senders

All triggered by pg_cron with `X-Cron-Secret` from Vault:

| Cron job | Time (UTC) | Function |
|---|---|---|
| `daily-morning-money-minute` | 06:00 | `morning-money-minute` |
| `daily-bill-reminders` | 08:00 | `bill-reminders` |
| `daily-debt-reminders` | 08:05 | `debt-reminders` |
| `daily-companion-rituals` | 15:00 | `companion-rituals` (job: daily) |
| `daily-reengagement-nudge` | 16:00 | `reengagement-nudge` |
| `daily-burn-rate-nudge` | 17:00 | `burn-rate-nudge` |
| `weekly-companion-letter` | Sun 16:00 | `companion-rituals` (job: weekly_letter) |
| `weekly-insights` | Sun 20:00 | `generate-insights` |
| `push-outbox-retry` | */5 min | `push-retry` |

## Required config

### Supabase edge function secrets

| Secret | Purpose |
|---|---|
| `VAPID_PUBLIC_KEY` | Web push signing |
| `VAPID_PRIVATE_KEY` | Web push signing |
| `VAPID_SUBJECT` | Optional, defaults to `mailto:support@pendawallet.app` |
| `EXPO_ACCESS_TOKEN` | Optional but recommended for Expo push (rate limits, receipts) |
| `CRON_SECRET` | Cron auth header (must match Vault `cron_secret`) |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | Standard |

Generate VAPID keys once:

```bash
npx web-push generate-vapid-keys
```

Set them via `supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=...`
and mirror the public key into `apps/web/.env` as `VITE_VAPID_PUBLIC_KEY`.

### Web client

- `VITE_VAPID_PUBLIC_KEY` must match the edge function's `VAPID_PUBLIC_KEY`.
- User must tap "Push on this device" in Settings and grant browser permission.

### Mobile client

- `apps/mobile/app.json` → `extra.eas.projectId` must be set to a real EAS
  project id (run `npx eas init`). The placeholder `REPLACE_WITH_EAS_PROJECT_ID`
  will cause `registerForExpoPush()` to return `no_project_id`.
- User must tap "Push on this device" in Settings.
- iOS requires a production Apple push cert (EAS Build handles it).

### pg_cron URLs

Migrations hardcode `https://vnlfnepnhbkgwqthzxds.supabase.co/functions/v1/*`.
If you clone the project into a different Supabase project, add a migration
that reschedules each cron with the new URL.

## Diagnosing "no push for me"

Substitute your user id in the queries below and run them in the Supabase SQL editor.

### 1. Are we allowed to push?

```sql
select
  id,
  notification_opt_in,
  notification_prefs,
  companion_prefs,
  timezone,
  last_active_at,
  engagement_stats
from profiles
where id = 'YOUR_USER_ID';
```

Look for: `notification_opt_in = true`, the specific category (`tips`,
`reminders`, `insights`, `re_engagement`, ...) not set to false, no quiet
hours blocking now, and a plausible `timezone`.

### 2. Do we have any delivery channels?

```sql
select id, endpoint, last_seen_at, failure_count, disabled_at, user_agent
from push_subscriptions
where user_id = 'YOUR_USER_ID';

select id, token, platform, device_name, failure_count, disabled_at, last_seen_at
from expo_push_tokens
where user_id = 'YOUR_USER_ID';
```

If both are empty, we cannot push. Open Settings and enable push on the
device you use.

### 3. Did the inbox receive anything?

```sql
select id, kind, title, created_at, push_sent_at, opened_at, dedupe_key
from notifications
where user_id = 'YOUR_USER_ID'
order by created_at desc
limit 30;
```

If rows are here but `push_sent_at` is null, the inbox insert worked but the
push send didn't. See the next query.

### 4. Why did the send fail?

```sql
select created_at, status, status_code, error, subscription_id
from push_delivery_attempts
where user_id = 'YOUR_USER_ID'
order by created_at desc
limit 30;
```

`status = 'gone'` (410/404 for VAPID, DeviceNotRegistered for Expo) means the
device unsubscribed or the app was uninstalled. `status = 'failed'` with a
5xx or network error means the outbox will retry. `VAPID keys are not
configured` in the `error` column means the edge function secrets are missing.

### 5. Retry queue

```sql
select id, subscription_id, attempts, next_attempt_at, last_error
from push_outbox
where user_id = 'YOUR_USER_ID'
order by created_at desc
limit 20;
```

### 6. Cron runs

```sql
select jobid, jobname, schedule, active
from cron.job
where jobname like 'daily-%' or jobname like 'weekly-%';

select jobid, runid, status, return_message, start_time, end_time
from cron.job_run_details
where jobid in (
  select jobid from cron.job where jobname like 'daily-%'
)
order by start_time desc
limit 50;
```

Look for recent failures with 401/403 (Cron secret mismatch) or 404
(function not deployed).

## Re-engagement specifically

`daily-reengagement-nudge` skips a user when any of these are true:

- `notification_prefs.re_engagement = false` or `notification_prefs.tips = false`
- No active row in `push_subscriptions` or `expo_push_tokens`
- `last_active_at` is within 3 days (`MIN_DAYS_AWAY`) or older than 60 days (`MAX_DAYS_AWAY`)
- `engagement_stats.last_reengagement_at` is within 6 days (`COOLDOWN_DAYS`)
- Quiet hours or "stressed mood" gate active from `notifyUser()`
- `engagement_stats.nudge_dismisses / nudge_opens > 0.5` after 4+ interactions
- Push rate limit of 20/user/hour hit

To force a test nudge for yourself:

```sql
update profiles
  set last_active_at = now() - interval '10 days',
      engagement_stats = engagement_stats - 'last_reengagement_at'
  where id = 'YOUR_USER_ID';
```

Then invoke the function manually:

```bash
curl -X POST 'https://<project>.supabase.co/functions/v1/reengagement-nudge' \
  -H "Authorization: Bearer $SUPABASE_ANON_KEY" \
  -H "X-Cron-Secret: $CRON_SECRET" \
  -H "Content-Type: application/json" \
  -d '{}'
```
