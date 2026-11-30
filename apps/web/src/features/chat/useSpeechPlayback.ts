import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { synthesizeSpeech } from './api'

const SPEECH_CLIENT_TIMEOUT_MS = 12_000

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  )
}

/**
 * Speaks an assistant reply aloud, one persona voice per message. Audio is
 * synthesized lazily and cached in-memory per message id for the life of the
 * sheet, never persisted (the message list itself is localStorage-persisted,
 * audio blobs would bloat it well past what's worth keeping across reloads).
 */
export function useSpeechPlayback() {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const cacheRef = useRef<Map<string, string>>(new Map()) // messageId -> object URL
  const inflightRef = useRef<Map<string, Promise<string | null>>>(new Map())
  const abortRef = useRef<AbortController | null>(null)
  const requestIdRef = useRef(0)
  const activeIdRef = useRef<string | null>(null)
  const [speakingId, setSpeakingId] = useState<string | null>(null)
  const [loadingId, setLoadingId] = useState<string | null>(null)

  const stop = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    requestIdRef.current += 1
    activeIdRef.current = null
    inflightRef.current.clear()
    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current.onended = null
      audioRef.current.onerror = null
      audioRef.current = null
    }
    setSpeakingId(null)
    setLoadingId(null)
  }, [])

  const reset = useCallback(() => {
    stop()
    cacheRef.current.forEach((url) => URL.revokeObjectURL(url))
    cacheRef.current.clear()
  }, [stop])

  const ensureAudio = useCallback((messageId: string, text: string, personality: string) => {
    const cached = cacheRef.current.get(messageId)
    if (cached) return Promise.resolve(cached)

    const existing = inflightRef.current.get(messageId)
    if (existing) return existing

    const abort = new AbortController()
    abortRef.current = abort
    const requestId = requestIdRef.current
    const pending = (async () => {
      const timer = window.setTimeout(() => abort.abort(), SPEECH_CLIENT_TIMEOUT_MS)
      setLoadingId(messageId)
      try {
        const { audio, mimeType } = await synthesizeSpeech(text, personality, abort.signal)
        if (requestId !== requestIdRef.current || abort.signal.aborted) return null
        const blob = audio.type ? audio : new Blob([audio], { type: mimeType })
        const url = URL.createObjectURL(blob)
        cacheRef.current.set(messageId, url)
        return url
      } catch (error) {
        if (requestId !== requestIdRef.current || isAbortError(error)) return null
        console.error('Speech synthesis failed:', error instanceof Error ? error.message : error)
        throw error
      } finally {
        window.clearTimeout(timer)
        if (requestId === requestIdRef.current) {
          setLoadingId((id) => (id === messageId ? null : id))
        }
        inflightRef.current.delete(messageId)
      }
    })()
    inflightRef.current.set(messageId, pending)
    return pending
  }, [])

  /** Start synthesizing without playing, so voice turns can overlap TTS with the chat stream. */
  const prepare = useCallback(
    async (messageId: string, text: string, personality: string): Promise<void> => {
      if (!text.trim()) return
      try {
        await ensureAudio(messageId, text, personality)
      } catch {
        /* speak() surfaces the error if playback is still wanted */
      }
    },
    [ensureAudio],
  )

  /** Resolves once playback ends (or fails) so callers can sequence after it. */
  const speak = useCallback(
    async (messageId: string, text: string, personality: string): Promise<void> => {
      if (!text.trim()) return
      if (activeIdRef.current && activeIdRef.current !== messageId) stop()
      activeIdRef.current = messageId

      let url: string | null = null
      try {
        url = await ensureAudio(messageId, text, personality)
      } catch {
        if (activeIdRef.current === messageId) toast.error("Couldn't play that just now.")
        return
      }
      if (!url) {
        if (activeIdRef.current === messageId) toast.error("Couldn't play that just now.")
        return
      }
      if (activeIdRef.current !== messageId) return

      const el = new Audio(url)
      audioRef.current = el
      setSpeakingId(messageId)
      await new Promise<void>((resolve) => {
        el.onended = () => resolve()
        el.onerror = () => resolve()
        el.play().catch(() => resolve())
      })
      if (audioRef.current === el) {
        audioRef.current = null
        setSpeakingId((id) => (id === messageId ? null : id))
      }
    },
    [ensureAudio, stop],
  )

  useEffect(() => () => reset(), [reset])

  return { speak, prepare, stop, reset, speakingId, loadingId }
}
