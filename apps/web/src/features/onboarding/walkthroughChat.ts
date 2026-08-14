import { currencySymbol } from '@/lib/currencies'
import {
  personalityMeta,
  resolveAiPersonality,
  type AiPersonality,
} from '@/features/profile/types'

/**
 * Penda-speaks-first openers for the onboarding walkthrough. Each one does the
 * same three jobs: sell (why Penda is worth it), guide (exactly what to say
 * next, with an example), and ask for the one piece of data that step needs.
 * They render instantly as local assistant bubbles, so the first impression
 * never waits on a model round-trip, then the user's reply is handled live.
 *
 * Keep the voice warm and plain. Never use the em dash character.
 */

export interface LogOpenerInput {
  personality: AiPersonality | string
  currency: string
}

/** Short in-character beat before the shared "just talk" pitch. */
function personaVoiceBeat(personality: AiPersonality | string): string {
  switch (resolveAiPersonality(personality)) {
    case 'drill_sergeant':
      return 'I keep it blunt and keep you moving.'
    case 'analyst':
      return 'I stick to the numbers and cut the fluff.'
    case 'hustler':
      return 'I care about growth, earning more, not just spending less.'
    case 'angry_mom':
      return "I'll love you and still call out the takeout habit."
    case 'funny_comedian':
      return "I'll crack jokes, and still get the point across."
    case 'balanced_coach':
    default:
      return "I'm warm, steady, and here to keep you on track."
  }
}

/** Step 1 of the chat: welcome, sell the "just talk to me" promise, log a purchase. */
export function buildLogOpener(input: LogOpenerInput): string {
  const { currency } = input
  const persona = personalityMeta(input.personality)
  const sym = currencySymbol(currency)

  return (
    `Hi, I'm ${persona.name}, your money companion inside Penda. ${personaVoiceBeat(input.personality)} ` +
    `Here's the whole idea: ` +
    `you just talk to me like a friend, and I keep your money organized behind the scenes. ` +
    `No spreadsheets, no forms, no receipts to file. Let's try it right now. ` +
    `Tell me one thing you spent recently, like "coffee ${sym}4" or "groceries ${sym}60", ` +
    `and I'll sort the category, the date, and start tracking your balance for you.`
  )
}

/** Step 2 of the chat: celebrate the first log, sell trust, ask for the real balance. */
export function buildBalanceOpener(currency: string): string {
  const sym = currencySymbol(currency)
  return (
    `Nice, that's logged and categorized already. Easier than a spreadsheet, right? ` +
    `Now the numbers that make everything else trustworthy: what do you actually have right now? ` +
    `One total is fine, like "${sym}1,200" or "about 350". ` +
    `Or split it by where it lives, like "${sym}134 in Airtel, ${sym}577 in Zanaco, ${sym}7 cash". ` +
    `I'll add a pocket for each source you name, and lock those in as your starting balances ` +
    `so your safe-to-spend is always real, not a guess.`
  )
}
