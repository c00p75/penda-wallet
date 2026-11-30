import { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Text, Button, Input, Screen, LoadingView, Card } from '@/src/components/ui';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { colors, radius, spacing } from '@/src/lib/theme';
import { supabase } from '@/src/lib/supabase';
import { fetchWallets } from '@/src/api/wallets';
import { fetchProfile, updateProfile } from '@/src/api/profile';
import { fetchSavingsGoals } from '@/src/api/goals';
import { deleteAccount } from '@/src/api/account';
import { useAuthStore } from '@/src/store/authStore';
import { useWalletStore } from '@/src/store/walletStore';
import { useLockStore } from '@/src/store/lockStore';
import { useSmsStore } from '@/src/store/smsStore';
import { usePushStore } from '@/src/store/pushStore';
import { registerForExpoPush, unregisterExpoPush } from '@/src/lib/pushRegistration';
import {
  DEFAULT_NOTIFICATION_PREFS,
  type NotificationPrefs,
} from '@/src/lib/notificationPrefs';
import { DEFAULT_COMPANION_PREFS, type CompanionPrefs } from '@/src/lib/companionPrefs';
import {
  DEFAULT_AI_CONSENT,
  LIFE_EVENT_OPTIONS,
  PERSONALITIES,
  PROFILE_MODES,
  detectDeviceTimezone,
  resolveAiPersonality,
  type ActiveAiPersonality,
  type AiConsent,
  type LifeEventKind,
  type ProfileMode,
} from '@/src/lib/profileMeta';
import { localDateStr } from '@/src/lib/dates';

const TABS = ['you', 'habits', 'ai', 'more'] as const;
type Tab = (typeof TABS)[number];

const MORE_LINKS = [
  { href: '/notifications', label: 'Notifications', icon: 'notifications-outline' as const },
  { href: '/invites', label: 'Invites', icon: 'mail-outline' as const },
  { href: '/radar', label: 'Money radar', icon: 'navigate-outline' as const },
  { href: '/calculator', label: 'Calculator', icon: 'calculator-outline' as const },
  { href: '/cashflow', label: 'Cashflow', icon: 'trending-up-outline' as const },
  { href: '/journal', label: 'Journal', icon: 'book-outline' as const },
  { href: '/simulator', label: 'Simulator', icon: 'flask-outline' as const },
  { href: '/business', label: 'Business', icon: 'briefcase-outline' as const },
  { href: '/family', label: 'Family', icon: 'people-outline' as const },
  { href: '/challenges', label: 'Challenges', icon: 'trophy-outline' as const },
  { href: '/missions', label: 'Missions', icon: 'flag-outline' as const },
  { href: '/settle-up', label: 'Settle up', icon: 'swap-horizontal-outline' as const },
  { href: '/activity', label: 'Activity log', icon: 'list-outline' as const },
  { href: '/ai-actions', label: 'AI actions', icon: 'sparkles-outline' as const },
];

const NOTIFICATION_TOGGLES: { key: keyof NotificationPrefs; label: string; hint?: string }[] = [
  { key: 'reminders', label: 'Bill & debt reminders', hint: 'The day before and the day they’re due.' },
  { key: 'tips', label: 'Tips' },
  { key: 'morning_minute', label: 'Morning money-minute', hint: 'A short daily nudge (needs Tips on).' },
  { key: 're_engagement', label: 'Nudge me if I disappear', hint: 'A gentle push after a few days away. At most once a week (needs Tips on).' },
  { key: 'insights', label: 'Weekly insights' },
  { key: 'annual_recap', label: 'Annual year-in-review' },
  { key: 'alerts', label: 'Budget alerts' },
  { key: 'updates', label: 'Product updates' },
];

const COMPANION_TOGGLES: { key: keyof CompanionPrefs; label: string }[] = [
  { key: 'quiet_enabled', label: 'Quiet hours (evening to morning)' },
  { key: 'quiet_on_sundays', label: 'Quiet on Sundays' },
  { key: 'quiet_when_stressed', label: 'Hush tips when I’m stressed' },
  { key: 'continuity_openers', label: '“Last time…” chat openers' },
  { key: 'pact_follow_up', label: 'Pact & impulse follow-ups' },
  { key: 'payday_companion', label: 'Payday companion' },
  { key: 'weekly_letter', label: 'Weekly letter from my persona' },
  { key: 'family_nudges', label: 'Family / couple household nudges' },
];

