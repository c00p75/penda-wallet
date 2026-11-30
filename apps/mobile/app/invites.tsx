import { Alert, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Text, Button, Card, EmptyState, LoadingView, Screen } from '@/src/components/ui';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { colors, spacing } from '@/src/lib/theme';
import { acceptWalletInvite, declineWalletInvite, fetchMyWalletInvites } from '@/src/api/wallets';
import { useAuthStore } from '@/src/store/authStore';

const PREMIUM_REQUIRED_PREFIX = 'PREMIUM_REQUIRED:';

function stripPrefix(message: string): string {
  return message.startsWith(PREMIUM_REQUIRED_PREFIX)
    ? message.slice(PREMIUM_REQUIRED_PREFIX.length).trim()
    : message;
}

export default function InvitesScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user.id);

  const { data: invites = [], isLoading } = useQuery({
    queryKey: ['my-wallet-invites', userId],
    queryFn: fetchMyWalletInvites,
    enabled: !!userId,
  });

  const acceptMutation = useMutation({
    mutationFn: (id: string) => acceptWalletInvite(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['my-wallet-invites', userId] });
      void queryClient.invalidateQueries({ queryKey: ['wallets', userId] });
    },
  });

  const declineMutation = useMutation({
    mutationFn: (id: string) => declineWalletInvite(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['my-wallet-invites', userId] });
    },
  });

  if (isLoading) return <LoadingView label="Loading invites…" />;

  return (
    <Screen scroll>
      <View style={styles.header}>
        <AnimatedPressable onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </AnimatedPressable>
        <Text variant="h2">Invites</Text>
        <View style={styles.spacer} />
      </View>
      <Text variant="small" color={colors.textSecondary} style={styles.sub}>
        Money accounts shared with you
      </Text>

      {invites.length === 0 ? (
        <EmptyState
          title="No pending invites"
          subtitle="When someone invites you to a shared money account, it'll show up here."
        />
      ) : (
        invites.map((invite) => (
          <Card key={invite.id} style={styles.card}>
            <Text variant="bodyMedium">{invite.wallet_name}</Text>
            <Text variant="caption" color={colors.textMuted}>
              {invite.invited_by_name} invited you as{' '}
              {invite.role === 'editor' ? 'an editor' : 'a viewer (coach / advisor)'}
            </Text>
            <View style={styles.actions}>
              <Button
                title="Accept"
                style={styles.btn}
                loading={acceptMutation.isPending}
                onPress={() => {
                  acceptMutation.mutate(invite.id, {
                    onSuccess: () => Alert.alert('Joined', `You're in ${invite.wallet_name}. Switch to it from Settings.`),
                    onError: (err) =>
                      Alert.alert(
                        'Could not accept',
                        stripPrefix(err instanceof Error ? err.message : 'Try again.'),
                      ),
                  });
                }}
              />
              <Button
                title="Decline"
                variant="secondary"
                style={styles.btn}
                loading={declineMutation.isPending}
                onPress={() => {
                  declineMutation.mutate(invite.id, {
                    onError: (err) =>
                      Alert.alert('Could not decline', err instanceof Error ? err.message : 'Try again.'),
                  });
                }}
              />
            </View>
          </Card>
        ))
      )}
    </Screen>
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
  card: { marginBottom: spacing.md, gap: spacing.sm },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  btn: { flex: 1 },
});
