import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { supabase } from '@/src/lib/supabase';

/**
 * Ask for notification permission (iOS explicit prompt / Android auto-granted
 * on API 32-, prompt on 33+), fetch an Expo push token, and upsert it into
 * expo_push_tokens.
 *
 * Requires the EAS project ID to be set in app.json (`extra.eas.projectId`).
 * On simulators the token call throws; caller should handle by messaging the
 * user that push only works on a real device.
 */
export async function registerForExpoPush(userId: string): Promise<
  | { ok: true; token: string; platform: 'ios' | 'android' }
  | { ok: false; reason: 'denied' | 'not_supported' | 'no_project_id' | 'error'; message?: string }
> {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') {
    return { ok: false, reason: 'not_supported', message: 'Native push is mobile only.' };
  }

  const projectId =
    (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ??
    (Constants.easConfig as { projectId?: string } | undefined)?.projectId;

  if (!projectId || projectId === 'REPLACE_WITH_EAS_PROJECT_ID') {
    return {
      ok: false,
      reason: 'no_project_id',
      message:
        'EAS project ID is not configured. Run `eas init` and update app.json extra.eas.projectId.',
    };
  }

  const existing = await Notifications.getPermissionsAsync();
  let status = existing.status;
  if (status !== 'granted') {
    const request = await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowBadge: true, allowSound: true },
    });
    status = request.status;
  }
  if (status !== 'granted') {
    return { ok: false, reason: 'denied', message: 'Notification permission was not granted.' };
  }

  // Android requires an explicit channel before notifications will show.
  if (Platform.OS === 'android') {
    try {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'General',
        importance: Notifications.AndroidImportance.DEFAULT,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#5B4FE8',
      });
    } catch {
      // Non-fatal; channel may already exist.
    }
  }

  try {
    const tokenResult = await Notifications.getExpoPushTokenAsync({ projectId });
    const token = tokenResult.data;
    if (!token) {
      return { ok: false, reason: 'error', message: 'Empty push token returned.' };
    }

    const platform = Platform.OS as 'ios' | 'android';
    const deviceName =
      typeof Constants.deviceName === 'string' ? Constants.deviceName.slice(0, 120) : null;
    const appVersion = Constants.expoConfig?.version ?? null;

    const { error } = await supabase.from('expo_push_tokens').upsert(
      {
        user_id: userId,
        token,
        platform,
        device_name: deviceName,
        app_version: appVersion,
        last_seen_at: new Date().toISOString(),
        failure_count: 0,
        disabled_at: null,
      },
      { onConflict: 'token' },
    );
    if (error) return { ok: false, reason: 'error', message: error.message };

    const timezone = (() => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
      } catch {
        return null;
      }
    })();
    await supabase
      .from('profiles')
      .update({ notification_opt_in: true, ...(timezone ? { timezone } : {}) })
      .eq('id', userId);

    return { ok: true, token, platform };
  } catch (error) {
    return {
      ok: false,
      reason: 'error',
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Remove this device's token and turn off push for the user if it was the last one. */
export async function unregisterExpoPush(userId: string): Promise<void> {
  try {
    const projectId =
      (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ??
      (Constants.easConfig as { projectId?: string } | undefined)?.projectId;

    if (projectId && projectId !== 'REPLACE_WITH_EAS_PROJECT_ID') {
      try {
        const tokenResult = await Notifications.getExpoPushTokenAsync({ projectId });
        const token = tokenResult.data;
        if (token) {
          await supabase.from('expo_push_tokens').delete().eq('token', token);
        }
      } catch {
        // Ignore token fetch errors on unregister; we still try to clean up rows below.
      }
    }
  } catch {
    // Ignore
  }

  // If no active devices remain, drop the master opt-in.
  const { count } = await supabase
    .from('expo_push_tokens')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .is('disabled_at', null);

  if ((count ?? 0) === 0) {
    const { count: webCount } = await supabase
      .from('push_subscriptions')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .is('disabled_at', null);
    if ((webCount ?? 0) === 0) {
      await supabase.from('profiles').update({ notification_opt_in: false }).eq('id', userId);
    }
  }
}
