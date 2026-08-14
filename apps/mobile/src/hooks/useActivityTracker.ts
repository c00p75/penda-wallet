import { useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useAuthStore } from '@/src/store/authStore';
import { bumpLastActive } from '@/src/api/profile';

/**
 * Bump the server-side last_active_at whenever the mobile app is in the
 * foreground under an authenticated session. The RPC self-throttles to a
 * 15-minute interval, so calling it on every AppState transition is cheap.
 * This is what feeds the re-engagement cron: without it, we'd nag users who
 * are actively using the app on mobile.
 */
export function useActivityTracker() {
  const userId = useAuthStore((s) => s.session?.user.id ?? null);
  const lastBumpRef = useRef(0);

  useEffect(() => {
    if (!userId) return;

    async function bump() {
      const nowMs = Date.now();
      // Extra client-side guard so we don't spam the RPC when AppState
      // fires several change events for the same wake.
      if (nowMs - lastBumpRef.current < 60_000) return;
      lastBumpRef.current = nowMs;
      try {
        await bumpLastActive();
      } catch {
        // Silent: this is best-effort telemetry, not a user-visible action.
      }
    }

    void bump();

    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') {
        void bump();
      }
    });

    return () => sub.remove();
  }, [userId]);
}