export default function SettingsScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const session = useAuthStore((s) => s.session);
  const userId = session?.user.id;
  const activeWalletId = useWalletStore((s) => s.activeWalletId);
  const setActiveWalletId = useWalletStore((s) => s.setActiveWalletId);
  const lockEnabled = useLockStore((s) => s.enabled);
  const disableLock = useLockStore((s) => s.disable);
  const smsEnabled = useSmsStore((s) => s.enabled);
  const setSmsEnabled = useSmsStore((s) => s.setEnabled);
  const pushEnabled = usePushStore((s) => s.enabled);
  const setPushEnabled = usePushStore((s) => s.setEnabled);
  const [tab, setTab] = useState<Tab>('you');

  const { data: wallets = [], isLoading: walletsLoading } = useQuery({
    queryKey: ['wallets', userId],
    queryFn: () => fetchWallets(userId!),
    enabled: !!userId,
  });

  const { data: profile, isLoading: profileLoading } = useQuery({
    queryKey: ['profile', userId],
    queryFn: () => fetchProfile(userId!),
    enabled: !!userId,
  });

  const { data: goals = [] } = useQuery({
    queryKey: ['goals', activeWalletId],
    queryFn: () => fetchSavingsGoals(activeWalletId!),
    enabled: !!activeWalletId,
  });

  const [displayName, setDisplayName] = useState('');
  const [mode, setMode] = useState<ProfileMode>('individual');
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPrefs>(DEFAULT_NOTIFICATION_PREFS);
  const [companionPrefs, setCompanionPrefs] = useState<CompanionPrefs>(DEFAULT_COMPANION_PREFS);
  const [aiConsent, setAiConsent] = useState<AiConsent>(DEFAULT_AI_CONSENT);
  const [personality, setPersonality] = useState<ActiveAiPersonality>('balanced_coach');
  const [blindBudgeting, setBlindBudgeting] = useState(false);
  const [roundUp, setRoundUp] = useState(false);
  const [payYourselfFirst, setPayYourselfFirst] = useState('0');
  const [taxReserve, setTaxReserve] = useState('0');
  const [habitsGoalId, setHabitsGoalId] = useState('');
  const [lifeEventKind, setLifeEventKind] = useState<LifeEventKind | ''>('');
  const [lifeEventLabel, setLifeEventLabel] = useState('');
  const [lifeEventEnds, setLifeEventEnds] = useState('');

  useEffect(() => {
    if (!profile) return;
    setDisplayName(profile.display_name ?? '');
    setMode(profile.mode);
    setNotificationPrefs(profile.notification_prefs);
    setCompanionPrefs(profile.companion_prefs);
    setAiConsent(profile.ai_consent);
    setPersonality(resolveAiPersonality(profile.ai_personality));
    setBlindBudgeting(profile.blind_budgeting);
    setRoundUp(profile.round_up_enabled);
    setPayYourselfFirst(String(profile.pay_yourself_first_pct ?? 0));
    setTaxReserve(String(profile.tax_reserve_pct ?? 0));
    setHabitsGoalId(profile.habits_goal_id ?? '');
    setLifeEventKind(profile.life_event?.kind ?? '');
    setLifeEventLabel(profile.life_event?.label ?? '');
    setLifeEventEnds(profile.life_event?.ends_on ?? '');
  }, [profile]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!userId) throw new Error('Not signed in');
      const pyf = Number(payYourselfFirst);
      const tax = Number(taxReserve);
      if (Number.isNaN(pyf) || pyf < 0 || pyf > 50) {
        throw new Error('Pay-yourself-first must be between 0 and 50%.');
      }
      if (Number.isNaN(tax) || tax < 0 || tax > 50) {
        throw new Error('Tax reserve must be between 0 and 50%.');
      }
      const life_event = lifeEventKind
        ? {
            kind: lifeEventKind,
            label:
              lifeEventLabel.trim() ||
              LIFE_EVENT_OPTIONS.find((o) => o.value === lifeEventKind)?.label ||
              lifeEventKind,
            starts_on: profile?.life_event?.starts_on ?? localDateStr(),
            ends_on: lifeEventEnds.trim() || null,
          }
        : null;
      const trustPatch =
        !aiConsent.act_without_confirm && profile?.ai_trust
          ? { ...profile.ai_trust, auto_loose: false }
          : undefined;
      return updateProfile(userId, {
        display_name: displayName.trim() || null,
        ai_personality: personality,
        mode,
        notification_prefs: notificationPrefs,
        companion_prefs: companionPrefs,
        timezone: detectDeviceTimezone(),
        ai_consent: aiConsent,
        ...(trustPatch ? { ai_trust: trustPatch } : {}),
        blind_budgeting: blindBudgeting,
        round_up_enabled: roundUp,
        pay_yourself_first_pct: pyf,
        tax_reserve_pct: tax,
        habits_goal_id: habitsGoalId || null,
        life_event,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['profile', userId] });
      Alert.alert('Saved', 'Settings updated.');
    },
    onError: (err) => {
      Alert.alert('Could not save', err instanceof Error ? err.message : 'Something went wrong.');
    },
  });

  async function togglePush(on: boolean) {
    if (!userId) return;
    if (on) {
      const result = await registerForExpoPush(userId);
      if (result.ok) {
        setPushEnabled(true);
      } else {
        const message =
          result.reason === 'denied'
            ? 'Notifications are blocked. Enable them for Penda in system settings, then try again.'
            : result.reason === 'no_project_id'
              ? 'Push is not configured for this build yet. Contact support.'
              : result.reason === 'not_supported'
                ? 'Push is only supported on iOS and Android.'
                : (result.message ?? 'Could not register for push.');
        Alert.alert('Push not enabled', message);
      }
    } else {
      try {
        await unregisterExpoPush(userId);
      } catch {
        // Non-fatal.
      }
      setPushEnabled(false);
    }
  }

  async function handleSignOut() {
    Alert.alert('Sign out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          await supabase.auth.signOut();
          setActiveWalletId(null);
          router.replace('/login');
        },
      },
    ]);
  }

  function handleDeleteAccount() {
    Alert.alert(
      'Delete account?',
      'Penda will wait 30 days, then permanently delete your data. You can restore from the web app during that window.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Schedule deletion',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteAccount();
              Alert.alert('Deletion scheduled', 'Your account will be removed after the 30-day grace period.');
              void queryClient.invalidateQueries({ queryKey: ['profile', userId] });
            } catch (err) {
              Alert.alert('Could not delete', err instanceof Error ? err.message : 'Something went wrong.');
            }
          },
        },
      ],
    );
  }

  if (walletsLoading || profileLoading || !profile) return <LoadingView />;

  return (
    <Screen scroll>
      <View style={styles.header}>
        <AnimatedPressable onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </AnimatedPressable>
        <Text variant="h2">Settings</Text>
        <View style={styles.spacer} />
      </View>

      <View style={styles.tabs}>
        {TABS.map((t) => (
          <Pressable key={t} onPress={() => setTab(t)} style={[styles.tab, tab === t && styles.tabActive]}>
            <Text variant="caption" color={tab === t ? colors.iris : colors.textMuted}>
              {t === 'you' ? 'You' : t === 'habits' ? 'Habits' : t === 'ai' ? 'AI' : 'More'}
            </Text>
          </Pressable>
        ))}
      </View>

      {tab === 'you' ? (
        <>
          <Card style={styles.card}>
            <Text variant="h3">Profile</Text>
            <Text variant="caption" color={colors.textMuted}>
              Signed in as {session?.user.email}
            </Text>
            <Text variant="label" color={colors.textSecondary} style={styles.fieldLabel}>
              Display name
            </Text>
            <Input value={displayName} onChangeText={setDisplayName} placeholder="Shown to wallet members" />
          </Card>

          <Card style={styles.card}>
            <Text variant="h3">Mode</Text>
            <Text variant="small" color={colors.textSecondary}>
              Changes the wording and how Penda frames advice.
            </Text>
            <View style={styles.chipRow}>
              {PROFILE_MODES.map((m) => (
                <Pressable
                  key={m.value}
                  onPress={() => setMode(m.value)}
                  style={[styles.chip, mode === m.value && styles.chipActive]}
                >
                  <Text variant="caption" color={mode === m.value ? colors.iris : colors.textSecondary}>
                    {m.label}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text variant="caption" color={colors.textMuted}>
              {PROFILE_MODES.find((m) => m.value === mode)?.description}
            </Text>
          </Card>

          <Card style={styles.card}>
            <Text variant="h3">Life event</Text>
            <Text variant="small" color={colors.textSecondary}>
              Temporarily shifts coaching tone.
            </Text>
            <View style={styles.chipRow}>
              <Pressable
                onPress={() => {
                  setLifeEventKind('');
                  setLifeEventLabel('');
                  setLifeEventEnds('');
                }}
                style={[styles.chip, lifeEventKind === '' && styles.chipActive]}
              >
                <Text variant="caption" color={lifeEventKind === '' ? colors.iris : colors.textSecondary}>
                  None
                </Text>
              </Pressable>
              {LIFE_EVENT_OPTIONS.map((o) => (
                <Pressable
                  key={o.value}
                  onPress={() => {
                    setLifeEventKind(o.value);
                    if (!lifeEventLabel) setLifeEventLabel(o.label);
                  }}
                  style={[styles.chip, lifeEventKind === o.value && styles.chipActive]}
                >
                  <Text variant="caption" color={lifeEventKind === o.value ? colors.iris : colors.textSecondary}>
                    {o.label}
                  </Text>
                </Pressable>
              ))}
            </View>
            {lifeEventKind ? (
              <>
                <Text variant="caption" color={colors.textMuted}>
                  {LIFE_EVENT_OPTIONS.find((o) => o.value === lifeEventKind)?.hint}
                </Text>
                <Input value={lifeEventLabel} onChangeText={setLifeEventLabel} placeholder="e.g. Cape Town trip" />
                <Input
                  value={lifeEventEnds}
                  onChangeText={setLifeEventEnds}
                  placeholder="Ends on (YYYY-MM-DD, optional)"
                />
              </>
            ) : null}
          </Card>

          <Card style={styles.card}>
            <Text variant="h3">Notifications</Text>
            <PrefRow
              label="Push on this device"
              hint={
                pushEnabled === true
                  ? 'On. Bill reminders and tips will show as notifications.'
                  : 'Turn on to get bill reminders and tips.'
              }
              value={pushEnabled === true}
              onValueChange={(on) => void togglePush(on)}
            />
            {NOTIFICATION_TOGGLES.map((row) => (
              <PrefRow
                key={row.key}
                label={row.label}
                hint={row.hint}
                value={notificationPrefs[row.key]}
                onValueChange={(on) => setNotificationPrefs((p) => ({ ...p, [row.key]: on }))}
              />
            ))}
            <Text variant="caption" color={colors.textMuted}>
              Category toggles apply after you save.
            </Text>
          </Card>
        </>
      ) : null}

      {tab === 'habits' ? (
        <Card style={styles.card}>
          <Text variant="h3">Money habits</Text>
          <PrefRow
            label="Blind budgeting"
            hint="Hide exact amounts, show calm auras instead"
            value={blindBudgeting}
            onValueChange={setBlindBudgeting}
          />
          <PrefRow
            label="Round-ups"
            hint="Save spare change to a goal on every expense"
            value={roundUp}
            onValueChange={setRoundUp}
          />
          <Text variant="label" color={colors.textSecondary} style={styles.fieldLabel}>
            Pay yourself first %
          </Text>
          <Input value={payYourselfFirst} onChangeText={setPayYourselfFirst} keyboardType="numeric" />
          <Text variant="label" color={colors.textSecondary} style={styles.fieldLabel}>
            Tax reserve %
          </Text>
          <Input value={taxReserve} onChangeText={setTaxReserve} keyboardType="numeric" />
          <Text variant="label" color={colors.textSecondary} style={styles.fieldLabel}>
            Habits destination goal
          </Text>
          <View style={styles.chipRow}>
            <Pressable
              onPress={() => setHabitsGoalId('')}
              style={[styles.chip, habitsGoalId === '' && styles.chipActive]}
            >
              <Text variant="caption" color={habitsGoalId === '' ? colors.iris : colors.textSecondary}>
                Auto
              </Text>
            </Pressable>
            {goals.map((g) => (
              <Pressable
                key={g.id}
                onPress={() => setHabitsGoalId(g.id)}
                style={[styles.chip, habitsGoalId === g.id && styles.chipActive]}
              >
                <Text variant="caption" color={habitsGoalId === g.id ? colors.iris : colors.textSecondary}>
                  {g.name}
                </Text>
              </Pressable>
            ))}
          </View>
        </Card>
      ) : null}

      {tab === 'ai' ? (
        <>
          <Card style={styles.card}>
            <Text variant="h3">Companion presence</Text>
            <Text variant="small" color={colors.textSecondary}>
              Quiet hours, check-ins, and how often your persona reaches out.
            </Text>
            {COMPANION_TOGGLES.map((row) => (
              <PrefRow
                key={row.key}
                label={row.label}
                value={Boolean(companionPrefs[row.key])}
                onValueChange={(on) => setCompanionPrefs((p) => ({ ...p, [row.key]: on }))}
              />
            ))}
            {companionPrefs.quiet_enabled ? (
              <View style={styles.quietBox}>
                <HourPicker
                  label="Quiet after"
                  value={companionPrefs.quiet_after_hour}
                  onChange={(h) => setCompanionPrefs((p) => ({ ...p, quiet_after_hour: h }))}
                />
                <HourPicker
                  label="Quiet until"
                  value={companionPrefs.quiet_before_hour}
                  onChange={(h) => setCompanionPrefs((p) => ({ ...p, quiet_before_hour: h }))}
                />
                <Text variant="caption" color={colors.textMuted}>
                  Uses your local timezone{profile.timezone ? ` (${profile.timezone})` : ''}. Soft tips hush in this
                  window; reminders and budget alerts still come through.
                </Text>
              </View>
            ) : null}
          </Card>

          <Card style={styles.card}>
            <Text variant="h3">AI consent</Text>
            <PrefRow
              label="Unprompted coaching nudges"
              value={aiConsent.unprompted_coaching}
              onValueChange={(on) => setAiConsent((c) => ({ ...c, unprompted_coaching: on }))}
            />
            <PrefRow
              label="Act without confirming (small edits only)"
              hint="Deletes and large amount changes always ask."
              value={aiConsent.act_without_confirm}
              onValueChange={(on) => setAiConsent((c) => ({ ...c, act_without_confirm: on }))}
            />
          </Card>

          <Card style={styles.card}>
            <Text variant="h3">Who should Penda be?</Text>
            {PERSONALITIES.map((p) => {
              const active = personality === p.value;
              return (
                <Pressable
                  key={p.value}
                  onPress={() => setPersonality(p.value)}
                  style={[styles.persona, active && { borderColor: p.accent, backgroundColor: `${p.accent}14` }]}
                >
                  <Text variant="bodyMedium">{p.name}</Text>
                  <Text variant="caption" color={colors.textMuted}>
                    {p.label}. {p.description}
                  </Text>
                  {active ? (
                    <Text variant="small" color={colors.textSecondary} style={styles.preview}>
                      “{p.preview}”
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </Card>
        </>
      ) : null}

      {tab === 'more' ? (
        <>
          <Text variant="label" color={colors.textMuted} style={styles.sectionLabel}>
            Active money account
          </Text>
          {wallets.map((w) => (
            <Pressable
              key={w.id}
              onPress={() => setActiveWalletId(w.id)}
              style={[styles.walletRow, w.id === activeWalletId && styles.walletRowActive]}
            >
              <View>
                <Text variant="bodyMedium">{w.name}</Text>
                <Text variant="caption" color={colors.textMuted}>
                  {w.base_currency}
                </Text>
              </View>
              {w.id === activeWalletId ? <Ionicons name="checkmark-circle" size={22} color={colors.iris} /> : null}
            </Pressable>
          ))}

          <Text variant="label" color={colors.textMuted} style={styles.sectionLabel}>
            Account
          </Text>
          <AnimatedPressable onPress={() => router.push('/profile')} style={styles.linkRow}>
            <Ionicons name="person-outline" size={20} color={colors.text} />
            <Text variant="bodyMedium">Profile</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} style={styles.chevron} />
          </AnimatedPressable>

          <View style={styles.linkRow}>
            <Ionicons name="lock-closed-outline" size={20} color={colors.text} />
            <View style={{ flex: 1 }}>
              <Text variant="bodyMedium">App lock</Text>
              <Text variant="caption" color={colors.textMuted}>
                {lockEnabled ? 'Balances hidden until unlocked' : 'Off'}
              </Text>
            </View>
            <Switch
              value={lockEnabled}
              onValueChange={(on) => {
                if (on) router.push('/lock-setup');
                else {
                  Alert.alert('Turn off lock?', 'Balances will always be visible.', [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Turn off', style: 'destructive', onPress: () => disableLock() },
                  ]);
                }
              }}
              trackColor={{ true: colors.irisSoft, false: colors.surfaceMuted }}
              thumbColor={lockEnabled ? colors.iris : colors.textMuted}
            />
          </View>

          {Platform.OS === 'android' ? (
            <View style={styles.linkRow}>
              <Ionicons name="phone-portrait-outline" size={20} color={colors.text} />
              <View style={{ flex: 1 }}>
                <Text variant="bodyMedium">SMS auto-log</Text>
                <Text variant="caption" color={colors.textMuted}>
                  Log MoMo SMS automatically
                </Text>
              </View>
              <Switch
                value={smsEnabled}
                onValueChange={setSmsEnabled}
                trackColor={{ true: colors.irisSoft, false: colors.surfaceMuted }}
                thumbColor={smsEnabled ? colors.iris : colors.textMuted}
              />
            </View>
          ) : null}

          <Text variant="label" color={colors.textMuted} style={styles.sectionLabel}>
            More
          </Text>
          {MORE_LINKS.map((link) => (
            <AnimatedPressable key={link.href} onPress={() => router.push(link.href as never)} style={styles.linkRow}>
              <Ionicons name={link.icon} size={20} color={colors.text} />
              <Text variant="bodyMedium">{link.label}</Text>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} style={styles.chevron} />
            </AnimatedPressable>
          ))}

          {profile.scheduled_deletion_at ? (
            <Text variant="caption" color={colors.rose} style={styles.note}>
              Account deletion is scheduled for {new Date(profile.scheduled_deletion_at).toLocaleDateString()}.
            </Text>
          ) : null}

          <Button title="Sign out" variant="danger" onPress={() => void handleSignOut()} style={styles.signOut} />
          <Button title="Delete account" variant="ghost" onPress={handleDeleteAccount} />
        </>
      ) : null}

      {tab !== 'more' ? (
        <Button
          title="Save settings"
          onPress={() => saveMutation.mutate()}
          loading={saveMutation.isPending}
          style={styles.save}
        />
      ) : null}
    </Screen>
  );
}

function PrefRow({
  label,
  hint,
  value,
  onValueChange,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onValueChange: (on: boolean) => void;
}) {
  return (
    <View style={styles.prefRow}>
      <View style={{ flex: 1 }}>
        <Text variant="bodyMedium">{label}</Text>
        {hint ? (
          <Text variant="caption" color={colors.textMuted}>
            {hint}
          </Text>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ true: colors.irisSoft, false: colors.surfaceMuted }}
        thumbColor={value ? colors.iris : colors.textMuted}
      />
    </View>
  );
}

function HourPicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (hour: number) => void;
}) {
  return (
    <View style={styles.hourRow}>
      <Text variant="caption" color={colors.textMuted}>
        {label}
      </Text>
      <View style={styles.hourControls}>
        <Pressable onPress={() => onChange((value + 23) % 24)} style={styles.hourBtn}>
          <Text variant="bodyMedium">−</Text>
        </Pressable>
        <Text variant="bodyMedium">{String(value).padStart(2, '0')}:00</Text>
        <Pressable onPress={() => onChange((value + 1) % 24)} style={styles.hourBtn}>
          <Text variant="bodyMedium">+</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.lg,
    marginBottom: spacing.lg,
  },
  spacer: { width: 22 },
  tabs: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.lg,
    padding: 4,
    marginBottom: spacing.lg,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
  },
  tabActive: {
    backgroundColor: colors.surface,
  },
  card: {
    marginBottom: spacing.lg,
    gap: spacing.sm,
  },
  fieldLabel: {
    marginTop: spacing.sm,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.irisSoft,
    borderColor: colors.iris,
  },
  prefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  quietBox: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  hourRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  hourControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  hourBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  persona: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: 4,
  },
  preview: {
    fontStyle: 'italic',
    marginTop: spacing.xs,
  },
  sectionLabel: {
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  walletRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  walletRowActive: {
    borderColor: colors.iris,
    backgroundColor: colors.irisSoft,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginBottom: spacing.sm,
  },
  chevron: { marginLeft: 'auto' },
  note: { marginTop: spacing.md },
  signOut: { marginTop: spacing.xl },
  save: { marginTop: spacing.md, marginBottom: spacing.xxl },
});
