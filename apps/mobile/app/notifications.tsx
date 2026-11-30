import { useMemo, useState } from 'react';
import { Alert, FlatList, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Text, EmptyState, LoadingView } from '@/src/components/ui';
import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { colors, radius, spacing } from '@/src/lib/theme';
import {
  archiveNotification,
  fetchNotifications,
  markNotificationsRead,
  recordNotificationOpen,
} from '@/src/api/notifications';
import { bumpEngagement } from '@/src/api/profile';
import { useAuthStore } from '@/src/store/authStore';
import { groupNotificationsByDay } from '@/src/lib/notificationPrefs';
import { mobileHref } from '@/src/lib/href';
import type { AppNotification } from '@/src/api/types';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'reminder', label: 'Reminders' },
  { id: 'tip', label: 'Tips' },
  { id: 'insight', label: 'Insights' },
  { id: 'alert', label: 'Alerts' },
  { id: 'update', label: 'Updates' },
  { id: 'invite', label: 'Invites' },
] as const;

type FilterId = (typeof FILTERS)[number]['id'];

function matchesFilter(n: AppNotification, filter: FilterId): boolean {
  if (filter === 'all') return true;
  if (filter === 'unread') return !n.read_at;
  return n.kind === filter;
}

const KIND_ICON: Record<string, keyof typeof Ionicons.glyphMap> = {
  reminder: 'alarm-outline',
  tip: 'bulb-outline',
  insight: 'sparkles-outline',
  alert: 'warning-outline',
  update: 'megaphone-outline',
  invite: 'mail-outline',
};

export default function NotificationsScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user.id);
  const [filter, setFilter] = useState<FilterId>('all');

  const { data: notifications = [], isLoading, refetch, isRefetching } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => fetchNotifications(),
  });

  const markReadMutation = useMutation({
    mutationFn: (ids?: string[]) => markNotificationsRead(ids),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications-unread'] });
    },
  });

  const filtered = useMemo(
    () => notifications.filter((n) => matchesFilter(n, filter)),
    [notifications, filter],
  );
  const groups = useMemo(() => groupNotificationsByDay(filtered), [filtered]);
  const unreadCount = notifications.filter((n) => !n.read_at).length;

  async function handleOpen(item: AppNotification) {
    try {
      await recordNotificationOpen(item.id);
    } catch {
      if (!item.read_at) {
        try {
          await markNotificationsRead([item.id]);
        } catch {
          // Navigation still proceeds.
        }
      }
    }
    if (userId && (item.kind === 'tip' || item.kind === 'reminder')) {
      void bumpEngagement(userId, 'nudge_opens');
    }
    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    void queryClient.invalidateQueries({ queryKey: ['notifications-unread'] });
    router.push(mobileHref(item.href) as never);
  }

  function handleArchive(item: AppNotification) {
    Alert.alert('Archive this?', item.title, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Archive',
        onPress: async () => {
          try {
            await archiveNotification(item.id);
            if (userId && (item.kind === 'tip' || item.kind === 'reminder')) {
              void bumpEngagement(userId, 'nudge_dismisses');
            }
            void queryClient.invalidateQueries({ queryKey: ['notifications'] });
            void queryClient.invalidateQueries({ queryKey: ['notifications-unread'] });
          } catch (err) {
            Alert.alert('Could not archive', err instanceof Error ? err.message : 'Try again.');
          }
        },
      },
    ]);
  }

  if (isLoading) return <LoadingView label="Loading notifications…" />;

  const listData = groups.flatMap((g) => [
    { type: 'header' as const, id: `h-${g.label}`, label: g.label },
    ...g.items.map((item) => ({ type: 'row' as const, id: item.id, item })),
  ]);

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <AnimatedPressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </AnimatedPressable>
        <Text variant="h2">Notifications</Text>
        {unreadCount > 0 ? (
          <AnimatedPressable onPress={() => markReadMutation.mutate(undefined)}>
            <Text variant="label" color={colors.iris}>
              Mark all
            </Text>
          </AnimatedPressable>
        ) : (
          <View style={styles.spacer} />
        )}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        {FILTERS.map((f) => (
          <AnimatedPressable
            key={f.id}
            onPress={() => setFilter(f.id)}
            style={[styles.chip, filter === f.id && styles.chipActive]}
          >
            <Text variant="caption" color={filter === f.id ? '#FFF' : colors.textSecondary}>
              {f.label}
            </Text>
          </AnimatedPressable>
        ))}
      </ScrollView>

      <FlatList
        data={listData}
        keyExtractor={(row) => row.id}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} tintColor={colors.iris} />
        }
        renderItem={({ item: row }) =>
          row.type === 'header' ? (
            <Text variant="label" color={colors.textMuted} style={styles.groupLabel}>
              {row.label}
            </Text>
          ) : (
            <NotificationRow item={row.item} onOpen={() => void handleOpen(row.item)} onArchive={() => handleArchive(row.item)} />
          )
        }
        ListEmptyComponent={
          <EmptyState
            title={filter === 'unread' ? 'All caught up' : 'No notifications yet'}
            subtitle={
              filter === 'unread'
                ? 'No unread alerts.'
                : 'Budget alerts, bill and debt reminders, and tips will show up here.'
            }
          />
        }
      />
    </View>
  );
}

function NotificationRow({
  item,
  onOpen,
  onArchive,
}: {
  item: AppNotification;
  onOpen: () => void;
  onArchive: () => void;
}) {
  const unread = !item.read_at;
  return (
    <AnimatedPressable onPress={onOpen} onLongPress={onArchive} style={[styles.row, unread && styles.rowUnread]}>
      <Ionicons
        name={KIND_ICON[item.kind] ?? 'notifications-outline'}
        size={20}
        color={unread ? colors.iris : colors.textMuted}
      />
      <View style={styles.rowContent}>
        <Text variant="bodyMedium">{item.title}</Text>
        <Text variant="small" color={colors.textSecondary}>
          {item.body}
        </Text>
        <Text variant="caption" color={colors.textMuted}>
          {new Date(item.created_at).toLocaleDateString()}
        </Text>
      </View>
      {unread ? <View style={styles.dot} /> : null}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xxxl,
    paddingBottom: spacing.lg,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spacer: { width: 70 },
  filters: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceMuted,
  },
  chipActive: {
    backgroundColor: colors.iris,
  },
  list: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xxxl,
    flexGrow: 1,
  },
  groupLabel: {
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    padding: spacing.lg,
    borderRadius: radius.lg,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.md,
  },
  rowUnread: {
    borderColor: colors.iris,
    backgroundColor: colors.irisSoft,
  },
  rowContent: {
    flex: 1,
    gap: spacing.xs,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.iris,
  },
});
