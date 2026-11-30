import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Text, Card, EmptyState, LoadingView, Screen } from '@/src/components/ui';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { colors, spacing } from '@/src/lib/theme';
import { formatMoney } from '@/src/lib/money';
import { useCurrentWallet } from '@/src/hooks/useCurrentWallet';
import { fetchRecurringTransactions } from '@/src/api/recurring';
import { fetchDebts } from '@/src/api/debts';
import { fetchTransactions } from '@/src/api/transactions';
import { fetchProfile } from '@/src/api/profile';
import { useAuthStore } from '@/src/store/authStore';
import { useChatStore } from '@/src/store/chatStore';
import { buildObligationRadar, radarCoachingLine } from '@/src/lib/obligationRadar';
import { localMonthPrefix } from '@/src/lib/dates';

export default function RadarScreen() {
  const router = useRouter();
  const openChat = useChatStore((s) => s.openChat);
  const userId = useAuthStore((s) => s.session?.user.id);
  const { wallet, isLoading: walletLoading } = useCurrentWallet();

  const { data: recurring = [], isLoading: recLoading } = useQuery({
    queryKey: ['recurring', wallet?.id],
    queryFn: () => fetchRecurringTransactions(wallet!.id),
    enabled: !!wallet?.id,
  });

  const { data: debts = [], isLoading: debtLoading } = useQuery({
    queryKey: ['debts', wallet?.id],
    queryFn: () => fetchDebts(wallet!.id),
    enabled: !!wallet?.id,
  });

  const { data: transactions = [] } = useQuery({
    queryKey: ['transactions', wallet?.id],
    queryFn: () => fetchTransactions(wallet!.id),
    enabled: !!wallet?.id,
  });

  const { data: profile } = useQuery({
    queryKey: ['profile', userId],
    queryFn: () => fetchProfile(userId!),
    enabled: !!userId,
  });

  if (walletLoading || recLoading || debtLoading) return <LoadingView label="Scanning the next two weeks…" />;
  if (!wallet) return <LoadingView />;

  const radar = buildObligationRadar({ recurring, debts, days: 14 });
  const currency = wallet.base_currency;
  const monthPrefix = localMonthPrefix();
  const monthSpent = transactions
    .filter((t) => t.type === 'expense' && t.transaction_date.startsWith(monthPrefix))
    .reduce((s, t) => s + (t.converted_amount_minor ?? t.amount_minor), 0);
  const monthIncome = transactions
    .filter((t) => t.type === 'income' && t.transaction_date.startsWith(monthPrefix))
    .reduce((s, t) => s + (t.converted_amount_minor ?? t.amount_minor), 0);

  return (
    <Screen scroll>
      <View style={styles.header}>
        <AnimatedPressable onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </AnimatedPressable>
        <Text variant="h2">Money radar</Text>
        <View style={styles.spacer} />
      </View>
      <Text variant="small" color={colors.textSecondary} style={styles.sub}>
        The next 14 days of bills, debts, and expected income.
      </Text>

      <Card style={styles.card}>
        <Text variant="bodyMedium">{radarCoachingLine(radar, currency)}</Text>
        {profile?.life_event ? (
          <Text variant="caption" color={colors.textMuted}>
            Life event: {profile.life_event.label}
          </Text>
        ) : null}
      </Card>

      <View style={styles.stats}>
        <Stat label="Out this window" value={formatMoney(radar.outflowTotalMinor, currency)} tone="rose" />
        <Stat label="In this window" value={formatMoney(radar.incomeTotalMinor, currency)} tone="mint" />
        <Stat label="Spent this month" value={formatMoney(monthSpent, currency)} />
        <Stat label="Income this month" value={formatMoney(monthIncome, currency)} />
      </View>

      {radar.obligations.length === 0 ? (
        <EmptyState title="Clear skies" subtitle="Nothing due in the next two weeks." />
      ) : (
        radar.obligations.map((o) => (
          <Card key={o.id} style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text variant="bodyMedium">{o.label}</Text>
              <Text variant="caption" color={colors.textMuted}>
                {o.kind} · {o.date}
              </Text>
            </View>
            <Text variant="bodyMedium" color={o.isOutflow ? colors.rose : colors.mint}>
              {o.isOutflow ? '−' : '+'}
              {formatMoney(o.amountMinor, currency)}
            </Text>
          </Card>
        ))
      )}

      <AnimatedPressable
        onPress={() => {
          openChat('Walk me through the next two weeks on my money radar.');
          router.push('/chat');
        }}
        style={styles.chatCta}
      >
        <Ionicons name="chatbubble-ellipses-outline" size={18} color={colors.iris} />
        <Text variant="label" color={colors.iris}>
          Ask Penda about this window
        </Text>
      </AnimatedPressable>
    </Screen>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'rose' | 'mint' }) {
  return (
    <View style={styles.stat}>
      <Text variant="caption" color={colors.textMuted}>
        {label}
      </Text>
      <Text variant="bodyMedium" color={tone === 'rose' ? colors.rose : tone === 'mint' ? colors.mint : colors.text}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  spacer: { width: 22 },
  sub: { marginBottom: spacing.lg },
  card: { marginBottom: spacing.lg, gap: spacing.sm },
  stats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  stat: {
    width: '48%',
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: spacing.md,
    gap: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  chatCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginTop: spacing.lg,
    marginBottom: spacing.xxl,
  },
});
