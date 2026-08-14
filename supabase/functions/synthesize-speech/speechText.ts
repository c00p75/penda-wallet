/** Groq Orpheus rejects inputs over 200 characters, so every provider shares this cap. */
export const MAX_TTS_CHARS = 200

/**
 * Keep replies speakable: caps latency/cost and avoids reading a multi-paragraph
 * tool summary aloud. Prefer a sentence boundary inside the limit.
 */
export function truncateForSpeech(text: string, maxChars = MAX_TTS_CHARS): string {
  const trimmed = text.trim()
  if (trimmed.length <= maxChars) return trimmed
  const window = trimmed.slice(0, maxChars)
  const sentence = Math.max(
    window.lastIndexOf('. '),
    window.lastIndexOf('! '),
    window.lastIndexOf('? '),
    window.lastIndexOf('.\n'),
  )
  if (sentence >= 40) return window.slice(0, sentence + 1).trim()
  const lastSpace = window.lastIndexOf(' ')
  return (lastSpace > 0 ? window.slice(0, lastSpace) : window).trim()
}
