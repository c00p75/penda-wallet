import { useEffect } from 'react';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useAuthStore } from '@/src/store/authStore';
import { usePushStore } from '@/src/store/pushStore';
import { registerForExpoPush } from '@/src/lib/pushRegistration';
import { recordNotificationOpen } from '@/src/api/notifications';
import { mobileHref } from '@/src/lib/href';

// Show heads-up notifications while the app is in the foreground, so users
// don't miss reminders just because Penda happens to be open. Set once at
// module load, mirrors the recommended expo-notifications setup.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

/**
 * Refresh the Expo push token on app boot when the user has previously opted
 * in, and route tapped notifications into the app. Expo tokens can rotate
 * (dev builds, reinstall), and if we don't upsert the fresh one, the server
 * will fan out to a dead token and eventually disable it.
 */
export function usePushRegistration() {
  const userId = useAuthStore((s) => s.session?.user.id ?? null);
  const enabled = usePushStore((s) => s.enabled);

  useEffect(() => {
    if (!userId || enabled !== true) return;
    void registerForExpoPush(userId).catch(() => {
      // Silent: the user already opted in previously. If the refresh fails
      // (permission revoked, missing project id), the settings toggle
      // surfaces the error next time they open it.
    });
  }, [userId, enabled]);

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as
        | { url?: string; notificationId?: string }
        | undefined;
      const notificationId = typeof data?.notificationId === 'string' ? data.notificationId : null;
      if (notificationId) {
        void recordNotificationOpen(notificationId).catch(() => {});
      }
      const url = typeof data?.url === 'string' ? data.url : null;
      router.push(mobileHref(url) as never);
    });
    return () => sub.remove();
  }, []);
}
