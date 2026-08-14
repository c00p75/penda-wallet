import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  bucketForDaysAway,
  COOLDOWN_DAYS,
  daysSinceUtc,
  MAX_DAYS_AWAY,
  MIN_DAYS_AWAY,
  pickReengagementCopy,
  reengagementSkipReason,
} from './reengagementGating.ts'

const NOW = new Date('2026-08-14T10:00:00Z')

Deno.test('daysSinceUtc floors calendar diff and clamps negatives', () => {
  assertEquals(daysSinceUtc('2026-08-11T10:00:00Z', NOW), 3)
  assertEquals(daysSinceUtc('2026-08-11T23:00:00Z', NOW), 2)
  assertEquals(daysSinceUtc('2026-08-15T10:00:00Z', NOW), 0)
  assertEquals(daysSinceUtc(null, NOW), null)
  assertEquals(daysSinceUtc('not-a-date', NOW), null)
})

Deno.test('reengagementSkipReason rejects when prefs off', () => {
  assertEquals(
    reengagementSkipReason({
      daysSinceActive: 10,
      lastReengagementAt: null,
      reengagementEnabled: false,
      tipsEnabled: true,
      hasPushSubscription: true,
      now: NOW,
    }),
    'pref_off',
  )

  assertEquals(
    reengagementSkipReason({
      daysSinceActive: 10,
      lastReengagementAt: null,
      reengagementEnabled: true,
      tipsEnabled: false,
      hasPushSubscription: true,
      now: NOW,
    }),
    'pref_off',
  )
})

Deno.test('reengagementSkipReason requires an active push subscription', () => {
  assertEquals(
    reengagementSkipReason({
      daysSinceActive: 10,
      lastReengagementAt: null,
      reengagementEnabled: true,
      tipsEnabled: true,
      hasPushSubscription: false,
      now: NOW,
    }),
    'no_push_subscription',
  )
})

Deno.test('reengagementSkipReason skips users still active enough', () => {
  for (const days of [null, 0, 1, 2]) {
    assertEquals(
      reengagementSkipReason({
        daysSinceActive: days,
        lastReengagementAt: null,
        reengagementEnabled: true,
        tipsEnabled: true,
        hasPushSubscription: true,
        now: NOW,
      }),
      'not_away_long_enough',
      `days=${days}`,
    )
  }
})

Deno.test('reengagementSkipReason honours upper bound so we do not chase forever', () => {
  assertEquals(
    reengagementSkipReason({
      daysSinceActive: MAX_DAYS_AWAY + 1,
      lastReengagementAt: null,
      reengagementEnabled: true,
      tipsEnabled: true,
      hasPushSubscription: true,
      now: NOW,
    }),
    'too_long_away',
  )
})

Deno.test('reengagementSkipReason enforces cooldown between nudges', () => {
  const recent = new Date(NOW.getTime() - (COOLDOWN_DAYS - 1) * 86_400_000).toISOString()
  assertEquals(
    reengagementSkipReason({
      daysSinceActive: 12,
      lastReengagementAt: recent,
      reengagementEnabled: true,
      tipsEnabled: true,
      hasPushSubscription: true,
      now: NOW,
    }),
    'cooldown',
  )

  const old = new Date(NOW.getTime() - (COOLDOWN_DAYS + 2) * 86_400_000).toISOString()
  assertEquals(
    reengagementSkipReason({
      daysSinceActive: 12,
      lastReengagementAt: old,
      reengagementEnabled: true,
      tipsEnabled: true,
      hasPushSubscription: true,
      now: NOW,
    }),
    null,
  )
})

Deno.test('reengagementSkipReason returns null at the eligibility floor', () => {
  assertEquals(
    reengagementSkipReason({
      daysSinceActive: MIN_DAYS_AWAY,
      lastReengagementAt: null,
      reengagementEnabled: true,
      tipsEnabled: true,
      hasPushSubscription: true,
      now: NOW,
    }),
    null,
  )
})

Deno.test('bucketForDaysAway boundaries', () => {
  assertEquals(bucketForDaysAway(3), 'short')
  assertEquals(bucketForDaysAway(6), 'short')
  assertEquals(bucketForDaysAway(7), 'medium')
  assertEquals(bucketForDaysAway(13), 'medium')
  assertEquals(bucketForDaysAway(14), 'long')
  assertEquals(bucketForDaysAway(29), 'long')
  assertEquals(bucketForDaysAway(30), 'far')
  assertEquals(bucketForDaysAway(120), 'far')
})

Deno.test('pickReengagementCopy is persona aware and never uses em dash', () => {
  const dashPattern = /\u2014/
  for (const persona of [
    'balanced_coach',
    'angry_mom',
    'drill_sergeant',
    'funny_comedian',
    'hustler',
    'analyst',
    'unknown_legacy',
    null,
  ]) {
    for (const days of [3, 7, 14, 30, 90]) {
      const copy = pickReengagementCopy(days, persona, 3)
      assert(copy.title.length > 0, 'title must not be empty')
      assert(copy.body.length > 0, 'body must not be empty')
      assert(copy.body.length <= 200, 'body must fit in a push')
      assert(!dashPattern.test(copy.title), `no em dash in title for ${persona} @ ${days}`)
      assert(!dashPattern.test(copy.body), `no em dash in body for ${persona} @ ${days}`)
    }
  }
})

Deno.test('pickReengagementCopy varies with day of week', () => {
  const seen = new Set<string>()
  for (let dow = 0; dow < 7; dow++) {
    const copy = pickReengagementCopy(3, 'balanced_coach', dow)
    seen.add(copy.body)
  }
  // Balanced coach short pool has three variants, we should see them rotate.
  assert(seen.size > 1, 'copy should rotate across the week')
})
