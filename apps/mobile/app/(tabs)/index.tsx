import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Text, Card, Badge, LoadingView } from '@/src/components/ui';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { HeroBalance } from '@/src/components/HeroBalance';
import { TransactionRow } from '@/src/components/TransactionRow';
import { ProgressBar } from '@/src/components/ProgressBar';
import { colors, spacing } from '@/src/lib/theme';
import { formatMoney } from '@/src/lib/money';
import { fetchUnreadNotificationCount } from '@/src/api/notifications';
import { fetchTransactions } from '@/src/api/transactions';
import { fetchBudgetProgress } from '@/src/api/budgets';
import { fetchSavingsGoals } from '@/src/api/goals';
import { fetchCategories } from '@/src/api/categories';
import { createAccount, fetchAccounts, fetchPocketTypes } from '@/src/api/accounts';
import { useCurrentWallet } from '@/src/hooks/useCurrentWallet';
import { computeMonthlyBalance } from '@/src/lib/transactions';
import { useAuthStore } from '@/src/store/authStore';
import { useChatStore } from '@/src/store/chatStore';
import { useDeleteTransactionFlow } from '@/src/hooks/useDeleteTransactionFlow';
import type { Transaction } from '@/src/api/types';
import { accountBalanceMinor } from '@penda/money-core';

function greetingLabel(now = new Date()): string {
  const h = now.getHours();
  if (h < 12) return 'Morning';
  if (h < 17) return 'Afternoon';
  return 'Evening';
}

function firstName(session: ReturnType<typeof useAuthStore.getState>['session']): string {
  const full = (session?.user.user_metadata?.full_name as string | undefined)?.trim();
  if (full) return full.split(/\s+/)[0] ?? full;
  const email = session?.user.email;
  if (email) return email.split('@')[0] ?? 'there';
  return 'there';
}

