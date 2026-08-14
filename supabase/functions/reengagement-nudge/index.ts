import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import type { Database } from '../_shared/database.types.ts'
import { notifyUser } from '../_shared/notify.ts'
import { corsHeaders } from '../_shared/cors.ts'
import { mapLimit } from '../_shared/concurrency.ts'
import { normalizeNotificationPrefs } from '../_shared/notifyPrefs.ts'
import { normalizeEngagementStats } from '../_shared/engagement.ts'
import {
  daysSinceUtc,
  MIN_DAYS_AWAY,
  pickReengagementCopy,
  reengagementSkipReason,
} from '../_shared/reengagementGating.ts'
import { clockInTimezone } from '../_shared/timezoneClock.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const CRON_SECRET = Deno.env.get('CRON_SECRET')!

/**
 * Daily re-engagement sweep.
 *
 * Selects profiles with push opted in whose last_active_at is at least
 * MIN_DAYS_AWAY old, then gates on per-user prefs, cooldown, and active push
 * subscription. notifyUser still enforces quiet hours and rate limits at send
 * time; we short-circuit obvious skips first to keep the fan-out cheap.
 */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders })

  if (req.headers.get('X-Cron-Secret') !== CRON_SECRET) {
    return jsonResponse({ error: 'Forbidden' }, 403)
  }

  const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)

  try {
    const now = new Date()
    const cutoff = new Date(now.getTime() - MIN_DAYS_AWAY * 86_400_000).toISOString()

    const { data: profiles, error } = await supabase
      .from('profiles')
      .select(
        'id, notification_opt_in, notification_prefs, engagement_stats, ai_personality, timezone, last_active_at',
      )
      .eq('notification_opt_in', true)
      .not('last_active_at', 'is', null)
      .lt('last_active_at', cutoff)

    if (error) throw error

    const results = await mapLimit(profiles ?? [], 8, async (profile) => {
      try {
        return await sendReengagementNudge(supabase, profile, now)
      } catch (err) {
        console.error(
          `Re-engagement failed for ${profile.id}:`,
          err instanceof Error ? err.message : String(err),
        )
        return { userId: profile.id, error: 'failed' }
      }
    })

    return jsonResponse({ processed: results.length, results })
  } catch (error) {
    console.error(error)
    return jsonResponse({ error: error instanceof Error ? error.message : 'Unknown error' }, 500)
  }
})

interface Profile {
  id: string
  notification_prefs: unknown
  engagement_stats: unknown
  ai_personality: string | null
  timezone: string | null
  last_active_at: string | null
}

async function sendReengagementNudge(
  supabase: SupabaseClient<Database>,
  profile: Profile,
  now: Date,
) {
  const prefs = normalizeNotificationPrefs(profile.notification_prefs)
  const engagement = normalizeEngagementStats(profile.engagement_stats)
  const daysSinceActive = daysSinceUtc(profile.last_active_at, now)

  const { count } = await supabase
    .from('push_subscriptions')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', profile.id)
    .is('disabled_at', null)

  const lastReengagementAt =
    typeof (engagement as unknown as Record<string, unknown>).last_reengagement_at === 'string'
      ? ((engagement as unknown as Record<string, unknown>).last_reengagement_at as string)
      : null

  const skip = reengagementSkipReason({
    daysSinceActive,
    lastReengagementAt,
    reengagementEnabled: prefs.re_engagement,
    tipsEnabled: prefs.tips,
    hasPushSubscription: (count ?? 0) > 0,
    now,
  })

  if (skip) return { userId: profile.id, skipped: skip }

  const local = clockInTimezone(profile.timezone, now)
  const copy = pickReengagementCopy(daysSinceActive ?? MIN_DAYS_AWAY, profile.ai_personality, local.dayOfWeek)

  // One nudge per rolling week keeps the inbox tidy even if the cron ever
  // ran twice on the same day (dedupe key wins over cooldown when both apply).
  const weekKey = weekKeyFor(now)

  const result = await notifyUser(supabase, {
    userId: profile.id,
    kind: 'tip',
    title: copy.title,
    body: copy.body,
    href: '/',
    dedupeKey: `reengagement:${profile.id}:${weekKey}`,
    payload: {
      reason: 'reengagement',
      days_since_active: daysSinceActive,
    },
  })

  if (result.inserted) {
    await supabase
      .from('profiles')
      .update({
        engagement_stats: {
          ...engagement,
          last_reengagement_at: now.toISOString(),
        },
      })
      .eq('id', profile.id)
  }

  return {
    userId: profile.id,
    inserted: result.inserted,
    pushed: result.pushed,
    daysSinceActive,
    skippedReason: result.skippedReason ?? null,
  }
}

/** ISO year+week (e.g. "2026-W33") so cooldown + dedupe agree at week boundaries. */
function weekKeyFor(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7)
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
