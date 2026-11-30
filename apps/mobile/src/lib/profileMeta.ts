/** Profile pickers mirrored from the web settings page. */

export type ProfileMode = 'individual' | 'family' | 'couple' | 'business';

export const PROFILE_MODES: { value: ProfileMode; label: string; description: string }[] = [
  { value: 'individual', label: 'Individual', description: 'Just me and my money.' },
  { value: 'couple', label: 'Couple', description: 'Shared plan, fair share, room for private envelopes.' },
  { value: 'family', label: 'Family', description: 'Shared priorities and a household budget.' },
  { value: 'business', label: 'Business', description: 'Side-hustle lite, revenue, expenses, runway.' },
];

export type LifeEventKind = 'travel' | 'job_change' | 'newborn' | 'wedding' | 'other';

export interface LifeEvent {
  kind: LifeEventKind;
  label: string;
  starts_on: string;
  ends_on: string | null;
}

export const LIFE_EVENT_OPTIONS: { value: LifeEventKind; label: string; hint: string }[] = [
  { value: 'travel', label: 'Travel', hint: 'Looser fun envelope, tighter home fixed costs.' },
  { value: 'job_change', label: 'Job change', hint: 'Buffer-first; pause aggressive goals briefly.' },
  { value: 'newborn', label: 'Newborn', hint: 'Protect essentials; soft-pedal lifestyle spend.' },
  { value: 'wedding', label: 'Wedding', hint: 'Goal-heavy window; track one celebration envelope.' },
  { value: 'other', label: 'Other life moment', hint: 'Temporary coaching tone shift.' },
];

export function normalizeLifeEvent(raw: unknown): LifeEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const kind = o.kind;
  if (
    kind !== 'travel' &&
    kind !== 'job_change' &&
    kind !== 'newborn' &&
    kind !== 'wedding' &&
    kind !== 'other'
  ) {
    return null;
  }
  if (typeof o.label !== 'string' || typeof o.starts_on !== 'string') return null;
  return {
    kind,
    label: o.label,
    starts_on: o.starts_on,
    ends_on: typeof o.ends_on === 'string' ? o.ends_on : null,
  };
}

export type AiPersonality =
  | 'balanced_coach'
  | 'angry_mom'
  | 'wise_mentor'
  | 'chill_friend'
  | 'drill_sergeant'
  | 'funny_comedian'
  | 'gen_z'
  | 'hustler'
  | 'gogo'
  | 'analyst';

export type ActiveAiPersonality =
  | 'balanced_coach'
  | 'angry_mom'
  | 'drill_sergeant'
  | 'funny_comedian'
  | 'hustler'
  | 'analyst';

const LEGACY_PERSONALITY_FALLBACKS: Partial<Record<AiPersonality, ActiveAiPersonality>> = {
  wise_mentor: 'analyst',
  chill_friend: 'balanced_coach',
  gen_z: 'funny_comedian',
  gogo: 'angry_mom',
};

export function resolveAiPersonality(
  value: AiPersonality | string | null | undefined,
): ActiveAiPersonality {
  const raw = (value ?? 'balanced_coach') as AiPersonality;
  const mapped = LEGACY_PERSONALITY_FALLBACKS[raw] ?? raw;
  if (
    mapped === 'balanced_coach' ||
    mapped === 'angry_mom' ||
    mapped === 'drill_sergeant' ||
    mapped === 'funny_comedian' ||
    mapped === 'hustler' ||
    mapped === 'analyst'
  ) {
    return mapped;
  }
  return 'balanced_coach';
}

export interface PersonalityMeta {
  value: ActiveAiPersonality;
  name: string;
  label: string;
  description: string;
  preview: string;
  accent: string;
}

export const PERSONALITIES: PersonalityMeta[] = [
  {
    value: 'hustler',
    name: 'Musa',
    label: 'The hustler',
    description: 'Growth mindset, earn more, not just spend less.',
    preview: 'K600 left is fine. Real question: what’s bringing more in? What did you sell this week?',
    accent: '#3DBFA0',
  },
  {
    value: 'balanced_coach',
    name: 'Amara',
    label: 'Balanced coach',
    description: 'Warm, encouraging, and balanced.',
    preview: "You're K600 ahead of last month. Steady wins like this add up.",
    accent: '#5B4FE8',
  },
  {
    value: 'analyst',
    name: 'Alex',
    label: 'The analyst',
    description: 'Just the numbers, precise, no fluff.',
    preview: 'K600 remaining, 5 days to payday: K120/day. Current average: K185/day. Overshoot risk ~K325.',
    accent: '#6B6D8A',
  },
  {
    value: 'angry_mom',
    name: 'Mama Rose',
    label: 'Angry mom',
    description: 'Exasperated but loving, tired of the takeout.',
    preview: 'Takeout again? Ay. There’s rice at home, you know.',
    accent: '#E85B7A',
  },
  {
    value: 'drill_sergeant',
    name: 'Sarge',
    label: 'Drill sergeant',
    description: 'Blunt, no-nonsense discipline.',
    preview: 'K600 left. That’s the line. Do not cross it. Move.',
    accent: '#4A6FA5',
  },
  {
    value: 'funny_comedian',
    name: 'Bobo',
    label: 'Funny comedian',
    description: 'Cracks jokes, still gets the point across.',
    preview: 'K600 left and payday’s Friday? That’s not a budget, that’s a hostage situation. We’ll make it.',
    accent: '#F5A962',
  },
];

export interface AiConsent {
  auto_log_sms: boolean;
  act_without_confirm: boolean;
  parse_clipboard: boolean;
  unprompted_coaching: boolean;
}

export const DEFAULT_AI_CONSENT: AiConsent = {
  auto_log_sms: true,
  act_without_confirm: false,
  parse_clipboard: true,
  unprompted_coaching: true,
};

export function normalizeAiConsent(raw: unknown): AiConsent {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    auto_log_sms: o.auto_log_sms !== false,
    act_without_confirm: o.act_without_confirm === true,
    parse_clipboard: o.parse_clipboard !== false,
    unprompted_coaching: o.unprompted_coaching !== false,
  };
}

export interface AiTrust {
  confirmed_ok: number;
  confirmed_undone: number;
  auto_loose: boolean;
}

export function normalizeAiTrust(raw: unknown): AiTrust {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    confirmed_ok: Math.max(0, Number(o.confirmed_ok) || 0),
    confirmed_undone: Math.max(0, Number(o.confirmed_undone) || 0),
    auto_loose: o.auto_loose === true,
  };
}

export function detectDeviceTimezone(): string | null {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz?.trim() || null;
  } catch {
    return null;
  }
}
