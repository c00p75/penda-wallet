/** Mirrors apps/web/src/features/notifications/prefs.ts */

export type NotificationKind = 'tip' | 'reminder' | 'insight' | 'update' | 'alert' | 'invite';

export type NotificationPrefs = {
  reminders: boolean;
  tips: boolean;
  insights: boolean;
  alerts: boolean;
  updates: boolean;
  morning_minute: boolean;
  annual_recap: boolean;
  re_engagement: boolean;
};

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  reminders: true,
  tips: true,
  insights: true,
  alerts: true,
  updates: true,
  morning_minute: true,
  annual_recap: true,
  re_engagement: true,
};

export function normalizeNotificationPrefs(raw: unknown): NotificationPrefs {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    reminders: obj.reminders !== false,
    tips: obj.tips !== false,
    insights: obj.insights !== false,
    alerts: obj.alerts !== false,
    updates: obj.updates !== false,
    morning_minute: obj.morning_minute !== false,
    annual_recap: obj.annual_recap !== false,
    re_engagement: obj.re_engagement !== false,
  };
}

export function groupNotificationsByDay<T extends { created_at: string }>(
  items: T[],
  now = new Date(),
): { label: string; items: T[] }[] {
  const today = localDateStr(now);
  const yesterday = localDateStr(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));

  const buckets: Record<'Today' | 'Yesterday' | 'Earlier', T[]> = {
    Today: [],
    Yesterday: [],
    Earlier: [],
  };

  for (const item of items) {
    const day = item.created_at.slice(0, 10);
    if (day === today) buckets.Today.push(item);
    else if (day === yesterday) buckets.Yesterday.push(item);
    else buckets.Earlier.push(item);
  }

  return (['Today', 'Yesterday', 'Earlier'] as const)
    .filter((label) => buckets[label].length > 0)
    .map((label) => ({ label, items: buckets[label] }));
}

function localDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
