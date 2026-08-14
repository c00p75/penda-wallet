import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { truncateForSpeech } from './speechText.ts'

Deno.test('truncateForSpeech keeps short text intact', () => {
  assertEquals(truncateForSpeech('Hi, I am Bobo.'), 'Hi, I am Bobo.')
})

Deno.test('truncateForSpeech cuts at a sentence inside the cap', () => {
  const first = 'Hi there! I am Bobo, your money companion inside Penda.'
  const rest = ' ' + 'This extra sentence should not be spoken because it makes the clip too long. '.repeat(4)
  const out = truncateForSpeech(first + rest, 80)
  assertEquals(out.endsWith('.'), true)
  assertEquals(out.startsWith('Hi there!'), true)
  assertEquals(out.length <= 80, true)
  assertEquals(out.includes('extra sentence'), false)
})

Deno.test('truncateForSpeech falls back to a word boundary', () => {
  const out = truncateForSpeech('abcdefghijklmnopqrstuvwxyz abcdefghijklmnopqrstuvwxyz', 30)
  assertEquals(out, 'abcdefghijklmnopqrstuvwxyz')
})
