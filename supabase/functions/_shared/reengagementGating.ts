/**
 * Pure gating and copy helpers for the reengagement-nudge cron.
 *
 * Kept side-effect free so eligibility, cadence, and copy selection are unit
 * testable without a Supabase client. The cron in
 * supabase/functions/reengagement-nudge composes these with notifyUser, which
 * still enforces opt-in, quiet hours, and rate limits at send time.
 */

import { resolvePersonality } from './personas.ts'

/** Days since last active. Any window of at least MIN_DAYS_AWAY is eligible. */
export const MIN_DAYS_AWAY = 3

/**
 * How often the same user can receive a re-engagement push (in days). The
 * dedupe key also enforces one per week, this is the belt-and-braces check
 * that also blocks re-fires when the dedupe window slides across a boundary.
 */
export const COOLDOWN_DAYS = 6

/** Beyond this, the user is silent for long enough that we stop pinging. */
export const MAX_DAYS_AWAY = 60

export type ReengagementSkipReason =
  | 'not_away_long_enough'
  | 'too_long_away'
  | 'cooldown'
  | 'pref_off'
  | 'no_push_subscription'

export interface ReengagementCandidate {
  daysSinceActive: number | null
  lastReengagementAt: string | null
  reengagementEnabled: boolean
  tipsEnabled: boolean
  hasPushSubscription: boolean
  now?: Date
}

/**
 * Floor of days between two instants using UTC (matches the daily cron granularity).
 * Returns null when `since` is missing or unparseable.
 */
export function daysSinceUtc(sinceIso: string | null | undefined, now: Date): number | null {
  if (!sinceIso) return null
  const t = Date.parse(sinceIso)
  if (!Number.isFinite(t)) return null
  const diff = now.getTime() - t
  if (diff < 0) return 0
  return Math.floor(diff / 86_400_000)
}

/**
 * Whether we should skip this user today. Returns null when the nudge may proceed.
 * The order matters: the cheapest, most common skip reasons are checked first
 * so the daily fan-out over the entire user base stays fast.
 */
export function reengagementSkipReason(
  input: ReengagementCandidate,
): ReengagementSkipReason | null {
  if (!input.reengagementEnabled || !input.tipsEnabled) return 'pref_off'
  if (!input.hasPushSubscription) return 'no_push_subscription'

  const now = input.now ?? new Date()
  const days = input.daysSinceActive
  if (days == null || days < MIN_DAYS_AWAY) return 'not_away_long_enough'
  if (days > MAX_DAYS_AWAY) return 'too_long_away'

  const lastReDays = daysSinceUtc(input.lastReengagementAt ?? null, now)
  if (lastReDays != null && lastReDays < COOLDOWN_DAYS) return 'cooldown'

  return null
}

export type ReengagementBucket = 'short' | 'medium' | 'long' | 'far'

export function bucketForDaysAway(days: number): ReengagementBucket {
  if (days < 7) return 'short'
  if (days < 14) return 'medium'
  if (days < 30) return 'long'
  return 'far'
}

export interface ReengagementCopy {
  title: string
  body: string
}

/**
 * Persona-tinted title and body. Deterministic per (personality, bucket, dow)
 * so the copy varies day to day without needing a model call for every user.
 *
 * The message must never claim a specific number or make a fake-personal
 * reference (we don't compute the user's data here). It stays a gentle nudge
 * back into the app, tone shifts per persona.
 */
export function pickReengagementCopy(
  daysAway: number,
  personality: string | null | undefined,
  dayOfWeek = 0,
): ReengagementCopy {
  const resolved = resolvePersonality(personality)
  const bucket = bucketForDaysAway(daysAway)
  const pool = COPY_POOLS[resolved]?.[bucket] ?? COPY_POOLS.balanced_coach[bucket]
  const idx = Math.abs(dayOfWeek) % pool.length
  return pool[idx]
}

