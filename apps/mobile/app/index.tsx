import { Redirect } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { shouldShowCreateMoneyAccountLite, shouldShowFirstRunOnboarding } from '@penda/money-core';
import { LoadingView } from '@/src/components/ui';
import { useAuthStore } from '@/src/store/authStore';
import { fetchWallets } from '@/src/api/wallets';
import { fetchProfile } from '@/src/api/profile';

export default function Index() {
  const session = useAuthStore((s) => s.session);
  const isLoading = useAuthStore((s) => s.isLoading);
  const userId = session?.user.id;

  const { data: wallets, isLoading: walletsLoading } = useQuery({
    queryKey: ['wallets', userId],
    queryFn: () => fetchWallets(userId!),
    enabled: !!userId,
  });

  const { data: profile, isLoading: profileLoading } = useQuery({
    queryKey: ['profile', userId],
    queryFn: () => fetchProfile(userId!),
    enabled: !!userId,
  });

  if (isLoading) return null;
  if (!session) return <Redirect href="/login" />;
  if (walletsLoading || profileLoading) return <LoadingView label="Loading your money accounts…" />;

  const moneyAccountCount = wallets?.length ?? 0;

  if (profile && shouldShowFirstRunOnboarding({ onboardingCompletedAt: profile.onboarding_completed_at })) {
    return <Redirect href="/onboarding" />;
  }
  if (
    profile &&
    shouldShowCreateMoneyAccountLite({
      onboardingCompletedAt: profile.onboarding_completed_at,
      moneyAccountCount,
    })
  ) {
    return <Redirect href="/onboarding" />;
  }
  if (moneyAccountCount === 0) return <Redirect href="/onboarding" />;
  return <Redirect href="/(tabs)" />;
}
