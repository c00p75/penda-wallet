/**
 * First-run onboarding is user-anchored: once profiles.onboarding_completed_at
 * is set, creating pockets or extra money accounts must not reopen it.
 * Walkthrough storage is only for resuming the current step, not the gate.
 */

export function shouldShowFirstRunOnboarding(input: {
  onboardingCompletedAt: string | null | undefined
}): boolean {
  return !input.onboardingCompletedAt
}

export function shouldShowCreateMoneyAccountLite(input: {
  onboardingCompletedAt: string | null | undefined
  moneyAccountCount: number
}): boolean {
  return !!input.onboardingCompletedAt && input.moneyAccountCount === 0
}
