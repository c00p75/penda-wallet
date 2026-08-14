import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { synthesizeSpeech } from './api'

const SPEECH_CLIENT_TIMEOUT_MS = 12_000

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type: mimeType })
}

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
 * base64 audio would bloat it well past what's worth keeping across reloads).
 */
export function useSpeechPlayback() {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const cacheRef = useRef<Map<string, string>>(new Map()) // messageId -> object URL
  const abortRef = useRef<AbortController | null>(null)
  const requestIdRef = useRef(0)
  const [speakingId, setSpeakingId] = useState<string | null>(null)
  const [loadingId, setLoadingId] = useState<string | null>(null)

  const stop = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    requestIdRef.current += 1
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

  /** Resolves once playback ends (or fails) so callers can sequence after it. */
  const speak = useCallback(
    async (messageId: string, text: string, personality: string): Promise<void> => {
      stop()
      if (!text.trim()) return

      let url = cacheRef.current.get(messageId)
      if (!url) {
        const abort = new AbortController()
        abortRef.current = abort
        const requestId = requestIdRef.current
        const timer = window.setTimeout(() => abort.abort(), SPEECH_CLIENT_TIMEOUT_MS)
        setLoadingId(messageId)
        try {
          const { audio, mimeType } = await synthesizeSpeech(text, personality, abort.signal)
          if (requestId !== requestIdRef.current || abort.signal.aborted) return
          url = URL.createObjectURL(base64ToBlob(audio, mimeType))
          cacheRef.current.set(messageId, url)
        } catch (error) {
          if (requestId !== requestIdRef.current) return
          if (isAbortError(error)) {
            toast.error("Couldn't play that just now.")
            return
          }
          console.error('Speech synthesis failed:', error instanceof Error ? error.message : error)
          toast.error("Couldn't play that just now.")
          return
        } finally {
          window.clearTimeout(timer)
          if (requestId === requestIdRef.current) {
            setLoadingId((id) => (id === messageId ? null : id))
          }
        }
      }

      if (!url) return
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
    [stop],
  )

  useEffect(() => () => reset(), [reset])

  return { speak, stop, reset, speakingId, loadingId }
}
