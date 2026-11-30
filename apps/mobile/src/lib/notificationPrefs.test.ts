import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NOTIFICATION_PREFS,
  groupNotificationsByDay,
  normalizeNotificationPrefs,
} from './notificationPrefs';

describe('normalizeNotificationPrefs', () => {
  it('defaults missing keys to true', () => {
    expect(normalizeNotificationPrefs(null)).toEqual(DEFAULT_NOTIFICATION_PREFS);
    expect(normalizeNotificationPrefs({ reminders: false })).toMatchObject({
      reminders: false,
      re_engagement: true,
    });
  });
});

describe('groupNotificationsByDay', () => {
  it('buckets into Today, Yesterday, Earlier', () => {
    const now = new Date(2026, 6, 18, 12);
    const groups = groupNotificationsByDay(
      [
        { id: '1', created_at: '2026-07-18T08:00:00.000Z' },
        { id: '2', created_at: '2026-07-17T08:00:00.000Z' },
        { id: '3', created_at: '2026-07-01T08:00:00.000Z' },
      ],
      now,
    );
    expect(groups.map((g) => g.label)).toEqual(['Today', 'Yesterday', 'Earlier']);
  });
});
