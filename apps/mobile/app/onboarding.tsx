import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Text, Button, Input, Screen, Card } from '@/src/components/ui';
import { colors, radius, spacing } from '@/src/lib/theme';
import { createWallet, fetchWallets } from '@/src/api/wallets';
import { createAccount, fetchAccounts, fetchPocketTypes } from '@/src/api/accounts';
import { updateProfile } from '@/src/api/profile';
import { useAuthStore } from '@/src/store/authStore';
import { useWalletStore } from '@/src/store/walletStore';

const CURRENCIES = ['ZMW', 'USD', 'EUR'] as const;
const STEPS = ['account', 'pockets', 'finish'] as const;
type Step = (typeof STEPS)[number];

const QUICK_POCKETS = [
  { name: 'Airtel Money', typeName: 'Mobile money', icon: '📱' },
  { name: 'MTN MoMo', typeName: 'Mobile money', icon: '📱' },
  { name: 'Zanaco', typeName: 'Bank', icon: '🏦' },
] as const;

export default function OnboardingScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const session = useAuthStore((s) => s.session);
  const userId = session?.user.id;
  const setActiveWalletId = useWalletStore((s) => s.setActiveWalletId);

  const [step, setStep] = useState<Step>('account');
  const [name, setName] = useState('Personal');
  const [currency, setCurrency] = useState<string>('ZMW');
  const [walletId, setWalletId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addingPocket, setAddingPocket] = useState(false);
  const [pocketName, setPocketName] = useState('');
  const [pocketKindId, setPocketKindId] = useState<string | null>(null);
  const [resumed, setResumed] = useState(false);

  const { data: wallets = [] } = useQuery({
    queryKey: ['wallets', userId],
    queryFn: () => fetchWallets(userId!),
    enabled: !!userId,
  });

  const activeWalletId = walletId ?? wallets[0]?.id;
  const { data: accounts = [] } = useQuery({
    queryKey: ['accounts', activeWalletId],
    queryFn: () => fetchAccounts(activeWalletId!),
    enabled: !!activeWalletId,
  });
  const { data: pocketTypes = [] } = useQuery({
    queryKey: ['pocket-types', activeWalletId],
    queryFn: () => fetchPocketTypes(activeWalletId!),
    enabled: !!activeWalletId,
  });

  useEffect(() => {
    if (resumed || !wallets[0]) return;
    const existing = wallets[0];
    setWalletId(existing.id);
    setActiveWalletId(existing.id);
    setName(existing.name);
    setCurrency(existing.base_currency);
    setStep('pockets');
    setResumed(true);
  }, [wallets, resumed, setActiveWalletId]);

  useEffect(() => {
    if (pocketKindId || pocketTypes.length === 0) return;
    const mobile = pocketTypes.find((t) => t.name.trim().toLowerCase() === 'mobile money');
    setPocketKindId(mobile?.id ?? pocketTypes[0]!.id);
  }, [pocketKindId, pocketTypes]);

  async function createAccountAndAdvance() {
    if (!userId || !name.trim()) return;
    if (activeWalletId) {
      setStep('pockets');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const wallet = await createWallet(name.trim(), currency);
      setWalletId(wallet.id);
      setActiveWalletId(wallet.id);
      await queryClient.invalidateQueries({ queryKey: ['wallets', userId] });
      await queryClient.invalidateQueries({ queryKey: ['accounts', wallet.id] });
      await queryClient.invalidateQueries({ queryKey: ['pocket-types', wallet.id] });
      setStep('pockets');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create money account');
    } finally {
      setLoading(false);
    }
  }

  async function addPocket(input: { name: string; kind_id: string | null; icon?: string | null }) {
    if (!activeWalletId || !input.name.trim()) return;
    const exists = accounts.some((a) => a.name.trim().toLowerCase() === input.name.trim().toLowerCase());
    if (exists) {
      setError(`You already have a ${input.name.trim()} pocket.`);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const kind = pocketTypes.find((t) => t.id === input.kind_id);
      await createAccount(activeWalletId, {
        name: input.name.trim(),
        kind_id: input.kind_id,
        icon: input.icon ?? kind?.icon ?? null,
      });
      await queryClient.invalidateQueries({ queryKey: ['accounts', activeWalletId] });
      setPocketName('');
      setAddingPocket(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add pocket');
    } finally {
      setLoading(false);
    }
  }

  async function finishToHome() {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      await updateProfile(userId, { onboarding_completed_at: new Date().toISOString() });
      await queryClient.invalidateQueries({ queryKey: ['profile', userId] });
      router.replace('/(tabs)');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not finish setup');
    } finally {
      setLoading(false);
    }
  }

  const existingNames = new Set(accounts.map((a) => a.name.trim().toLowerCase()));
  const quickAdds = QUICK_POCKETS.filter((p) => !existingNames.has(p.name.toLowerCase()));

  return (
    <Screen scroll>
      <Text variant="caption" color={colors.textMuted} style={styles.badge}>
        Welcome to Penda
      </Text>
      <View style={styles.dots}>
        {STEPS.map((s) => (
          <View key={s} style={[styles.dot, s === step && styles.dotActive]} />
        ))}
      </View>

      {step === 'account' ? (
        <>
          <Text variant="hero" style={styles.title}>
            Set up your money account
          </Text>
          <Text variant="body" color={colors.textSecondary} style={styles.subtitle}>
            This is the space everything lives in. Add pockets like Cash or Airtel Money inside it
            next.
          </Text>

          <View style={styles.field}>
            <Text variant="label" color={colors.textSecondary}>
              Money account name
            </Text>
            <Input value={name} onChangeText={setName} placeholder="Personal" />
          </View>

          <View style={styles.field}>
            <Text variant="label" color={colors.textSecondary}>
              Base currency
            </Text>
            <View style={styles.chipRow}>
              {(CURRENCIES.includes(currency as (typeof CURRENCIES)[number])
                ? CURRENCIES
                : [currency, ...CURRENCIES]
              ).map((c) => (
                <Pressable
                  key={c}
                  onPress={() => setCurrency(c)}
                  style={[styles.chip, currency === c && styles.chipActive]}
                >
                  <Text variant="bodyMedium" color={currency === c ? '#FFF' : colors.text}>
                    {c}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>

          <Button
            title={loading ? 'Setting up…' : 'Next'}
            onPress={() => void createAccountAndAdvance()}
            loading={loading}
            disabled={!name.trim()}
            style={styles.submit}
          />
        </>
      ) : null}

      {step === 'pockets' ? (
        <>
          <Text variant="hero" style={styles.title}>
            Add your money pockets
          </Text>
          <Text variant="body" color={colors.textSecondary} style={styles.subtitle}>
            Cash, mobile money, bank, whatever you actually hold money in. We started you off with
            Cash. Add more or move on.
          </Text>

          <View style={styles.pocketList}>
            {accounts.map((account) => (
              <Card key={account.id} style={styles.pocketRow}>
                <Text variant="bodyMedium">
                  {account.icon ? `${account.icon} ` : ''}
                  {account.name}
                </Text>
              </Card>
            ))}
          </View>

          {quickAdds.length > 0 && !addingPocket ? (
            <View style={styles.field}>
              <Text variant="label" color={colors.textSecondary}>
                Quick add
              </Text>
              <View style={styles.chipRow}>
                {quickAdds.map((pocket) => (
                  <Pressable
                    key={pocket.name}
                    disabled={loading}
                    onPress={() => {
                      const kind = pocketTypes.find(
                        (t) => t.name.trim().toLowerCase() === pocket.typeName.toLowerCase(),
                      );
                      void addPocket({
                        name: pocket.name,
                        kind_id: kind?.id ?? null,
                        icon: kind?.icon ?? pocket.icon,
                      });
                    }}
                    style={styles.quickChip}
                  >
                    <Text variant="caption" color={colors.iris}>
                      {pocket.icon} {pocket.name}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}

          {addingPocket ? (
            <View style={styles.field}>
              <Text variant="label" color={colors.textSecondary}>
                Pocket name
              </Text>
              <Input value={pocketName} onChangeText={setPocketName} placeholder="Airtel Money" />
              {pocketTypes.length > 0 ? (
                <View style={styles.chipRow}>
                  {pocketTypes.map((type) => (
                    <Pressable
                      key={type.id}
                      onPress={() => setPocketKindId(type.id)}
                      style={[styles.chip, pocketKindId === type.id && styles.chipActive]}
                    >
                      <Text
                        variant="caption"
                        color={pocketKindId === type.id ? '#FFF' : colors.text}
                      >
                        {type.icon ? `${type.icon} ` : ''}
                        {type.name}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
              <View style={styles.rowActions}>
                <Button
                  title="Cancel"
                  variant="secondary"
                  onPress={() => {
                    setAddingPocket(false);
                    setPocketName('');
                  }}
                  style={styles.flexBtn}
                />
                <Button
                  title="Add pocket"
                  onPress={() => void addPocket({ name: pocketName, kind_id: pocketKindId })}
                  loading={loading}
                  disabled={!pocketName.trim()}
                  style={styles.flexBtn}
                />
              </View>
            </View>
          ) : (
            <Button
              title="Add a pocket"
              variant="secondary"
              onPress={() => setAddingPocket(true)}
              disabled={!activeWalletId}
            />
          )}

          <View style={styles.rowActions}>
            <Button title="Back" variant="secondary" onPress={() => setStep('account')} style={styles.flexBtn} />
            <Button title="Continue" onPress={() => setStep('finish')} style={styles.flexBtn} />
          </View>
        </>
      ) : null}

      {step === 'finish' ? (
        <>
          <Text variant="hero" style={styles.title}>
            You&apos;re ready
          </Text>
          <Text variant="body" color={colors.textSecondary} style={styles.subtitle}>
            Your money account is set, with Cash ready for logs. Add more pockets anytime from Home.
            Ask Penda from the Home orb to log a purchase or set what you actually have.
          </Text>
          <Button title="Go to Home" onPress={() => void finishToHome()} loading={loading} style={styles.submit} />
        </>
      ) : null}

      {error ? (
        <Text variant="caption" color={colors.rose} style={styles.error}>
          {error}
        </Text>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  badge: {
    marginTop: spacing.xxxl,
    marginBottom: spacing.sm,
    alignSelf: 'center',
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  dot: {
    height: 6,
    width: 24,
    borderRadius: 999,
    backgroundColor: colors.surfaceMuted,
  },
  dotActive: {
    backgroundColor: colors.iris,
  },
  title: {
    marginBottom: spacing.sm,
  },
  subtitle: {
    marginBottom: spacing.xxl,
  },
  field: {
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chip: {
    flexGrow: 1,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  chipActive: {
    backgroundColor: colors.iris,
    borderColor: colors.iris,
  },
  quickChip: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    backgroundColor: colors.irisSoft,
  },
  pocketList: {
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  pocketRow: {
    paddingVertical: spacing.md,
  },
  rowActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  flexBtn: {
    flex: 1,
  },
  submit: {
    marginTop: spacing.lg,
  },
  error: {
    marginTop: spacing.md,
  },
});
