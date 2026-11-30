import { useCallback, useEffect, useRef, useState } from 'react';
import { Audio } from 'expo-av';
import { File, Paths } from 'expo-file-system';
import { synthesizeSpeech } from '@/src/api/chat';

const SPEECH_CLIENT_TIMEOUT_MS = 12_000;

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

function extensionFor(mimeType: string): string {
  return mimeType.includes('mpeg') || mimeType.includes('mp3') ? 'mp3' : 'wav';
}

/**
 * Speaks an assistant reply aloud, one persona voice per message. expo-av's
 * Sound can't reliably play base64 data URIs across both platforms, so the
 * synthesized audio is written to a cache file once and played from there.
 * Cached per message id for the life of the sheet, never persisted alongside
 * the chat store.
 */
export function useSpeechPlayback() {
  const soundRef = useRef<Audio.Sound | null>(null);
  const cacheRef = useRef<Map<string, string>>(new Map()); // messageId -> file uri
  const inflightRef = useRef<Map<string, Promise<string | null>>>(new Map());
  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const activeIdRef = useRef<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);

  const stop = useCallback(async () => {
    abortRef.current?.abort();
    abortRef.current = null;
    requestIdRef.current += 1;
    activeIdRef.current = null;
    inflightRef.current.clear();
    const sound = soundRef.current;
    soundRef.current = null;
    setSpeakingId(null);
    setLoadingId(null);
    if (sound) {
      try {
        await sound.stopAsync();
      } catch {
        /* already stopped/unloaded */
      }
      await sound.unloadAsync().catch(() => {});
    }
  }, []);

  const reset = useCallback(() => {
    void stop();
    cacheRef.current.forEach((uri) => {
      try {
        new File(uri).delete();
      } catch {
        /* already gone */
      }
    });
    cacheRef.current.clear();
  }, [stop]);

  const ensureAudio = useCallback((messageId: string, text: string, personality: string) => {
    const cached = cacheRef.current.get(messageId);
    if (cached) return Promise.resolve(cached);

    const existing = inflightRef.current.get(messageId);
    if (existing) return existing;

    const abort = new AbortController();
    abortRef.current = abort;
    const requestId = requestIdRef.current;
    const pending = (async () => {
      const timer = setTimeout(() => abort.abort(), SPEECH_CLIENT_TIMEOUT_MS);
      setLoadingId(messageId);
      try {
        const { audio, mimeType } = await synthesizeSpeech(text, personality, abort.signal);
        if (requestId !== requestIdRef.current || abort.signal.aborted) return null;
        const file = new File(Paths.cache, `penda-speech-${messageId}.${extensionFor(mimeType)}`);
        file.write(new Uint8Array(audio));
        cacheRef.current.set(messageId, file.uri);
        return file.uri;
      } catch (error) {
        if (requestId !== requestIdRef.current || isAbortError(error)) return null;
        console.error('Speech synthesis failed:', error instanceof Error ? error.message : error);
        throw error;
      } finally {
        clearTimeout(timer);
        if (requestId === requestIdRef.current) {
          setLoadingId((id) => (id === messageId ? null : id));
        }
        inflightRef.current.delete(messageId);
      }
    })();
    inflightRef.current.set(messageId, pending);
    return pending;
  }, []);

  /** Start synthesizing without playing, so voice turns can overlap TTS with the chat stream. */
  const prepare = useCallback(
    async (messageId: string, text: string, personality: string): Promise<void> => {
      if (!text.trim()) return;
      try {
        await ensureAudio(messageId, text, personality);
      } catch {
        /* speak() surfaces the error if playback is still wanted */
      }
    },
    [ensureAudio],
  );

  /** Resolves once playback ends (or fails) so callers can sequence after it. */
  const speak = useCallback(
    async (messageId: string, text: string, personality: string): Promise<void> => {
      if (!text.trim()) return;
      if (activeIdRef.current && activeIdRef.current !== messageId) await stop();
      activeIdRef.current = messageId;

      let fileUri: string | null = null;
      try {
        fileUri = await ensureAudio(messageId, text, personality);
      } catch {
        return;
      }
      if (!fileUri || activeIdRef.current !== messageId) return;

      // Recording leaves the session in record mode; flip back so playback
      // reliably comes out the speaker instead of staying silent.
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true });

      setSpeakingId(messageId);
      await new Promise<void>((resolve) => {
        Audio.Sound.createAsync({ uri: fileUri! }, { shouldPlay: true }, (status) => {
          if (!status.isLoaded) return;
          if (status.didJustFinish) resolve();
        })
          .then(({ sound }) => {
            soundRef.current = sound;
          })
          .catch(() => resolve());
      });
      setSpeakingId((id) => (id === messageId ? null : id));
    },
    [ensureAudio, stop],
  );

  useEffect(() => () => reset(), [reset]);

  return { speak, prepare, stop, reset, speakingId, loadingId };
}