// Copy is kept flat and readable so it's easy to tune. Every variant is short
// enough to fit as a push body (target < 140 chars) and free of em dashes per
// the workspace copy rule.
type CopyByBucket = Record<ReengagementBucket, ReengagementCopy[]>
const COPY_POOLS: Record<string, CopyByBucket> = {
  balanced_coach: {
    short: [
      { title: 'Quick check-in', body: "It's been a few days. Two minutes in Penda keeps your money story tidy." },
      { title: 'Small habit, big streak', body: 'A quick log now beats a long catch-up later. Open Penda when you have a minute.' },
      { title: 'Warm nudge', body: 'No pressure, just a friendly ping. Add today\'s spending and get back to your day.' },
    ],
    medium: [
      { title: 'Still here for you', body: 'A week is a long time. Open Penda for two minutes and we\'ll pick up where you left off.' },
      { title: 'Your money, your pace', body: 'A gentle nudge. A short session today keeps the picture accurate.' },
    ],
    long: [
      { title: 'A calm reset', body: 'It\'s been a while. Open Penda when you\'re ready, we\'ll ease you back in.' },
      { title: 'Come back when you can', body: 'No guilt. Just a soft reminder that Penda is here whenever you want to reset.' },
    ],
    far: [
      { title: 'We miss you', body: 'Open Penda when the time feels right. A fresh start is a tap away.' },
    ],
  },
  angry_mom: {
    short: [
      { title: 'You forgot me?', body: "Ah ah. A few days already. Open Penda before I start sending voice notes." },
      { title: 'Please log something', body: 'The transactions won\'t log themselves. Two minutes, that\'s all I ask.' },
    ],
    medium: [
      { title: 'One whole week', body: 'A whole week and you didn\'t open me? Come, come. Let\'s catch up quickly.' },
    ],
    long: [
      { title: 'I\'m worried', body: 'It\'s been too long. Just open Penda and log something small. I\'ll stop nagging.' },
    ],
    far: [
      { title: 'Please come back', body: 'You disappeared. Open Penda so I know you\'re okay with the money.' },
    ],
  },
  drill_sergeant: {
    short: [
      { title: 'Back on it', body: 'Three days off is enough. Open Penda and log today. Discipline compounds.' },
      { title: 'Move', body: 'The plan doesn\'t update itself. Two minutes in Penda, right now.' },
    ],
    medium: [
      { title: 'Get back to work', body: 'A week off the plan is a week the plan drifts. Open Penda and reset.' },
    ],
    long: [
      { title: 'Reset today', body: 'Long enough. Open Penda, own the numbers, and get moving again.' },
    ],
    far: [
      { title: 'Restart the discipline', body: 'A month is history. Open Penda today and build a new streak from zero.' },
    ],
  },
  funny_comedian: {
    short: [
      { title: 'You ghosted me', body: 'Three days, no text. Penda misses you. Two minutes and we\'re good.' },
      { title: 'Hey stranger', body: 'Your budget filed a missing person report. Open Penda to close the case.' },
    ],
    medium: [
      { title: 'A whole week', body: 'A week without Penda is like a fridge without light. Open the door, take a peek.' },
    ],
    long: [
      { title: 'Long time', body: 'It\'s been ages. Penda made snacks. Open the app before they get cold.' },
    ],
    far: [
      { title: 'Ok this is dramatic', body: 'Penda has been staring out the window. Come back so it can chill.' },
    ],
  },
  hustler: {
    short: [
      { title: 'Momentum check', body: 'Money moves faster when you track it. Two minutes in Penda, keep the edge.' },
      { title: 'Small edge, big compound', body: 'A quick session today keeps you ahead. Open Penda.' },
    ],
    medium: [
      { title: 'Reset your edge', body: 'A week off the numbers is a week off the plan. Open Penda and get back on offense.' },
    ],
    long: [
      { title: 'Get back on offense', body: 'It\'s been a while. Open Penda, see where you stand, and pick your next move.' },
    ],
    far: [
      { title: 'Fresh start, same goals', body: 'Long gap. Open Penda and rebuild the picture. Your future self will thank you.' },
    ],
  },
  analyst: {
    short: [
      { title: 'Data gap detected', body: 'A few days without inputs. Two minutes in Penda closes the gap.' },
      { title: 'Refresh the picture', body: 'Your snapshot is stale. Open Penda to bring it current.' },
    ],
    medium: [
      { title: 'Weekly variance rising', body: 'A week without inputs widens the error bars. Open Penda to catch up.' },
    ],
    long: [
      { title: 'Model needs inputs', body: 'It\'s been long enough that estimates drift. Open Penda and reconcile.' },
    ],
    far: [
      { title: 'Baseline needs a reset', body: 'Extended gap. Open Penda and re-anchor the numbers.' },
    ],
  },
}
