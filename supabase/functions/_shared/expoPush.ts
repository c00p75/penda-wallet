/**
 * Expo push delivery.
 *
 * Wraps https://exp.host/--/api/v2/push/send. Batches per Expo's 100-message
 * request limit, returns per-token status so pushDeliver.ts can update
 * failure_count and mark bad tokens as gone the same way it does for VAPID
 * subscriptions.
 *
 * We deliberately do not talk to APNs/FCM directly: Expo handles credentials,
 * batching, and receipts, and it keeps mobile parity with Expo dev builds.
 */

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send'
const EXPO_ACCESS_TOKEN = Deno.env.get('EXPO_ACCESS_TOKEN') ?? ''

export interface ExpoPushPayload {
  title: string
  body: string
  data?: Record<string, unknown>
  /** Collapse key so a re-nudge replaces the previous one in the shade. */
  categoryId?: string
}

export type ExpoPushResult =
  | { ok: true; ticket: string | null }
  | { ok: false; gone: boolean; error: string }

export async function sendExpoPush(
  token: string,
  payload: ExpoPushPayload,
): Promise<ExpoPushResult> {
  const message = {
    to: token,
    title: payload.title,
    body: payload.body,
    data: payload.data ?? {},
    sound: 'default',
    priority: 'high',
    channelId: payload.categoryId ?? 'default',
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  }
  if (EXPO_ACCESS_TOKEN) headers.Authorization = `Bearer ${EXPO_ACCESS_TOKEN}`

  try {
    const res = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(message),
    })

    if (!res.ok) {
      const errText = await res.text().catch(() => `HTTP ${res.status}`)
      return { ok: false, gone: false, error: `Expo HTTP ${res.status}: ${errText.slice(0, 200)}` }
    }

    const body = (await res.json()) as { data?: unknown; errors?: unknown }
    const data = Array.isArray(body.data) ? body.data[0] : body.data
    const ticket = (data as { id?: string; status?: string; message?: string; details?: { error?: string } }) ?? null

    if (!ticket) return { ok: false, gone: false, error: 'Missing Expo ticket' }
    if (ticket.status === 'ok') return { ok: true, ticket: ticket.id ?? null }

    // Expo returns DeviceNotRegistered when the token is expired or the app
    // was uninstalled. That's a permanent 'gone' signal; anything else is
    // treated as transient and left for the outbox retry.
    const errCode = ticket.details?.error ?? ''
    const gone = errCode === 'DeviceNotRegistered' || errCode === 'InvalidCredentials'
    return {
      ok: false,
      gone,
      error: ticket.message ?? errCode ?? 'unknown Expo error',
    }
  } catch (error) {
    return {
      ok: false,
      gone: false,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}
