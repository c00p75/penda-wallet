import { describe, expect, it } from 'vitest'
import { shouldShowCreateMoneyAccountLite, shouldShowFirstRunOnboarding } from './onboardingGate'

describe('shouldShowFirstRunOnboarding', () => {
  it('shows for brand-new users', () => {
    expect(shouldShowFirstRunOnboarding({ onboardingCompletedAt: null })).toBe(true)
  })

  it('keeps first-run open until completed, even without local walkthrough state', () => {
    expect(shouldShowFirstRunOnboarding({ onboardingCompletedAt: null })).toBe(true)
  })

  it('never reopens after onboarding_completed_at is set', () => {
    expect(shouldShowFirstRunOnboarding({ onboardingCompletedAt: '2026-07-01T00:00:00Z' })).toBe(false)
  })
})

describe('shouldShowCreateMoneyAccountLite', () => {
  it('shows a light create when onboarded but account-less', () => {
    expect(
      shouldShowCreateMoneyAccountLite({
        onboardingCompletedAt: '2026-07-01T00:00:00Z',
        moneyAccountCount: 0,
      }),
    ).toBe(true)
  })

  it('hides when accounts exist', () => {
    expect(
      shouldShowCreateMoneyAccountLite({
        onboardingCompletedAt: '2026-07-01T00:00:00Z',
        moneyAccountCount: 1,
      }),
    ).toBe(false)
  })
})
