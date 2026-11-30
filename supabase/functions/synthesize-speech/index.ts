import { createClient } from 'npm:@supabase/supabase-js@2'
import { GoogleGenAI, Modality } from 'npm:@google/genai@2.11.0'
import type { Database } from '../_shared/database.types.ts'
import { corsHeadersFor } from '../_shared/cors.ts'
import { checkRateLimits } from '../_shared/rateLimit.ts'
import { PERSONALITY_VOICES, resolvePersonality } from '../_shared/personas.ts'
import { hedgeFirst } from './hedge.ts'
import { base64ToBytes, bytesToBase64, pcmToWavBytes } from './wav.ts'
import { truncateForSpeech } from './speechText.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!
const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY')!
const GROQ_API_KEY = Deno.env.get('GROQ_API_KEY')!
const ELEVENLABS_API_KEY = Deno.env.get('ELEVENLABS_API_KEY')

const GEMINI_TTS_MODEL = 'gemini-3.1-flash-tts-preview'
const GROQ_TTS_MODEL = 'canopylabs/orpheus-v1-english'
const ELEVENLABS_MODEL = 'eleven_flash_v2_5'
const PROVIDER_TIMEOUT_MS = 6_000
// Start Gemini if Groq hasn't returned yet. Sequential 8s+8s fallbacks used
// to outrun the 12s client timeout, leaving the play spinner spinning.
const HEDGE_MS = 1_200

// Same free-hero philosophy as transcribe-voice (roadmap bet 9): ungated, but
// rate-limited since audio generation costs more than a text turn.
const SPEECH_RATE_LIMITS = {
  burst: { maxRequests: 20, windowMinutes: 5 },
  daily: { maxRequests: 150, windowMinutes: 60 * 24 },
}

interface SpeechResult {
  bytes: Uint8Array
  mimeType: string
  provider: 'gemini' | 'groq' | 'elevenlabs'
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    promise.finally(() => {
      if (timer != null) clearTimeout(timer)
    }),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
    }),
  ])
}

function geminiPcmBase64(response: {
  data?: unknown
  candidates?: Array<{
    content?: {
      parts?: Array<{ inlineData?: { data?: string }; inline_data?: { data?: string } }>
    }
  }>
}): string {
  const parts = response.candidates?.[0]?.content?.parts ?? []
  for (const part of parts) {
    const data = part.inlineData?.data ?? part.inline_data?.data
    if (typeof data === 'string' && data) return data
  }
  if (typeof response.data === 'string' && response.data) return response.data
  throw new Error('Gemini TTS returned no audio data')
}

async function synthesizeWithGemini(text: string, voiceName: string): Promise<SpeechResult> {
  const genAI = new GoogleGenAI({ apiKey: GEMINI_API_KEY })
  const response = await withTimeout(
    genAI.models.generateContent({
      model: GEMINI_TTS_MODEL,
      contents: [{ role: 'user', parts: [{ text }] }],
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
      },
    }),
    PROVIDER_TIMEOUT_MS,
    'Gemini TTS',
  )

  const pcm = base64ToBytes(geminiPcmBase64(response))
  return { bytes: pcmToWavBytes(pcm), mimeType: 'audio/wav', provider: 'gemini' }
}

async function synthesizeWithGroq(text: string, voice: string): Promise<SpeechResult> {
  const res = await fetch('https://api.groq.com/openai/v1/audio/speech', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${GROQ_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: GROQ_TTS_MODEL,
      input: text,
      voice: voice.toLowerCase(),
      response_format: 'wav',
    }),
    signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
  })
  if (!res.ok) {
    throw new Error(`Groq TTS error ${res.status}: ${await res.text()}`)
  }
  return { bytes: new Uint8Array(await res.arrayBuffer()), mimeType: 'audio/wav', provider: 'groq' }
}

async function synthesizeWithElevenLabs(text: string, voiceId: string): Promise<SpeechResult> {
  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_22050_32`,
    {
      method: 'POST',
      headers: {
        'xi-api-key': ELEVENLABS_API_KEY!,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text, model_id: ELEVENLABS_MODEL }),
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    },
  )
  if (!res.ok) {
    throw new Error(`ElevenLabs TTS error ${res.status}: ${await res.text()}`)
  }
  return { bytes: new Uint8Array(await res.arrayBuffer()), mimeType: 'audio/mpeg', provider: 'elevenlabs' }
}

async function synthesizeSpeech(text: string, personality: string): Promise<SpeechResult> {
  const resolved = resolvePersonality(personality)
  const voices = PERSONALITY_VOICES[resolved] ?? PERSONALITY_VOICES.balanced_coach!

  // Groq is usually fastest. Hedge Gemini so a stalled Orpheus call doesn't
  // sit for the full provider timeout before we even try the backup.
  try {
    return await hedgeFirst(
      () => synthesizeWithGroq(text, voices.groq),
      () => synthesizeWithGemini(text, voices.gemini),
      HEDGE_MS,
    )
  } catch (error) {
    console.error('Groq and Gemini TTS failed:', error instanceof Error ? error.message : error)
  }

  if (ELEVENLABS_API_KEY) {
    return await synthesizeWithElevenLabs(text, voices.elevenlabs)
  }

  throw new Error('All speech providers failed')
}

Deno.serve(async (req) => {
  const cors = corsHeadersFor(req)
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: cors })
  }
  const respond = (body: unknown, status = 200) => jsonResponse(body, cors, status)

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return respond({ error: 'Missing Authorization header' }, 401)
    }

    const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    })
    const token = authHeader.replace('Bearer ', '')
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser(token)

    if (userError || !user) {
      return respond({ error: 'Invalid or expired session' }, 401)
    }

    const limitMessage = await checkRateLimits(supabase, user.id, 'synthesize-speech', SPEECH_RATE_LIMITS)
    if (limitMessage) {
      return respond({ error: limitMessage }, 429)
    }

    const body = await req.json().catch(() => null)
    const text = typeof body?.text === 'string' ? body.text.trim() : ''
    const personality = typeof body?.personality === 'string' ? body.personality : undefined

    if (!text) {
      return respond({ error: 'text is required' }, 400)
    }

    const result = await synthesizeSpeech(truncateForSpeech(text), personality ?? 'balanced_coach')
    return wantsBinaryAudio(req) ? audioResponse(result, cors) : jsonAudioResponse(result, cors)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    return respond({ error: 'Something went wrong on our side. Please try again.' }, 500)
  }
})

function jsonResponse(body: unknown, cors: Record<string, string>, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  })
}

/** New clients send Accept: audio/*. supabase.functions.invoke does not, so default JSON. */
function wantsBinaryAudio(req: Request): boolean {
  const accept = req.headers.get('Accept') ?? ''
  return /\baudio\//i.test(accept)
}

function jsonAudioResponse(result: SpeechResult, cors: Record<string, string>) {
  return jsonResponse(
    { audio: bytesToBase64(result.bytes), mimeType: result.mimeType, provider: result.provider },
    cors,
    200,
  )
}

function audioResponse(result: SpeechResult, cors: Record<string, string>) {
  const copy = new Uint8Array(result.bytes.byteLength)
  copy.set(result.bytes)
  return new Response(copy.buffer, {
    status: 200,
    headers: {
      ...cors,
      'Content-Type': result.mimeType,
      'Cache-Control': 'no-store',
    },
  })
}
