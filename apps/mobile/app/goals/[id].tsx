import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Text, Button, Card, EmptyState, Input, LoadingView, Screen } from '@/src/components/ui';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { ProgressBar } from '@/src/components/ProgressBar';
import { colors, spacing } from '@/src/lib/theme';
import { formatMoney, toMinorUnits } from '@/src/lib/money';
import { localDateStr } from '@/src/lib/dates';
import {
  addContribution,
  archiveSavingsGoal,
  fetchContributions,
  fetchSavingsGoal,
  unarchiveSavingsGoal,
} from '@/src/api/goals';
import { useCurrentWallet } from '@/src/hooks/useCurrentWallet';

export default function GoalDetailScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { wallet } = useCurrentWallet();
  const [amount, setAmount] = useState('');

  const { data: goal, isLoading } = useQuery({
    queryKey: ['goal', id],
    queryFn: () => fetchSavingsGoal(id!),
    enabled: !!id,
  });

  const { data: contributions = [] } = useQuery({
    queryKey: ['goal-contributions', id],
    queryFn: () => fetchContributions(id!),
    enabled: !!id,
  });

  const contributeMutation = useMutation({
    mutationFn: (amountMinor: number) => addContribution(id!, amountMinor, localDateStr()),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['goal', id] });
      void queryClient.invalidateQueries({ queryKey: ['goal-contributions', id] });
      void queryClient.invalidateQueries({ queryKey: ['goals', wallet?.id] });
      setAmount('');
    },
    onError: (err) => {
      Alert.alert('Could not add', err instanceof Error ? err.message : 'Try again.');
    },
  });

  const archiveMutation = useMutation({
    mutationFn: () => (goal?.archived_at ? unarchiveSavingsGoal(id!) : archiveSavingsGoal(id!)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['goal', id] });
      void queryClient.invalidateQueries({ queryKey: ['goals', wallet?.id] });
      void queryClient.invalidateQueries({ queryKey: ['goals-archived', wallet?.id] });
    },
  });

  if (isLoading || !goal) return <LoadingView label="Loading goal…" />;

  const currency = wallet?.base_currency ?? 'USD';
  const progress =
    goal.target_amount_minor > 0
      ? Math.min(1, goal.current_amount_minor / goal.target_amount_minor)
      : 0;

  return (
    <Screen scroll>
      <View style={styles.header}>
        <AnimatedPressable onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </AnimatedPressable>
        <Text variant="h2" numberOfLines={1} style={{ flex: 1, marginHorizontal: spacing.sm }}>
          {goal.name}
        </Text>
        <View style={styles.spacer} />
      </View>

      <Card style={styles.card}>
        <Text variant="h1">{formatMoney(goal.current_amount_minor, currency)}</Text>
        <Text variant="small" color={colors.textSecondary}>
          of {formatMoney(goal.target_amount_minor, currency)}
          {goal.target_date ? ` · by ${goal.target_date}` : ''}
        </Text>
        <ProgressBar progress={progress} />
        {goal.motivation ? (
          <Text variant="small" color={colors.textSecondary}>
            {goal.motivation}
          </Text>
        ) : null}
      </Card>

      {!goal.archived_at ? (
        <Card style={styles.card}>
          <Text variant="h3">Add a contribution</Text>
          <Input
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            placeholder="Amount"
          />
          <Button
            title="Add"
            loading={contributeMutation.isPending}
            onPress={() => {
              const n = Number(amount);
              if (!Number.isFinite(n) || n <= 0) {
                Alert.alert('Enter an amount');
                return;
              }
              contributeMutation.mutate(toMinorUnits(n));
            }}
          />
        </Card>
      ) : (
        <Text variant="caption" color={colors.textMuted} style={{ marginBottom: spacing.lg }}>
          This goal is archived.
        </Text>
      )}

      <Text variant="h3" style={{ marginBottom: spacing.sm }}>
        History
      </Text>
      {contributions.length === 0 ? (
        <EmptyState title="No contributions yet" subtitle="Add one above to start the streak." />
      ) : (
        contributions.map((c) => (
          <Card key={c.id} style={styles.row}>
            <Text variant="bodyMedium">{formatMoney(c.amount_minor, currency)}</Text>
            <Text variant="caption" color={colors.textMuted}>
              {c.contributed_date}
            </Text>
          </Card>
        ))
      )}

      <Button
        title={goal.archived_at ? 'Restore goal' : 'Archive goal'}
        variant={goal.archived_at ? 'secondary' : 'ghost'}
        onPress={() => archiveMutation.mutate()}
        loading={archiveMutation.isPending}
        style={{ marginTop: spacing.lg }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.lg,
    marginBottom: spacing.lg,
  },
  spacer: { width: 22 },
  card: { marginBottom: spacing.lg, gap: spacing.sm },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
});
