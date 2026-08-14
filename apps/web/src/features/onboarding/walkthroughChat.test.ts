import { describe, expect, it } from 'vitest'
import { buildBalanceOpener, buildLogOpener } from './walkthroughChat'

const NO_EM_DASH = /^[^—]*$/

describe('walkthrough openers', () => {
  describe('buildLogOpener', () => {
    it('introduces the persona and sells the "just talk" promise', () => {
      const opener = buildLogOpener({
        personality: 'balanced_coach',
        currency: 'USD',
      })
      expect(opener).toContain('Amara')
      expect(opener.toLowerCase()).toContain('no spreadsheets')
      expect(opener.toLowerCase()).not.toContain('goal')
      expect(opener.toLowerCase()).not.toContain('budget')
      expect(opener.toLowerCase()).not.toContain('plan')
    })

    it('speaks in character', () => {
      const opener = buildLogOpener({
        personality: 'drill_sergeant',
        currency: 'USD',
      })
      expect(opener).toContain('Sarge')
      expect(opener.toLowerCase()).toContain('blunt')
    })

    it('guides with a concrete, currency-aware example', () => {
      expect(
        buildLogOpener({ personality: 'balanced_coach', currency: 'USD' }),
      ).toContain('$4')
      expect(
        buildLogOpener({ personality: 'balanced_coach', currency: 'ZMW' }),
      ).toMatch(/K4/)
    })

    it('never uses an em dash', () => {
      expect(
        buildLogOpener({
          personality: 'angry_mom',
          currency: 'USD',
        }),
      ).toMatch(NO_EM_DASH)
    })
  })

  describe('buildBalanceOpener', () => {
    it('sells trust and asks for the real balance with an example', () => {
      const opener = buildBalanceOpener('USD')
      expect(opener.toLowerCase()).toContain('safe-to-spend')
      expect(opener).toContain('$1,200')
      expect(opener.toLowerCase()).toContain('pocket')
      expect(opener).toContain('$134 in Airtel')
      expect(opener.toLowerCase()).not.toContain('goal')
      expect(opener.toLowerCase()).not.toContain('budget')
    })

    it('never uses an em dash', () => {
      expect(buildBalanceOpener('USD')).toMatch(NO_EM_DASH)
    })
  })
})
