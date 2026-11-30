/**
 * When a streamed reply is long enough to speak, start TTS before the chat
 * turn finishes. Keep in sync with apps/web/src/features/chat/speechPrefetch.ts
 * and supabase/functions/synthesize-speech/speechText.ts MAX_TTS_CHARS.
 */

export const SPEECH_PREFETCH_MAX_CHARS = 200;
export const SPEECH_PREFETCH_MIN_CHARS = 40;

export function shouldPrefetchSpeech(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length >= SPEECH_PREFETCH_MAX_CHARS) return true;
  if (trimmed.length < SPEECH_PREFETCH_MIN_CHARS) return false;
  return /[.!?]["')\]]*$/.test(trimmed);
}
