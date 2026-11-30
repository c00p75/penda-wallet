import { supabase } from '@/src/lib/supabase';
import type { Profile, ProfileInput } from '@/src/api/types';
import { DEFAULT_NOTIFICATION_PREFS, normalizeNotificationPrefs } from '@/src/lib/notificationPrefs';
import { DEFAULT_COMPANION_PREFS, normalizeCompanionPrefs } from '@/src/lib/companionPrefs';
import { DEFAULT_AI_CONSENT, normalizeAiConsent, normalizeAiTrust, normalizeLifeEvent } from '@/src/lib/profileMeta';

function normalizeProfile(row: Record<string, unknown>): Profile {
  return {
    ...(row as unknown as Profile),
    notification_prefs: normalizeNotificationPrefs(row.notification_prefs ?? DEFAULT_NOTIFICATION_PREFS),
    companion_prefs: normalizeCompanionPrefs(row.companion_prefs ?? DEFAULT_COMPANION_PREFS),
    timezone: typeof row.timezone === 'string' ? row.timezone : null,
    ai_consent: normalizeAiConsent(row.ai_consent ?? DEFAULT_AI_CONSENT),
    ai_trust: normalizeAiTrust(row.ai_trust),
    blind_budgeting: Boolean(row.blind_budgeting),
    tax_reserve_pct: Number(row.tax_reserve_pct ?? 0),
    round_up_enabled: Boolean(row.round_up_enabled),
    pay_yourself_first_pct: Number(row.pay_yourself_first_pct ?? 0),
    habits_goal_id: (row.habits_goal_id as string | null) ?? null,
    life_event: normalizeLifeEvent(row.life_event),
    scheduled_deletion_at: typeof row.scheduled_deletion_at === 'string' ? row.scheduled_deletion_at : null,
    onboarding_completed_at:
      typeof row.onboarding_completed_at === 'string' ? row.onboarding_completed_at : null,
    mode: (row.mode as Profile['mode']) || 'individual',
  };
}

export async function fetchProfile(userId: string): Promise<Profile> {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).single();
  if (error) throw error;
  return normalizeProfile(data as Record<string, unknown>);
}

export async function updateProfile(userId: string, input: ProfileInput): Promise<Profile> {
  const { data, error } = await supabase
    .from('profiles')
    .update(input)
    .eq('id', userId)
    .select('*')
    .single();

  if (error) throw error;
  return normalizeProfile(data as Record<string, unknown>);
}

/**
 * Update the server-side last_active_at so the re-engagement cron leaves the
 * user alone while they're using the app. The RPC self-throttles to a
 * 15-minute interval, so it's safe to call on every foreground return.
 */
export async function bumpLastActive(): Promise<void> {
  const { error } = await supabase.rpc('bump_last_active');
  if (error) throw error;
}

export async function bumpEngagement(
  userId: string,
  field: 'nudge_opens' | 'nudge_dismisses',
): Promise<void> {
  const { data } = await supabase
    .from('profiles')
    .select('engagement_stats')
    .eq('id', userId)
    .maybeSingle();

  const stats = (data?.engagement_stats ?? {}) as Record<string, unknown>;
  const next = {
    nudge_opens: Number(stats.nudge_opens) || 0,
    nudge_dismisses: Number(stats.nudge_dismisses) || 0,
    opens_7d: Number(stats.opens_7d) || 0,
    last_ritual_at: stats.last_ritual_at ?? null,
    last_reengagement_at: stats.last_reengagement_at ?? null,
  };
  next[field] += 1;
  if (field === 'nudge_opens') next.opens_7d += 1;

  await supabase.from('profiles').update({ engagement_stats: next }).eq('id', userId);
}
