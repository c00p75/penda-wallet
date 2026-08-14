import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/**
 * User's device-level intent for native push. Defaults to null (unasked) so we
 * can show a first-run onboarding prompt without ambiguity. On explicit yes
 * we register with Expo and upsert the token; on no we skip and delete any
 * previously stored token.
 */
interface PushState {
  enabled: boolean | null;
  setEnabled: (enabled: boolean) => void;
}

export const usePushStore = create<PushState>()(
  persist(
    (set) => ({
      enabled: null,
      setEnabled: (enabled) => set({ enabled }),
    }),
    {
      name: 'penda-push-intent',
      storage: createJSONStorage(() => AsyncStorage),
    },
  ),
);