export default function HomeScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const session = useAuthStore((s) => s.session);
  const openChat = useChatStore((s) => s.openChat);
  const { wallet, isLoading: walletLoading, refetch: refetchWallets } = useCurrentWallet();

  const { data: transactions = [], isLoading: txLoading, refetch: refetchTx } = useQuery({
    queryKey: ['transactions', wallet?.id],
    queryFn: () => fetchTransactions(wallet!.id),
    enabled: !!wallet?.id,
  });

  const deleteFlow = useDeleteTransactionFlow(wallet?.id);

  function confirmDelete(tx: Transaction) {
    void deleteFlow.confirmDelete(tx, transactions, accounts);
  }

  const { data: budgetProgress = [], refetch: refetchBudgets } = useQuery({
    queryKey: ['budgetProgress', wallet?.id],
    queryFn: () => fetchBudgetProgress(wallet!.id),
    enabled: !!wallet?.id,
  });

  const { data: goals = [], refetch: refetchGoals } = useQuery({
    queryKey: ['goals', wallet?.id],
    queryFn: () => fetchSavingsGoals(wallet!.id),
    enabled: !!wallet?.id,
  });

  const { data: categories = [] } = useQuery({
    queryKey: ['categories', wallet?.id],
    queryFn: () => fetchCategories(wallet!.id),
    enabled: !!wallet?.id,
  });

  const { data: accounts = [], refetch: refetchAccounts } = useQuery({
    queryKey: ['accounts', wallet?.id],
    queryFn: () => fetchAccounts(wallet!.id),
    enabled: !!wallet?.id,
  });

  const { data: unreadCount = 0 } = useQuery({
    queryKey: ['notifications-unread'],
    queryFn: fetchUnreadNotificationCount,
  });

  const { data: pocketTypes = [] } = useQuery({
    queryKey: ['pocket-types', wallet?.id],
    queryFn: () => fetchPocketTypes(wallet!.id),
    enabled: !!wallet?.id,
  });

  const hasCashPocket = accounts.some((a) => a.name.trim().toLowerCase() === 'cash');
  const cashType = pocketTypes.find((t) => t.name.trim().toLowerCase() === 'cash');

  const addCash = useMutation({
    mutationFn: () =>
      createAccount(wallet!.id, {
        name: 'Cash',
        kind_id: cashType?.id ?? null,
        icon: '💵',
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['accounts', wallet?.id] });
    },
  });

  const refreshing = walletLoading || txLoading;
  const onRefresh = () => {
    void refetchWallets();
    void refetchTx();
    void refetchBudgets();
    void refetchGoals();
    void refetchAccounts();
  };

  if (walletLoading && !wallet) return <LoadingView />;

  const currency = wallet?.base_currency ?? 'USD';
  const balance = computeMonthlyBalance(transactions);
  const recent = transactions.slice(0, 5);

  const categoryName = (id: string | null) =>
    categories.find((c) => c.id === id)?.name ?? 'General';

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.iris} />}
    >
      <View style={styles.topRow}>
        <View>
          <Text variant="caption" color={colors.textMuted}>
            Good {greetingLabel()}
          </Text>
          <Text variant="h2">{firstName(session)}</Text>
        </View>
        <View style={styles.topActions}>
          <AnimatedPressable onPress={() => router.push('/notifications')} style={styles.iconBtn}>
            <Ionicons name="notifications-outline" size={22} color={colors.text} />
            {unreadCount > 0 ? (
              <View style={styles.badge}>
                <Text variant="caption" color="#FFF" style={styles.badgeText}>
                  {unreadCount > 9 ? '9+' : String(unreadCount)}
                </Text>
              </View>
            ) : null}
          </AnimatedPressable>
          <AnimatedPressable onPress={() => router.push('/settings')} style={styles.iconBtn}>
            <Ionicons name="settings-outline" size={22} color={colors.text} />
          </AnimatedPressable>
        </View>
      </View>

      <HeroBalance
        balanceMinor={balance}
        currency={currency}
        subtitle={
          wallet?.name
            ? `${wallet.name} · total this month`
            : 'Total across pockets this month'
        }
        hideAmount
      />

      <View style={styles.sectionHeader}>
        <Text variant="h3">Pockets</Text>
        {!hasCashPocket ? (
          <AnimatedPressable onPress={() => addCash.mutate()} disabled={addCash.isPending}>
            <Text variant="label" color={colors.iris}>
              Add Cash
            </Text>
          </AnimatedPressable>
        ) : null}
      </View>
      {accounts.length === 1 && hasCashPocket ? (
        <Text variant="caption" color={colors.textSecondary} style={styles.pocketNudge}>
          Add a mobile money or bank pocket so logs land in the right place.
        </Text>
      ) : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pocketRow}>
        {accounts.map((account) => {
          const pocketBalance = accountBalanceMinor(
            transactions.map((t) => ({
              type: t.type,
              amount_minor: t.amount_minor,
              converted_amount_minor: t.converted_amount_minor,
              account_id: t.account_id,
            })),
            account.id,
          );
          return (
            <Card key={account.id} style={styles.pocketCard}>
              <Text variant="bodyMedium">
                {account.icon ? `${account.icon} ` : ''}
                {account.name}
              </Text>
              <Text variant="h3">{formatMoney(pocketBalance, currency)}</Text>
            </Card>
          );
        })}
      </ScrollView>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickLinks}>
        {[
          { href: '/cashflow', label: 'Cashflow', icon: 'trending-up-outline' as const },
          { href: '/journal', label: 'Journal', icon: 'book-outline' as const },
          { href: '/challenges', label: 'Challenges', icon: 'trophy-outline' as const },
        ].map((link) => (
          <AnimatedPressable key={link.href} onPress={() => router.push(link.href as never)} style={styles.quickLink}>
            <Ionicons name={link.icon} size={16} color={colors.iris} />
            <Text variant="caption" color={colors.iris}>
              {link.label}
            </Text>
          </AnimatedPressable>
        ))}
      </ScrollView>

      <View style={styles.sectionHeader}>
        <Text variant="h3">Recent</Text>
        <AnimatedPressable onPress={() => router.push('/ledger')}>
          <Text variant="label" color={colors.iris}>
            See all
          </Text>
        </AnimatedPressable>
      </View>

      <Card style={styles.card}>
        {recent.length === 0 ? (
          <Text variant="body" color={colors.textSecondary}>
            No transactions yet. Add one or ask Penda.
          </Text>
        ) : (
          recent.map((tx, i) => {
            const account = accounts.find((a) => a.id === tx.account_id);
            const accountLabel = account
              ? account.icon
                ? `${account.icon} ${account.name}`
                : account.name
              : null;
            return (
              <TransactionRow
                key={tx.id}
                transaction={tx}
                currency={currency}
                index={i}
                accountLabel={accountLabel}
                onLongPress={() => confirmDelete(tx)}
              />
            );
          })
        )}
      </Card>

      {budgetProgress.length > 0 ? (
        <>
          <Text variant="h3" style={styles.sectionTitle}>
            Budgets
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {budgetProgress.slice(0, 4).map((bp) => {
              const progress = bp.effective_amount_minor
                ? bp.spent_minor / bp.effective_amount_minor
                : 0;
              return (
                <Card key={bp.budget_id} style={styles.chip}>
                  <Text variant="caption" color={colors.textSecondary} numberOfLines={1}>
                    {categoryName(bp.category_id)}
                  </Text>
                  <Text variant="label" numberOfLines={1}>
                    {formatMoney(bp.spent_minor, currency)} / {formatMoney(bp.effective_amount_minor, currency)}
                  </Text>
                  <ProgressBar progress={progress} overBudget={progress > 1} />
                </Card>
              );
            })}
          </ScrollView>
        </>
      ) : null}

      {goals.length > 0 ? (
        <>
          <Text variant="h3" style={styles.sectionTitle}>
            Goals
          </Text>
          <Card style={styles.card}>
            {goals.slice(0, 3).map((g) => {
              const pct = g.target_amount_minor ? g.current_amount_minor / g.target_amount_minor : 0;
              return (
                <View key={g.id} style={styles.goalRow}>
                  <View style={styles.goalHeader}>
                    <Text variant="bodyMedium">{g.name}</Text>
                    <Badge label={`${Math.round(pct * 100)}%`} tone="mint" />
                  </View>
                  <ProgressBar progress={pct} fillColor={colors.mint} />
                  <Text variant="caption" color={colors.textMuted}>
                    {formatMoney(g.current_amount_minor, currency)} of {formatMoney(g.target_amount_minor, currency)}
                  </Text>
                </View>
              );
            })}
          </Card>
        </>
      ) : null}

      <View style={styles.chatActions}>
        <AnimatedPressable
          onPress={() => {
            openChat('', { startRecording: true });
            router.push('/chat');
          }}
          style={styles.micFab}
          accessibilityLabel="Talk to Penda"
        >
          <Ionicons name="mic" size={22} color="#FFF" />
        </AnimatedPressable>
        <AnimatedPressable
          onPress={() => {
            openChat();
            router.push('/chat');
          }}
          style={styles.chatFab}
        >
          <Ionicons name="sparkles" size={22} color="#FFF" />
          <Text variant="bodyMedium" color="#FFF">
            Ask Penda
          </Text>
        </AnimatedPressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.xl,
    paddingBottom: 140,
    gap: spacing.lg,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.sm,
  },
  topActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.rose,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeText: {
    fontSize: 9,
    lineHeight: 12,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionTitle: {
    marginTop: spacing.sm,
  },
  pocketRow: {
    gap: spacing.md,
    paddingRight: spacing.xl,
  },
  pocketNudge: {
    marginTop: -spacing.sm,
  },
  pocketCard: {
    width: 150,
    gap: spacing.xs,
  },
  card: {
    gap: spacing.xs,
  },
  chips: {
    gap: spacing.md,
    paddingRight: spacing.xl,
  },
  chip: {
    width: 180,
    gap: spacing.sm,
  },
  goalRow: {
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  goalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  chatActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  micFab: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.rose,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatFab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.iris,
    paddingVertical: spacing.md + 2,
    borderRadius: 999,
  },
  quickLinks: {
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  quickLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 999,
    backgroundColor: colors.irisSoft,
  },
});
