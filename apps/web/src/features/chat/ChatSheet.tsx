import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  ChevronRight,
  History,
  Loader2,
  Maximize2,
  NotebookText,
  Send,
  SquarePen,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { Camera, Microphone, Stop } from '@/components/icons/product'
import { toast } from 'sonner'
import {
  fetchAiPendingAction,
  softDeleteCreatedTransaction,
  undoAiAction,
  undoCreatedEntity,
  undoSoftDeletedTransaction,
} from '@/features/audit/api'
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { currencySymbol } from '@/lib/currencies'
import { formatMoney } from '@/lib/money'
import { useKeyboardInset } from '@/lib/useKeyboardInset'
import { useCloseOnBack } from '@/lib/useCloseOnBack'
import { supabase } from '@/lib/supabase/client'
import { enqueueAiConfirm, enqueueChatMessage } from '@/pwa/offlineQueue'
import { useAuthStore } from '@/store/authStore'
import { useProfile } from '@/features/profile/hooks'
import { AiSettingsSheet } from '@/features/profile/AiSettingsSheet'
import { PersonaAvatar } from '@/features/profile/PersonaAvatar'
import { personaPortraitSrc } from '@/features/profile/personaPortraits'
import { personalityMeta, type ActiveAiPersonality } from '@/features/profile/types'
import { useCategories } from '@/features/categories/hooks'
import { defaultAccountId, useAccounts } from '@/features/accounts/hooks'
import { useEntitlement } from '@/features/entitlements/hooks'
import { PaywallSheet } from '@/features/entitlements/PaywallSheet'
import type { PremiumFeature } from '@/features/entitlements/types'
import { useUploadReceipt } from '@/features/receipts/hooks'
import { BudgetForm } from '@/features/budgets/BudgetForm'
import { useDeleteBudget, useUpdateBudget } from '@/features/budgets/hooks'
import type { Budget, BudgetInput } from '@/features/budgets/types'
import { DebtForm } from '@/features/debts/DebtForm'
import { useArchiveDebt, useUpdateDebt } from '@/features/debts/hooks'
import type { Debt, DebtInput } from '@/features/debts/types'
import { GoalForm } from '@/features/goals/GoalForm'
import { useArchiveSavingsGoal, useUpdateSavingsGoal } from '@/features/goals/hooks'
import type { SavingsGoal, SavingsGoalInput } from '@/features/goals/types'
import { TransactionForm } from '@/features/transactions/TransactionForm'
import { DeleteTransactionDialog } from '@/features/transactions/DeleteTransactionDialog'
import { useDeleteTransactionFlow } from '@/features/transactions/useDeleteTransactionFlow'
import {
  useConfirmReceiptItems,
  useTransactions,
  useUpdateTransaction,
} from '@/features/transactions/hooks'
import type { ReceiptItemsConfirmInput, Transaction, TransactionInput } from '@/features/transactions/types'
import { fetchChatConversationMessages, sendChatMessageStream } from './api'
import { useSpeechPlayback } from './useSpeechPlayback'
import { ActionTrail } from './ActionTrail'
import { ChatHistorySheet } from './ChatHistorySheet'
import {
  finalizeLiveActions,
  mergeTrailActions,
  pendingTool,
  toolUi,
  listHrefFor,
  listLabelFor,
  viewHrefFor,
  withViewHrefs,
} from './actionMeta'
import type { ChatMode, OnboardingSkip } from './chatStore'
import { invalidateAfterChatResponse, useConfirmAiAction, useSendChatMessage } from './hooks'
import { suggestedPromptsFor } from './suggestedPrompts'
import { shouldPrefetchSpeech } from './speechPrefetch'
import { useSpeechInterim } from './useSpeechInterim'
import { useVoiceRecorder } from './useVoiceRecorder'
import type { PageContext } from './pageContext'
import { resolveUndoTargets } from './chatUndo'
import type { ChatAction, ChatMessage, ChatUndoTarget, PendingAction } from './types'
import type { UiEdit } from './uiEdits'
import {
  isInChatViewKind,
  parseViewHref,
  pendaOpenStateFromHref,
  prefetchViewHref,
  resolveViewEntity,
} from './viewNavigation'
import { useMemories } from '@/features/memory/hooks'
import { usePacts } from '@/features/pacts/hooks'
import { buildContinuityOpener } from '@/features/companion/continuity'
import { dueDeferredQuestions, parseBusySignal } from '@/features/companion/deferredQuestions'
import { EMPTY_DEFERRED, useDeferredStore } from '@/features/companion/deferredStore'
import { DeferredQuestionBanner } from '@/features/companion/DeferredQuestionBanner'
import {
  assistantAskedQuestion,
  shouldContinueListening,
} from '@/features/companion/voiceConversation'
import { DEFAULT_COMPANION_PREFS } from '@/features/companion/companionPrefs'

interface ChatSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  walletId: string | undefined
  initialInput?: string
  /** Send `initialInput` immediately on open so Penda replies first. */
  autoSend?: boolean
  /** Called once the auto-send has fired, so the caller can clear the flag. */
  onAutoSendConsumed?: () => void
  mode?: ChatMode
  onModeChange?: (mode: ChatMode) => void
  /** Begin hold-style listening when the sheet opens (home mic → chat). */
  startRecording?: boolean
  onStartRecordingConsumed?: () => void
  /** Penda-speaks-first opener injected as an assistant bubble on open. */
  assistantSeed?: string
  /** Optional portrait injected as its own message above the assistant seed. */
  assistantPortrait?: ActiveAiPersonality | null
  onAssistantSeedConsumed?: () => void
  /** When bumped, clear the local thread and start a fresh conversation id. */
  newTopicNonce?: number
  onNewTopic?: () => void
  currency?: string
  pageContext?: PageContext
  /** Zero-history wallet: setup-oriented empty prompts and copy. */
  isFirstRun?: boolean
  /** Onboarding steps only: skip path that would otherwise be hidden behind the full-screen sheet. */
  onboardingSkip?: OnboardingSkip | null
}

// A press shorter than this counts as a tap (hands-free record); longer counts
// as a hold-to-talk that sends on release, WhatsApp-style.
const HOLD_THRESHOLD_MS = 250
/** Slide the pointer up this far while holding to cancel (no STT). */
const CANCEL_SLIDE_PX = 56

/** Soft keyboards / phones: Enter should insert a newline, not send. */
function enterSubmitsMessage(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true
  return !window.matchMedia('(pointer: coarse)').matches
}
/** RMS-ish level below this counts as silence once speech was heard. */
const SILENCE_LEVEL = 0.04
const SILENCE_STOP_MS = 1400

type RecordMode = 'idle' | 'holding' | 'locked'

const nextId = () => crypto.randomUUID()

// Conversation history persists across app reloads, scoped per wallet and
// capped so localStorage can't grow without bound over a long relationship
// with Penda.
const MAX_STORED_MESSAGES = 50

interface StoredChat {
  conversationId?: string
  messages: ChatMessage[]
  actionStatus: Record<string, 'confirmed' | 'cancelled'>
}

function storageKeyFor(walletId: string | undefined) {
  return walletId ? `penda:chat:${walletId}` : null
}

function loadStoredChat(walletId: string | undefined): StoredChat {
  const key = storageKeyFor(walletId)
  if (!key) return { messages: [], actionStatus: {} }
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return { messages: [], actionStatus: {} }
    const parsed = JSON.parse(raw) as Partial<StoredChat>
    return {
      conversationId: parsed.conversationId,
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      actionStatus: parsed.actionStatus ?? {},
    }
  } catch {
    return { messages: [], actionStatus: {} }
  }
}

export function ChatSheet({
  open,
  onOpenChange,
  walletId,
  initialInput,
  autoSend = false,
  onAutoSendConsumed,
  mode = 'full',
  onModeChange,
  startRecording = false,
  onStartRecordingConsumed,
  assistantSeed,
  assistantPortrait = null,
  onAssistantSeedConsumed,
  newTopicNonce = 0,
  onNewTopic,
  currency = 'USD',
  pageContext,
  isFirstRun = false,
  onboardingSkip = null,
}: ChatSheetProps) {
  const navigate = useNavigate()
  const sym = currencySymbol(currency)
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadStoredChat(walletId).messages)
  const [conversationId, setConversationId] = useState<string | undefined>(
    () => loadStoredChat(walletId).conversationId,
  )
  const [input, setInput] = useState('')
  const [recordMode, setRecordMode] = useState<RecordMode>('idle')
  // How each staged action resolved, so its card locks after Yes/Cancel.
  const [actionStatus, setActionStatus] = useState<Record<string, 'confirmed' | 'cancelled'>>(
    () => loadStoredChat(walletId).actionStatus,
  )
  const [resolvingId, setResolvingId] = useState<string | null>(null)
  /** In-flight tool steps for the current send (replaced by durable message.actions). */
  const [liveActions, setLiveActions] = useState<ChatAction[]>([])
  /** Assistant bubble currently receiving SSE tokens (null when idle). */
  const [streamingId, setStreamingId] = useState<string | null>(null)
  const sentConversationIdRef = useRef(conversationId)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const streamAbortRef = useRef<AbortController | null>(null)
  // Keep a ref so the broadcast handler can merge without stale closures.
  const liveActionsRef = useRef<ChatAction[]>([])
  liveActionsRef.current = liveActions
  const queryClient = useQueryClient()

  // field-sizing:content shrinks width to the text; grow height manually instead.
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`
  }, [input])

  // Persist across app reloads, restored above via loadStoredChat's lazy init.
  useEffect(() => {
    const key = storageKeyFor(walletId)
    if (!key) return
    try {
      localStorage.setItem(
        key,
        JSON.stringify({
          conversationId,
          messages: messages.slice(-MAX_STORED_MESSAGES),
          actionStatus,
        } satisfies StoredChat),
      )
    } catch {
      // Storage full or unavailable (e.g. private browsing), history just won't persist.
    }
  }, [walletId, messages, conversationId, actionStatus])
  const sendMessage = useSendChatMessage(walletId)
  const confirmAction = useConfirmAiAction(walletId)
  const busy = sendMessage.isPending || streamingId !== null
  const session = useAuthStore((s) => s.session)
  const { data: profile } = useProfile(session?.user.id)
  const persona = personalityMeta(profile?.ai_personality)
  const speech = useSpeechPlayback()
  const { data: memories = [] } = useMemories(session?.user.id)
  const { data: pacts = [] } = usePacts(walletId)
  const deferredList = useDeferredStore((s) =>
    walletId ? (s.byWallet[walletId] ?? EMPTY_DEFERRED) : EMPTY_DEFERRED,
  )
  const enqueueDeferred = useDeferredStore((s) => s.enqueue)
  const markDeferredAsked = useDeferredStore((s) => s.markAsked)
  const markDeferredDismissed = useDeferredStore((s) => s.markDismissed)
  const dueDeferred = dueDeferredQuestions(deferredList)
  const { isPremium, data: entitlement } = useEntitlement(session?.user.id)
  const canScanReceipt = isPremium || !entitlement?.receipt_scan_preview_used
  const { data: categories = [] } = useCategories(walletId)
  const { data: accounts = [] } = useAccounts(walletId)
  const { data: transactions = [] } = useTransactions(walletId)
  const voiceTurnRef = useRef(false)
  const continuityInjectedRef = useRef(false)
  /** View-sheet edits since the last chat turn; flushed into the next send. */
  const pendingUiEditsRef = useRef<UiEdit[]>([])
  const openRef = useRef(open)
  openRef.current = open
  const relistenTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const suppressRelistenRef = useRef(false)
  const pressStartYRef = useRef(0)
  const holdCancelledRef = useRef(false)
  const speechHeardRef = useRef(false)
  const silenceSinceRef = useRef<number | null>(null)
  const uploadReceipt = useUploadReceipt(walletId)
  const updateTransaction = useUpdateTransaction(walletId)
  const deleteFlow = useDeleteTransactionFlow(walletId, transactions, accounts)
  const confirmReceiptItems = useConfirmReceiptItems(walletId)
  const updateBudget = useUpdateBudget(walletId)
  const deleteBudget = useDeleteBudget(walletId)
  const updateDebt = useUpdateDebt(walletId)
  const archiveDebt = useArchiveDebt(walletId)
  const updateGoal = useUpdateSavingsGoal(walletId)
  const archiveGoal = useArchiveSavingsGoal(walletId)

  const [paywallFeature, setPaywallFeature] = useState<PremiumFeature | null>(null)
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyLoading, setHistoryLoading] = useState(false)
  /** Shared transaction sheet: receipt drafts and View-from-chat edits. */
  const [overlayTx, setOverlayTx] = useState<Transaction | null>(null)
  const [overlayBudget, setOverlayBudget] = useState<Budget | null>(null)
  const [overlayDebt, setOverlayDebt] = useState<Debt | null>(null)
  const [overlayGoal, setOverlayGoal] = useState<SavingsGoal | null>(null)
  const [viewLoading, setViewLoading] = useState(false)
  const receiptInputRef = useRef<HTMLInputElement>(null)

  const keyboardInset = useKeyboardInset()
  const { prepareNavigateAway } = useCloseOnBack(open, () => onOpenChange(false))
  const [instantDismiss, setInstantDismiss] = useState(false)

  const isReceiptOverlay =
    !!overlayTx && overlayTx.source === 'receipt' && !overlayTx.user_confirmed

  function clearEntityOverlays() {
    setOverlayTx(null)
    setOverlayBudget(null)
    setOverlayDebt(null)
    setOverlayGoal(null)
  }

  useEffect(() => {
    if (open) setInstantDismiss(false)
    else {
      setAiSettingsOpen(false)
      clearEntityOverlays()
    }
  }, [open])

  /** Navigate first, then drop chat without exit animation / history race. */
  function navigateAway(href: string) {
    prepareNavigateAway()
    setInstantDismiss(true)
    prefetchViewHref(queryClient, walletId, href)
    const state = pendaOpenStateFromHref(href)
    navigate(href, { replace: true, state })
    onOpenChange(false)
  }

  function warmViewHref(href: string) {
    prefetchViewHref(queryClient, walletId, href)
  }

  /** Open any entity detail sheet on top of chat; hub-only links still navigate. */
  async function openView(href: string) {
    const { kind, id } = parseViewHref(href)
    if (!isInChatViewKind(kind) || !id || !walletId) {
      navigateAway(href)
      return
    }

    setViewLoading(true)
    try {
      const entity = await resolveViewEntity(queryClient, walletId, kind, id)
      if (!entity) {
        toast.error('Could not find that item.')
        return
      }
      clearEntityOverlays()
      if (kind === 'transaction') setOverlayTx(entity as Transaction)
      else if (kind === 'budget') setOverlayBudget(entity as Budget)
      else if (kind === 'debt') setOverlayDebt(entity as Debt)
      else setOverlayGoal(entity as SavingsGoal)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not open that item.')
    } finally {
      setViewLoading(false)
    }
  }

  /** Close the in-chat sheet and go to the entity's full page. */
  function openInApp(href: string) {
    clearEntityOverlays()
    navigateAway(href)
  }

  /** Swap the live thread for a past conversation picked from history. */
  async function loadConversation(id: string) {
    if (id === conversationId) {
      setHistoryOpen(false)
      return
    }
    setHistoryLoading(true)
    try {
      const loaded = await fetchChatConversationMessages(id)
      streamAbortRef.current?.abort()
      setMessages(loaded)
      setConversationId(id)
      sentConversationIdRef.current = id
      setActionStatus({})
      setLiveActions([])
      setStreamingId(null)
      setInput('')
      setHistoryOpen(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not load that conversation.')
    } finally {
      setHistoryLoading(false)
    }
  }

  // Warm destination caches while the View button is on screen.
  useEffect(() => {
    if (!open || !walletId) return
    for (const m of messages) {
      if (m.viewHref) prefetchViewHref(queryClient, walletId, m.viewHref)
      for (const a of m.actions ?? []) {
        if (a.viewHref) prefetchViewHref(queryClient, walletId, a.viewHref)
      }
    }
  }, [open, walletId, messages, queryClient])

  // Text present before recording started, so live transcription appends
  // rather than clobbering what the user already typed.
  const baseInputRef = useRef('')
  const pressStartRef = useRef(0)
  const pointerHandledRef = useRef(false)
  // Guards the auto-send so a seeded prompt fires once per open, not on every
  // re-render while the sheet is up.
  const autoSentRef = useRef(false)

  useEffect(() => {
    if (!open) {
      autoSentRef.current = false
      continuityInjectedRef.current = false
      return
    }
    if (!initialInput) return
    if (autoSend && !autoSentRef.current) {
      autoSentRef.current = true
      onAutoSendConsumed?.()
      submitText(initialInput)
      return
    }
    // Prefill only when not auto-sending. After auto-send, consumeAutoSend flips
    // autoSend→false while prefill may still be set; don't re-fill the input.
    if (!autoSend && !autoSentRef.current) {
      setInput(initialInput)
    }
    // submitText is a stable closure over state we intentionally read at fire time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialInput, autoSend])

  const voice = useVoiceRecorder({
    currency,
    onError: (message) => {
      setRecordMode('idle')
      toast.error(message)
    },
  })

  useSpeechInterim({
    active: open && recordMode !== 'idle' && voice.state === 'recording',
    onInterim: (text) => {
      const base = baseInputRef.current
      setInput(base && text ? `${base} ${text}` : base || text)
    },
  })

  // Tear down mic + multi-turn timers whenever the sheet closes.
  useEffect(() => {
    if (open) return
    if (relistenTimeoutRef.current != null) {
      clearTimeout(relistenTimeoutRef.current)
      relistenTimeoutRef.current = null
    }
    suppressRelistenRef.current = false
    speechHeardRef.current = false
    silenceSinceRef.current = null
    holdCancelledRef.current = false
    setRecordMode('idle')
    voiceTurnRef.current = false
    void voice.discard()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // Home mic (and similar) open chat already listening, tap mic again to stop.
  useEffect(() => {
    if (!open || !startRecording) return
    onStartRecordingConsumed?.()
    baseInputRef.current = input
    setRecordMode('locked')
    voiceTurnRef.current = true
    speechHeardRef.current = false
    silenceSinceRef.current = null
    void voice.start().catch(() => setRecordMode('idle'))
    // Only react to the startRecording flag when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, startRecording])

  // Penda speaks first: inject the onboarding walkthrough opener as a local
  // assistant bubble (no server round-trip) so setup feels like a guided
  // conversation, not a form. Optionally prepend a persona portrait message.
  // Dedupes on exact text / existing portrait so a remount / reopen can't
  // double-post.
  useEffect(() => {
    if (!open || !assistantSeed) return
    onAssistantSeedConsumed?.()
    setMessages((prev) => {
      const hasSeed = prev.some((m) => m.role === 'assistant' && m.text === assistantSeed)
      const hasPortrait =
        !!assistantPortrait &&
        prev.some((m) => m.role === 'assistant' && m.personaPortrait === assistantPortrait)
      if (hasSeed && (!assistantPortrait || hasPortrait)) return prev

      const next = [...prev]
      if (assistantPortrait && !hasPortrait) {
        next.push({
          id: nextId(),
          role: 'assistant',
          text: '',
          personaPortrait: assistantPortrait,
        })
      }
      if (!hasSeed) {
        next.push({ id: nextId(), role: 'assistant', text: assistantSeed })
      }
      return next
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, assistantSeed, assistantPortrait])

  // Cross-session continuity: when the sheet opens empty after a gap, seed a
  // local assistant opener grounded in memory / active pacts.
  useEffect(() => {
    if (
      !open ||
      continuityInjectedRef.current ||
      messages.length > 0 ||
      autoSend ||
      initialInput ||
      assistantSeed
    ) {
      return
    }
    const prefs = profile?.companion_prefs ?? DEFAULT_COMPANION_PREFS
    if (!prefs.continuity_openers) {
      continuityInjectedRef.current = true
      return
    }

    const lastKey = walletId ? `penda:chat-last-open:${walletId}` : null
    let daysSince: number | null = null
    if (lastKey) {
      const raw = localStorage.getItem(lastKey)
      if (raw) {
        const prev = Date.parse(raw)
        if (Number.isFinite(prev)) {
          daysSince = Math.floor((Date.now() - prev) / 86_400_000)
        }
      }
      localStorage.setItem(lastKey, new Date().toISOString())
    }

    const today = new Date().toISOString().slice(0, 10)
    const opener = buildContinuityOpener({
      memories,
      activePacts: pacts
        .filter((p) => p.end_date >= today)
        .map((p) => ({ description: p.description, end_date: p.end_date })),
      personaName: persona.name,
      daysSinceLastOpen: daysSince,
      enabled: true,
    })
    continuityInjectedRef.current = true
    if (!opener) return
    setMessages((prev) =>
      prev.length > 0 ? prev : [...prev, { id: nextId(), role: 'assistant', text: opener }],
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, autoSend, initialInput, walletId])

  // "New topic" clears the local thread so the relationship can reset without
  // losing the ambient sheet mount.
  const lastTopicNonce = useRef(newTopicNonce)
  useEffect(() => {
    if (newTopicNonce === lastTopicNonce.current) return
    lastTopicNonce.current = newTopicNonce
    streamAbortRef.current?.abort()
    speech.reset()
    setMessages([])
    setConversationId(undefined)
    sentConversationIdRef.current = undefined
    setActionStatus({})
    setLiveActions([])
    setStreamingId(null)
    setInput('')
  }, [newTopicNonce, speech])

  // Multi-step tool work needs the full surface, promote quick → full.
  useEffect(() => {
    if (mode !== 'quick') return
    const hasPending = messages.some((m) =>
      (m.pendingActions ?? []).some((a) => !actionStatus[a.id]),
    )
    if (hasPending || liveActions.length > 0) onModeChange?.('full')
  }, [mode, messages, actionStatus, liveActions, onModeChange])

  const emptyPrompts = suggestedPromptsFor(pageContext, currency, { isFirstRun })

  // Appends a message, keeping the list capped to what we're willing to persist.
  function takeUiEdits(): UiEdit[] {
    const edits = pendingUiEditsRef.current
    pendingUiEditsRef.current = []
    return edits
  }

  /** Remember a View-sheet change for the next model turn, and acknowledge it in-thread. */
  function recordUiEdit(edit: UiEdit, note: string) {
    pendingUiEditsRef.current = [...pendingUiEditsRef.current, edit]
    pushMessage({ id: nextId(), role: 'assistant', text: note })
  }

  function pushMessage(message: ChatMessage) {
    setMessages((prev) => [...prev, message].slice(-MAX_STORED_MESSAGES))
  }

  // Swaps a message in place (used to turn a failed error bubble into the
  // retried reply) instead of appending, so retrying doesn't leave the old
  // failure sitting above the new result.
  function replaceMessage(id: string, message: ChatMessage) {
    setMessages((prev) => [...prev.filter((m) => m.id !== id), message].slice(-MAX_STORED_MESSAGES))
  }

  // Keep the tool-progress channel subscribed while the sheet is open, not
  // just while a send is in flight: joining only on isPending raced the
  // server, the WS join often hadn't completed when the first tool
  // broadcast fired, so early cues were silently missed.
  useEffect(() => {
    if (!open || !conversationId) return
    const channel = supabase.channel(`chat:${conversationId}`)
    channel
      .on('broadcast', { event: 'tool' }, ({ payload }) => {
        const tool = typeof payload?.tool === 'string' ? payload.tool : ''
        if (!tool) return
        const id =
          typeof payload?.id === 'string' && payload.id
            ? payload.id
            : `live-${tool}-${Date.now()}`
        const status =
          payload?.status === 'done' || payload?.status === 'error' || payload?.status === 'running'
            ? payload.status
            : 'running'
        const meta = toolUi(tool)
        const label = typeof payload?.label === 'string' && payload.label ? payload.label : meta.label
        const summary =
          typeof payload?.summary === 'string' && payload.summary
            ? payload.summary
            : status === 'running'
              ? meta.progress
              : meta.label

        setLiveActions((prev) => {
          const existing = prev.find((a) => a.id === id)
          if (existing) {
            return prev.map((a) =>
              a.id === id
                ? {
                    ...a,
                    status,
                    label,
                    summary: status === 'running' && !payload?.summary ? a.summary : summary,
                  }
                : a,
            )
          }
          // Legacy broadcast (tool name only): mark prior running steps done.
          const advanced = prev.map((a) =>
            a.status === 'running' ? { ...a, status: 'done' as const } : a,
          )
          return [
            ...advanced,
            {
              id,
              tool,
              domain: meta.domain,
              label,
              summary,
              status,
            },
          ]
        })
      })
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [open, conversationId])

  // Progress cues only mean something while a reply is in flight.
  useEffect(() => {
    if (!busy) setLiveActions([])
  }, [busy])

  useEffect(() => {
    return () => {
      streamAbortRef.current?.abort()
    }
  }, [])

  function applyChatResult(result: import('./types').ChatResponse, bubbleId: string, userText: string) {
    const rotated =
      !!sentConversationIdRef.current && sentConversationIdRef.current !== result.conversationId
    setConversationId(result.conversationId)
    if (rotated) {
      // Backend started a fresh conversation (e.g. the old one expired after an
      // error). Treat it as a new topic: reset the visible thread instead of
      // appending the marker to the stale one, but keep the turn that caused
      // the rotation, the user's message and not just Penda's reply, so it
      // isn't lost. The old thread stays reachable from Chat history.
      setMessages([
        { id: nextId(), role: 'user', text: userText },
        { id: nextId(), role: 'assistant', text: '(new session)' },
      ])
      setActionStatus({})
      setLiveActions([])
    }
    const actions =
      result.actions && result.actions.length > 0
        ? withViewHrefs(result.actions)
        : finalizeLiveActions(liveActionsRef.current)
    const undoTargets = resolveUndoTargets({ actions })
    // Prefer a specific entity's View (opens its detail sheet) over an earlier
    // step's hub-only link (e.g. the query_records lookup that found the debt
    // before log_debt_payment settled it would otherwise win and send View to
    // /analytics instead of the debt itself).
    const primaryViewHref =
      actions.find((a) => a.viewHref && parseViewHref(a.viewHref).id)?.viewHref ??
      actions.find((a) => a.viewHref)?.viewHref
    const reply: ChatMessage = {
      id: bubbleId,
      role: 'assistant',
      text: result.reply,
      pendingActions: result.pendingActions?.length ? result.pendingActions : undefined,
      actions: actions.length > 0 ? actions : undefined,
      undoTargets: undoTargets.length > 0 ? undoTargets : undefined,
      autoApplied: result.autoApplied || undefined,
      viewHref: primaryViewHref,
    }
    replaceMessage(bubbleId, reply)
    invalidateAfterChatResponse(queryClient, walletId, result)
    // Completion lives in the ActionTrail (Undo / AI actions), no toast divert.

    // Multi-turn voice: re-listen only when the assistant asked a question.
    const hasPending = (result.pendingActions ?? []).some((a) => !actionStatus[a.id])
    const wasVoiceTurn = voiceTurnRef.current
    const continueListening = shouldContinueListening({
      voiceConversationEnabled: true,
      wasVoiceTurn,
      hasPendingConfirm: hasPending,
      assistantAskedQuestion: assistantAskedQuestion(result.reply),
    })

    function scheduleRelisten() {
      if (relistenTimeoutRef.current != null) clearTimeout(relistenTimeoutRef.current)
      relistenTimeoutRef.current = setTimeout(() => {
        relistenTimeoutRef.current = null
        if (!openRef.current || suppressRelistenRef.current) {
          voiceTurnRef.current = false
          return
        }
        baseInputRef.current = ''
        setInput('')
        setRecordMode('locked')
        speechHeardRef.current = false
        silenceSinceRef.current = null
        void voice.start().catch(() => setRecordMode('idle'))
      }, 400)
    }

    if (wasVoiceTurn) {
      // Penda speaks voice-turn replies back automatically, wait for that
      // playback to finish before reopening the mic so it isn't picked up as
      // input (the relisten timeout has no gate against Penda's own voice).
      void speech.speak(bubbleId, result.reply, persona.value).finally(() => {
        if (continueListening) scheduleRelisten()
        else voiceTurnRef.current = false
      })
    } else if (continueListening) {
      scheduleRelisten()
    } else {
      voiceTurnRef.current = false
    }

    // Stash clarifying questions the model deferred ("I'll ask later: …").
    const deferMatch = /I'll ask later:\s*(.+)$/im.exec(result.reply)
    if (deferMatch?.[1] && walletId) {
      enqueueDeferred(walletId, deferMatch[1].trim(), { askAfterMs: 2 * 60_000 })
    }
  }

  // SSE-first send; falls back to JSON invoke if the stream path fails before done.
  function sendToAssistant(text: string, replaceId?: string) {
    if (!walletId) return
    sentConversationIdRef.current = conversationId
    const bubbleId = replaceId ?? nextId()
    const uiEdits = takeUiEdits()
    if (replaceId) {
      replaceMessage(replaceId, { id: bubbleId, role: 'assistant', text: '' })
    } else {
      pushMessage({ id: bubbleId, role: 'assistant', text: '' })
    }
    setStreamingId(bubbleId)

    streamAbortRef.current?.abort()
    const abort = new AbortController()
    streamAbortRef.current = abort
    let finished = false
    let streamed = ''
    let speechPrepared = false

    const fail = async (error: unknown) => {
      if (finished) return
      finished = true
      const networkFail =
        !navigator.onLine ||
        error instanceof TypeError ||
        (error instanceof Error && /fetch|network/i.test(error.message))
      if (networkFail && !replaceId) {
        try {
          // Offline queue has no uiEdits slot; put them back for the next online send.
          if (uiEdits.length) {
            pendingUiEditsRef.current = [...uiEdits, ...pendingUiEditsRef.current]
          }
          await enqueueChatMessage(walletId, text)
          replaceMessage(bubbleId, {
            id: bubbleId,
            role: 'assistant',
            text: "Queued. Sends when you're back online.",
            queued: true,
          })
          return
        } catch {
          /* fall through */
        }
      }
      // Stream failed, try classic JSON once.
      try {
        const result = await sendMessage.mutateAsync({
          message: text,
          conversationId,
          pageContext,
          uiEdits,
          onboarding: !!onboardingSkip,
        })
        applyChatResult(result, bubbleId, text)
      } catch (fallbackError) {
        if (uiEdits.length) {
          pendingUiEditsRef.current = [...uiEdits, ...pendingUiEditsRef.current]
        }
        replaceMessage(bubbleId, {
          id: bubbleId,
          role: 'assistant',
          text:
            fallbackError instanceof Error
              ? `Something went wrong: ${fallbackError.message}`
              : 'Something went wrong.',
          retryText: text,
        })
      }
    }

    void sendChatMessageStream(
      walletId,
      text,
      conversationId,
      pageContext,
      {
        onMeta: ({ conversationId: id }) => setConversationId(id),
        onToken: ({ text: delta }) => {
          streamed += delta
          setMessages((prev) =>
            prev.map((m) => (m.id === bubbleId ? { ...m, text: m.text + delta } : m)),
          )
          if (voiceTurnRef.current && !speechPrepared && shouldPrefetchSpeech(streamed)) {
            speechPrepared = true
            void speech.prepare(bubbleId, streamed, persona.value)
          }
        },
        onReset: () => {
          streamed = ''
          if (speechPrepared) {
            speechPrepared = false
            speech.stop()
          }
          setMessages((prev) => prev.map((m) => (m.id === bubbleId ? { ...m, text: '' } : m)))
        },
        onDone: (result) => {
          finished = true
          applyChatResult(result, bubbleId, text)
        },
      },
      abort.signal,
      uiEdits,
      !!onboardingSkip,
    )
      .catch((error) => {
        if (abort.signal.aborted) return
        void fail(error)
      })
      .finally(() => {
        if (streamAbortRef.current === abort) streamAbortRef.current = null
        setStreamingId((id) => (id === bubbleId ? null : id))
      })
  }

  function submitText(text: string, opts?: { fromVoice?: boolean }) {
    const trimmed = text.trim()
    if (!trimmed || busy) return

    if (opts?.fromVoice) voiceTurnRef.current = true
    else voiceTurnRef.current = false

    // If the user signals they're busy, stash any pending deferred asks further out.
    if (parseBusySignal(trimmed) && walletId && dueDeferred[0]) {
      enqueueDeferred(walletId, dueDeferred[0].question, { askAfterMs: 30 * 60_000 })
      markDeferredDismissed(walletId, dueDeferred[0].id)
    }

    pushMessage({ id: nextId(), role: 'user', text: trimmed })
    setInput('')
    if (!navigator.onLine && walletId) {
      void enqueueChatMessage(walletId, trimmed)
        .then(() => {
          pushMessage({
            id: nextId(),
            role: 'assistant',
            text: "Queued. Sends when you're back online.",
            queued: true,
          })
        })
        .catch(() => sendToAssistant(trimmed))
      return
    }
    sendToAssistant(trimmed)
  }

  function retry(message: ChatMessage) {
    if (!message.retryText || busy) return
    sendToAssistant(message.retryText, message.id)
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    submitText(input)
  }

  // Yes/Cancel on a staged edit or deletion. The change is applied server-side
  // only here, the model never had the power to do it itself.
  async function resolveAction(action: PendingAction, decision: 'confirm' | 'cancel') {
    if (actionStatus[action.id] || resolvingId) return
    setResolvingId(action.id)

    async function queueConfirm() {
      await enqueueAiConfirm(action.id, decision)
      setActionStatus((prev) => ({ ...prev, [action.id]: decision === 'confirm' ? 'confirmed' : 'cancelled' }))
      pushMessage({
        id: nextId(),
        role: 'assistant',
        text:
          decision === 'confirm'
            ? "Queued. I'll apply that when you're back online."
            : "Queued cancel. I'll drop that when you're back online.",
        queued: true,
      })
    }

    if (!navigator.onLine) {
      try {
        await queueConfirm()
      } catch (error) {
        pushMessage({
          id: nextId(),
          role: 'assistant',
          text: `I couldn't queue that: ${error instanceof Error ? error.message : 'something went wrong'}.`,
        })
      } finally {
        setResolvingId(null)
      }
      return
    }

    try {
      const res = await confirmAction.mutateAsync({ actionId: action.id, decision })
      setActionStatus((prev) => ({ ...prev, [action.id]: res.status }))
      const targetId = res.targetId ?? action.targetId
      const confirmedActions =
        decision === 'confirm'
          ? withViewHrefs([
              {
                // Keep the pending-action id so Undo can call undoAiAction.
                id: action.id,
                tool: pendingTool(action.kind, res.domain),
                domain: res.domain,
                label:
                  action.kind === 'delete'
                    ? 'Deleted'
                    : action.kind === 'reconcile'
                      ? 'Set balance'
                      : action.kind === 'create'
                        ? 'Created'
                        : 'Updated',
                summary: res.summary,
                status: 'done' as const,
                targetId,
              },
            ])
          : undefined
      const undoTargets =
        decision === 'confirm'
          ? action.kind === 'create' && targetId
            ? [{ type: 'delete_created' as const, domain: res.domain, targetId }]
            : resolveUndoTargets({ actions: confirmedActions })
          : []
      pushMessage({
        id: nextId(),
        role: 'assistant',
        text:
          decision === 'confirm'
            ? `Done. ${res.summary.replace(/\.$/, '')}.`
            : 'No worries. I left it as it was.',
        viewHref: confirmedActions?.[0]?.viewHref,
        undoTargets: undoTargets.length > 0 ? undoTargets : undefined,
        actions: confirmedActions,
      })
    } catch (error) {
      const networkFail =
        !navigator.onLine ||
        error instanceof TypeError ||
        (error instanceof Error && /fetch|network/i.test(error.message))
      if (networkFail) {
        try {
          await queueConfirm()
          return
        } catch {
          /* fall through */
        }
      }
      pushMessage({
        id: nextId(),
        role: 'assistant',
        text: `I couldn't apply that: ${error instanceof Error ? error.message : 'something went wrong'}.`,
      })
    } finally {
      setResolvingId(null)
    }
  }

  // One tap for a whole batch of proposals (e.g. several budgets staged in the
  // same turn): confirms each still-pending one in turn, reusing resolveAction
  // so a single failure just posts its own error message and the rest continue.
  async function confirmAllPending(pending: PendingAction[]) {
    for (const action of pending) {
      if (actionStatus[action.id]) continue
      await resolveAction(action, 'confirm')
    }
  }

  async function undoTarget(target: ChatUndoTarget, userId: string): Promise<void> {
    switch (target.type) {
      case 'pending_action': {
        const action = await fetchAiPendingAction(target.actionId)
        if (!action) throw new Error('That change is no longer available to undo.')
        await undoAiAction(action, userId)
        return
      }
      case 'soft_delete_transaction':
        await softDeleteCreatedTransaction(target.transactionId, userId)
        return
      case 'restore_soft_deleted_transaction':
        await undoSoftDeletedTransaction(target.transactionId, userId)
        return
      case 'delete_created':
        await undoCreatedEntity(target.domain, target.targetId, userId)
        return
    }
  }

  async function undoFromChat(targets: ChatUndoTarget[], messageId: string) {
    if (!session?.user.id || targets.length === 0) return
    try {
      for (const target of targets) {
        await undoTarget(target, session.user.id)
      }
      toast('Undone. AI confirmations are required again.')
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? {
                ...m,
                undoTransactionId: undefined,
                undoTargets: undefined,
                text: `${m.text}\n\n(Undone.)`,
              }
            : m,
        ),
      )
      const userId = session.user.id
      void queryClient.invalidateQueries({ queryKey: ['transactions'] })
      void queryClient.invalidateQueries({ queryKey: ['budgets'] })
      void queryClient.invalidateQueries({ queryKey: ['budget-progress'] })
      void queryClient.invalidateQueries({ queryKey: ['savings-goals'] })
      void queryClient.invalidateQueries({ queryKey: ['debts'] })
      void queryClient.invalidateQueries({ queryKey: ['categories'] })
      void queryClient.invalidateQueries({ queryKey: ['recurring-transactions'] })
      void queryClient.invalidateQueries({ queryKey: ['commitment-pacts'] })
      void queryClient.invalidateQueries({ queryKey: ['ai-pending-actions', userId] })
      void queryClient.invalidateQueries({ queryKey: ['profile', userId] })
      void queryClient.invalidateQueries({ queryKey: ['insights', walletId] })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not undo.')
    }
  }

  // Merge the just-finished recording's final transcript with whatever the user
  // had typed beforehand. Whisper always wins over interim browser captions.
  function mergedTranscript(finalText: string) {
    const base = baseInputRef.current
    return base && finalText ? `${base} ${finalText}` : base || finalText
  }

  function resetVoiceUi() {
    speechHeardRef.current = false
    silenceSinceRef.current = null
    holdCancelledRef.current = false
    setRecordMode('idle')
  }

  async function beginRecording() {
    suppressRelistenRef.current = false
    speechHeardRef.current = false
    silenceSinceRef.current = null
    baseInputRef.current = input
    await voice.start()
  }

  async function finishRecording(submit: boolean) {
    const { transcript, discarded } = await voice.stop()
    resetVoiceUi()
    if (discarded) {
      setInput(baseInputRef.current)
      return
    }
    const combined = mergedTranscript(transcript)
    if (!transcript.trim()) {
      setInput(baseInputRef.current)
      toast.error('Could not catch that. Try again a little closer to the mic.')
      return
    }
    if (submit) submitText(combined, { fromVoice: true })
    else setInput(combined)
  }

  async function cancelRecording() {
    holdCancelledRef.current = true
    await voice.discard()
    resetVoiceUi()
    setInput(baseInputRef.current)
    toast.message('Recording cancelled.')
  }

  function onMicPointerDown(e: ReactPointerEvent<HTMLButtonElement>) {
    pointerHandledRef.current = true

    // A tap while already recording hands-free stops and keeps the text for review.
    if (recordMode === 'locked') {
      void finishRecording(false)
      return
    }
    if (recordMode !== 'idle') return

    e.currentTarget.setPointerCapture?.(e.pointerId)
    pressStartRef.current = performance.now()
    pressStartYRef.current = e.clientY
    holdCancelledRef.current = false
    setRecordMode('holding')
    void beginRecording()
  }

  function onMicPointerMove(e: ReactPointerEvent<HTMLButtonElement>) {
    if (recordMode !== 'holding' || holdCancelledRef.current) return
    const dy = pressStartYRef.current - e.clientY
    if (dy >= CANCEL_SLIDE_PX) {
      void cancelRecording()
    }
  }

  function onMicPointerUp() {
    if (holdCancelledRef.current) {
      holdCancelledRef.current = false
      return
    }
    if (recordMode !== 'holding') return
    const held = performance.now() - pressStartRef.current
    if (held >= HOLD_THRESHOLD_MS) {
      void finishRecording(true) // held long enough → send on release
    } else {
      setRecordMode('locked') // quick tap → keep recording hands-free
    }
  }

  function onMicPointerCancel() {
    // System interruption (call, app switch): stop but keep the text for review.
    if (recordMode === 'holding' && !holdCancelledRef.current) void finishRecording(false)
  }

  // Keyboard activation (Enter/Space) fires click without pointer events; treat
  // it as a hands-free toggle. Pointer taps also fire click, so ignore those.
  function openReceiptPicker() {
    receiptInputRef.current?.click()
  }

  function openScanReceipt() {
    if (canScanReceipt) {
      openReceiptPicker()
      return
    }
    setPaywallFeature('receipt-scan')
  }

  async function handleReceiptSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const toastId = toast.loading('Scanning receipt…')
    try {
      const draft = await uploadReceipt.mutateAsync(file)
      toast.dismiss(toastId)
      setOverlayTx(draft)
    } catch (error) {
      toast.dismiss(toastId)
      toast.error(error instanceof Error ? error.message : 'Could not read that receipt.')
    }
  }

  async function saveOverlayTransaction(input: TransactionInput) {
    if (!overlayTx) return
    try {
      await updateTransaction.mutateAsync({
        id: overlayTx.id,
        input,
        version: overlayTx.version,
      })
      toast(isReceiptOverlay ? 'Receipt confirmed.' : 'Transaction updated.')
      if (!isReceiptOverlay) {
        const label = input.merchant?.trim() || input.description?.trim() || 'Transaction'
        recordUiEdit(
          {
            domain: 'transaction',
            summary: `${label} set to ${formatMoney(input.amount_minor, input.currency || currency)}`,
          },
          `Saved that transaction update to ${formatMoney(input.amount_minor, input.currency || currency)}. I'll use it when you ask again.`,
        )
      }
      setOverlayTx(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Something went wrong.')
    }
  }

  async function confirmReceiptAsItems(input: ReceiptItemsConfirmInput) {
    if (!overlayTx) return
    try {
      await confirmReceiptItems.mutateAsync({ draft: overlayTx, input })
      toast(
        input.items.length === 1
          ? 'Receipt confirmed.'
          : `${input.items.length} items logged from receipt.`,
      )
      setOverlayTx(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Something went wrong.')
      throw error
    }
  }

  async function deleteOverlayTransaction() {
    if (!overlayTx) return
    await deleteFlow.requestDelete(overlayTx)
  }

  async function handleConfirmDeleteOverlayTransaction() {
    if (!deleteFlow.pending) return
    try {
      await deleteFlow.confirm()
      toast(isReceiptOverlay ? 'Receipt discarded.' : 'Transaction deleted.')
      setOverlayTx(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Something went wrong.')
    }
  }

  async function saveOverlayBudget(input: BudgetInput) {
    if (!overlayBudget) return
    try {
      await updateBudget.mutateAsync({ id: overlayBudget.id, input })
      toast('Budget updated.')
      const catName =
        categories.find((c) => c.id === (input.category_id ?? overlayBudget.category_id))?.name ??
        'Budget'
      recordUiEdit(
        {
          domain: 'budget',
          summary: `${catName} budget set to ${formatMoney(input.amount_minor, currency)} (${input.period})`,
        },
        `Saved your ${catName} budget as ${formatMoney(input.amount_minor, currency)}. I'll use the new amount when you ask again.`,
      )
      setOverlayBudget(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Something went wrong.')
    }
  }

  async function deleteOverlayBudget() {
    if (!overlayBudget) return
    try {
      const catName =
        categories.find((c) => c.id === overlayBudget.category_id)?.name ?? 'Budget'
      await deleteBudget.mutateAsync(overlayBudget.id)
      toast('Budget deleted.')
      recordUiEdit(
        { domain: 'budget', summary: `Deleted ${catName} budget` },
        `Removed the ${catName} budget. I'll leave it out of the next total.`,
      )
      setOverlayBudget(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Something went wrong.')
    }
  }

  async function saveOverlayDebt(input: DebtInput) {
    if (!overlayDebt) return
    try {
      await updateDebt.mutateAsync({ id: overlayDebt.id, input })
      toast('Debt updated.')
      recordUiEdit(
        {
          domain: 'debt',
          summary: `${input.name} debt updated (principal ${formatMoney(input.principal_minor, currency)})`,
        },
        `Saved your update to ${input.name}. I'll use the new figures when you ask again.`,
      )
      setOverlayDebt(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Something went wrong.')
    }
  }

  async function archiveOverlayDebt() {
    if (!overlayDebt) return
    try {
      const name = overlayDebt.name
      await archiveDebt.mutateAsync(overlayDebt.id)
      toast('Debt archived.')
      recordUiEdit(
        { domain: 'debt', summary: `Archived debt ${name}` },
        `Archived ${name}. I'll treat it as settled going forward.`,
      )
      setOverlayDebt(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Something went wrong.')
    }
  }

  async function saveOverlayGoal(input: SavingsGoalInput, _initialAmountMinor: number) {
    if (!overlayGoal) return
    try {
      await updateGoal.mutateAsync({ id: overlayGoal.id, input })
      toast('Goal updated.')
      recordUiEdit(
        {
          domain: 'goal',
          summary: `${input.name} goal target ${formatMoney(input.target_amount_minor, currency)}`,
        },
        `Saved your update to ${input.name}. I'll use the new figures when you ask again.`,
      )
      setOverlayGoal(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Something went wrong.')
    }
  }

  async function archiveOverlayGoal() {
    if (!overlayGoal) return
    try {
      const name = overlayGoal.name
      await archiveGoal.mutateAsync(overlayGoal.id)
      toast('Goal archived.')
      recordUiEdit(
        { domain: 'goal', summary: `Archived goal ${name}` },
        `Archived ${name}. I won't count it in active goals.`,
      )
      setOverlayGoal(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Something went wrong.')
    }
  }

  function onMicClick() {
    if (pointerHandledRef.current) {
      pointerHandledRef.current = false
      return
    }
    if (recordMode === 'idle') {
      setRecordMode('locked')
      void beginRecording()
    } else {
      void finishRecording(false)
    }
  }

  const silenceStoppingRef = useRef(false)

  // Silence auto-stop once the user has spoken, then gone quiet.
  useEffect(() => {
    if (recordMode === 'idle' || voice.state !== 'recording') {
      speechHeardRef.current = false
      silenceSinceRef.current = null
      silenceStoppingRef.current = false
      return
    }
    if (silenceStoppingRef.current) return
    const level = voice.level
    if (level >= SILENCE_LEVEL) {
      speechHeardRef.current = true
      silenceSinceRef.current = null
      return
    }
    if (!speechHeardRef.current) return
    const now = performance.now()
    if (silenceSinceRef.current == null) silenceSinceRef.current = now
    if (now - silenceSinceRef.current < SILENCE_STOP_MS) return
    silenceSinceRef.current = null
    silenceStoppingRef.current = true
    // Auto-send after silence in hold or locked mode so turns complete naturally.
    void finishRecording(true)
    // finishRecording closes over latest voice/recordMode; re-run on level ticks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice.level, voice.state, recordMode])

  // Drag-to-close on the top handle, iOS/Android bottom-sheet style. Only the
  // handle initiates a drag (not the header or message list) so it doesn't
  // fight with scrolling the conversation.
  const DRAG_CLOSE_THRESHOLD = 120
  const [dragY, setDragY] = useState(0)
  const draggingRef = useRef(false)
  const dragStartYRef = useRef(0)

  function onHandlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    draggingRef.current = true
    dragStartYRef.current = e.clientY
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  function onHandlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!draggingRef.current) return
    setDragY(Math.max(0, e.clientY - dragStartYRef.current))
  }

  function onHandlePointerEnd() {
    if (!draggingRef.current) return
    draggingRef.current = false
    if (dragY > DRAG_CLOSE_THRESHOLD) onOpenChange(false)
    setDragY(0)
  }

  // Keep the latest message (or the "Thinking…" indicator) in view as the
  // conversation grows, and jump to the bottom whenever the sheet opens with
  // an existing thread (messages alone don't change on reopen).
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const messagesScrollRef = useRef<HTMLDivElement>(null)
  const wasOpenRef = useRef(false)
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false
      return
    }
    const justOpened = !wasOpenRef.current
    wasOpenRef.current = true
    // Instant on open so history lands on the latest turn; smooth while chatting.
    const behavior: ScrollBehavior = justOpened ? 'auto' : 'smooth'

    const scrollToLatest = () => {
      const scroller = messagesScrollRef.current
      if (scroller) {
        if (typeof scroller.scrollTo === 'function') {
          scroller.scrollTo({ top: scroller.scrollHeight, behavior })
        } else {
          scroller.scrollTop = scroller.scrollHeight
        }
        return
      }
      messagesEndRef.current?.scrollIntoView?.({ behavior, block: 'end' })
    }

    // Sheet content mounts after `open`; wait a frame so scrollHeight is correct.
    const frame = requestAnimationFrame(() => {
      scrollToLatest()
      if (justOpened) requestAnimationFrame(scrollToLatest)
    })
    return () => cancelAnimationFrame(frame)
  }, [open, messages, busy])

  const streamingMessage = streamingId ? messages.find((m) => m.id === streamingId) : undefined
  const awaitingFirstToken = busy && (!streamingId || streamingMessage?.text === '')

  const isRecording = recordMode !== 'idle'
  const statusText =
    voice.state === 'transcribing'
      ? 'Finishing…'
      : recordMode === 'holding'
        ? 'Listening. Release to send. Slide up to cancel'
        : recordMode === 'locked'
          ? 'Listening. Tap the mic to stop'
          : null

  const isQuick = mode === 'quick'

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="bottom"
          size={isQuick ? 'half' : 'page'}
          showCloseButton={false}
          instantDismiss={instantDismiss}
          className="gap-0 overflow-hidden p-0"
          // Lift the sheet's contents clear of the on-screen keyboard so the input
          // and buttons stay visible while typing.
          style={keyboardInset ? { paddingBottom: keyboardInset } : undefined}
        >
        <div
          className="mx-auto flex h-full w-full max-w-md flex-col"
          style={{
            transform: dragY ? `translateY(${dragY}px)` : undefined,
            transition: draggingRef.current ? 'none' : 'transform 200ms ease-out',
          }}
        >
          <div
            className={cn(
              'flex shrink-0 touch-none justify-center pb-1',
              isQuick ? 'pt-3' : 'pt-[max(0.75rem,env(safe-area-inset-top))]',
            )}
            onPointerDown={onHandlePointerDown}
            onPointerMove={onHandlePointerMove}
            onPointerUp={onHandlePointerEnd}
            onPointerCancel={onHandlePointerEnd}
          >
            <div className="h-1 w-10 rounded-full bg-border/70" />
          </div>

          <SheetHeader className="flex-row items-center justify-between gap-2 px-5 pt-2 pb-1">
            {isQuick ? (
              <SheetTitle className="flex min-w-0 items-center gap-2">
                <PersonaAvatar value={persona.value} accent={persona.accent} size={28} />
                <span className="truncate">Quick log</span>
              </SheetTitle>
            ) : (
              <>
                <SheetTitle className="sr-only">Chat with {persona.name}</SheetTitle>
                <button
                  type="button"
                  onClick={() => setAiSettingsOpen(true)}
                  className="flex min-w-0 items-center gap-1.5 rounded-lg py-0.5 pr-1 text-left transition-opacity hover:opacity-80 active:opacity-70"
                  aria-label={`${persona.name}, AI settings`}
                >
                  <PersonaAvatar value={persona.value} accent={persona.accent} size={28} />
                  <span className="truncate font-heading text-base font-semibold text-foreground">
                    {persona.name}
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </button>
              </>
            )}
            <div className="flex shrink-0 items-center gap-0.5">
              {!isQuick && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground"
                  onClick={() => navigateAway('/journal')}
                  aria-label="Open memory journal"
                >
                  <NotebookText className="size-4" />
                </Button>
              )}
              {!isQuick && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground"
                  onClick={() => setHistoryOpen(true)}
                  aria-label="Open chat history"
                >
                  <History className="size-4" />
                </Button>
              )}
              {messages.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground"
                  onClick={() => onNewTopic?.()}
                  aria-label="Start new topic"
                >
                  <SquarePen className="size-4" />
                </Button>
              )}
              {isQuick && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => onModeChange?.('full')}
                  aria-label="Expand chat"
                >
                  <Maximize2 className="size-4" />
                </Button>
              )}
              <SheetClose asChild>
                <Button
                  variant="ghost"
                  size="icon-lg"
                  className="text-muted-foreground"
                  aria-label="Close chat"
                >
                  <X className="size-5" />
                  <span className="sr-only">Close</span>
                </Button>
              </SheetClose>
            </div>
          </SheetHeader>

          {onboardingSkip && (
            <div className="flex items-center justify-between gap-2 px-5 pb-2">
              <p className="text-xs text-muted-foreground">Setting up your account</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 rounded-full px-3 text-xs"
                onClick={() => {
                  onboardingSkip.onSkip()
                  onOpenChange(false)
                }}
              >
                {onboardingSkip.label}
              </Button>
            </div>
          )}

          {dueDeferred[0] && walletId && !busy && (
            <DeferredQuestionBanner
              question={dueDeferred[0]}
              onAsk={() => {
                const q = dueDeferred[0]!
                markDeferredAsked(walletId, q.id)
                submitText(q.question)
              }}
              onDismiss={() => markDeferredDismissed(walletId, dueDeferred[0]!.id)}
            />
          )}

          <div ref={messagesScrollRef} className="flex-1 overflow-y-auto px-5">
            {messages.length === 0 && (
              <div className="flex flex-col items-center gap-3 py-6 text-center">
                <p className="text-sm text-muted-foreground">
                  {isFirstRun
                    ? isQuick
                      ? `Let's log your first purchase. Try "spent ${sym}12 on coffee", or tell me your balance.`
                      : `Your wallet is new. Log a purchase, or share your balance.`
                    : isQuick
                      ? `Say or type a purchase like "spent ${sym}12 on coffee" and I'll log it.`
                      : pageContext?.page && pageContext.page !== 'home'
                        ? `Ask me anything about this screen, or hold the mic to talk.`
                        : `Tell me about a purchase or payment like "spent ${sym}12 on coffee", or hold the mic to say it.`}
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  {emptyPrompts.map((prompt) => (
                    <button
                      key={prompt.label}
                      type="button"
                      onClick={() => {
                        if (prompt.autoSend === false) {
                          setInput(prompt.label)
                          inputRef.current?.focus()
                          return
                        }
                        submitText(prompt.label)
                      }}
                      className="rounded-full border border-border/60 bg-card px-3.5 py-2 text-xs font-medium text-foreground/80 shadow-[var(--shadow-soft)] transition-all hover:bg-[var(--iris-soft)]/60 active:scale-[0.98]"
                    >
                      {prompt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="flex flex-col gap-3 pb-4">
              {messages.map((m) => {
                // Waiting on the first token/action for this bubble: the
                // Thinking indicator below covers this slot instead.
                if (m.id === streamingId && m.text === '' && liveActions.length === 0) return null
                if (m.personaPortrait) {
                  const portraitMeta = personalityMeta(m.personaPortrait)
                  return (
                    <div
                      key={m.id}
                      className="mr-auto flex max-w-[85%] flex-col gap-1.5 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-200"
                    >
                      <img
                        src={personaPortraitSrc(m.personaPortrait)}
                        alt={portraitMeta.name}
                        className="max-h-56 w-auto rounded-2xl object-cover shadow-[var(--shadow-soft)] ring-1 ring-border/40"
                        draggable={false}
                      />
                    </div>
                  )
                }
                return (
                  <div key={m.id} className="flex flex-col gap-2">
                    <div
                      className={
                        m.role === 'user'
                          ? 'ml-auto max-w-[80%] rounded-2xl rounded-br-xl bg-primary px-3.5 py-2.5 text-base text-primary-foreground shadow-[var(--shadow-soft)] motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-200'
                          : 'mr-auto max-w-[80%] rounded-2xl rounded-bl-xl bg-secondary px-3.5 py-2.5 text-base shadow-[var(--shadow-soft)] ring-1 ring-border/40 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-200'
                      }
                    >
                      <MessageBody text={m.text} />
                      {m.retryText && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="mt-2"
                          disabled={busy}
                          onClick={() => retry(m)}
                        >
                          Retry
                        </Button>
                      )}
                      {m.role === 'assistant' &&
                        m.text &&
                        m.text !== '(new session)' &&
                        m.id !== streamingId && (
                          <button
                            type="button"
                            onClick={() =>
                              speech.speakingId === m.id
                                ? speech.stop()
                                : void speech.speak(m.id, m.text, persona.value)
                            }
                            className="mt-1.5 flex size-6 items-center justify-center rounded-full text-muted-foreground transition-opacity hover:opacity-80 active:opacity-70"
                            aria-label={
                              speech.speakingId === m.id
                                ? `Stop ${persona.name}`
                                : `Play ${persona.name}'s reply aloud`
                            }
                          >
                            {speech.loadingId === m.id ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : speech.speakingId === m.id ? (
                              <VolumeX className="size-3.5" />
                            ) : (
                              <Volume2 className="size-3.5" />
                            )}
                          </button>
                        )}
                    </div>
                    {(() => {
                      const trail = mergeTrailActions(m.actions, m.pendingActions, actionStatus)
                      const undoTargets = resolveUndoTargets(m)
                      const pendingCount = trail.filter((a) => a.status === 'pending').length
                      const showAudit =
                        trail.length > 0 ||
                        m.autoApplied ||
                        undoTargets.length > 0 ||
                        m.viewHref
                      if (!showAudit) return null
                      return (
                        <ActionTrail
                          actions={trail}
                          onNavigateAway={navigateAway}
                          busyActionId={resolvingId}
                          resolveDisabled={resolvingId !== null}
                          onResolvePending={resolveAction}
                          footer={
                            <>
                              {pendingCount > 1 && (
                                <Button
                                  type="button"
                                  size="sm"
                                  className="h-7 px-2.5 text-xs"
                                  disabled={resolvingId !== null}
                                  onClick={() => void confirmAllPending(m.pendingActions ?? [])}
                                >
                                  Confirm all ({pendingCount})
                                </Button>
                              )}
                              {m.viewHref && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2.5 text-xs"
                                  disabled={viewLoading}
                                  onPointerDown={() => warmViewHref(m.viewHref!)}
                                  onClick={() => void openView(m.viewHref!)}
                                >
                                  View
                                </Button>
                              )}
                              {undoTargets.length > 0 && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2.5 text-xs"
                                  onClick={() => void undoFromChat(undoTargets, m.id)}
                                >
                                  Undo
                                </Button>
                              )}
                              {(trail.length > 0 || m.autoApplied) && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2.5 text-xs text-muted-foreground"
                                  onClick={() => navigateAway('/ai-actions')}
                                >
                                  AI actions
                                </Button>
                              )}
                            </>
                          }
                        />
                      )
                    })()}
                  </div>
                )
              })}
              {busy && liveActions.length > 0 && (
                <ActionTrail
                  actions={liveActions}
                  className="motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200"
                />
              )}
              {awaitingFirstToken && liveActions.length === 0 && (
                <div className="mr-auto flex max-w-[80%] items-center gap-2.5 rounded-2xl rounded-bl-xl bg-secondary px-3.5 py-2.5 text-sm text-muted-foreground shadow-[var(--shadow-soft)] ring-1 ring-border/40 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200">
                  <span className="sr-only">Thinking</span>
                  <span className="flex items-center gap-1" aria-hidden>
                    <span className="penda-typing-dot size-1.5 rounded-full bg-muted-foreground" />
                    <span className="penda-typing-dot size-1.5 rounded-full bg-muted-foreground" />
                    <span className="penda-typing-dot size-1.5 rounded-full bg-muted-foreground" />
                  </span>
                </div>
              )}
              {onboardingSkip && !busy && (
                <div className="mr-auto flex max-w-[80%] flex-col items-start gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onboardingSkip.onSkip()
                      onOpenChange(false)
                    }}
                    className="rounded-full border border-border/70 bg-card px-3.5 py-2 text-sm font-medium text-foreground shadow-[var(--shadow-soft)] ring-1 ring-border/40 transition-colors hover:bg-secondary"
                  >
                    {onboardingSkip.label}
                  </button>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
          </div>

          <form
            onSubmit={handleSubmit}
            className="border-t border-border/50 bg-background/90 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur-md"
          >
            {statusText && (
              <div className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <span className="relative flex size-2.5">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-75" />
                  <span className="relative inline-flex size-2.5 rounded-full bg-primary" />
                </span>
                <span className="min-w-0 flex-1">{statusText}</span>
                {isRecording && voice.state === 'recording' && (
                  <span className="flex h-3 items-end gap-0.5" aria-hidden>
                    {[0.35, 0.7, 1, 0.55, 0.4].map((weight, i) => (
                      <span
                        key={i}
                        className="w-0.5 rounded-full bg-primary transition-[height] duration-75"
                        style={{ height: `${Math.max(15, Math.round(voice.level * weight * 100))}%` }}
                      />
                    ))}
                  </span>
                )}
              </div>
            )}
            <div className="flex w-full flex-col gap-1 rounded-2xl border border-border/60 bg-secondary/40 p-1.5 shadow-[var(--shadow-soft)] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
              <Textarea
                ref={inputRef}
                value={input}
                onChange={(e) => {
                  suppressRelistenRef.current = true
                  if (relistenTimeoutRef.current != null) {
                    clearTimeout(relistenTimeoutRef.current)
                    relistenTimeoutRef.current = null
                  }
                  setInput(e.target.value)
                }}
                onFocus={() => {
                  suppressRelistenRef.current = true
                  if (relistenTimeoutRef.current != null) {
                    clearTimeout(relistenTimeoutRef.current)
                    relistenTimeoutRef.current = null
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.shiftKey) return
                  // Mobile soft keyboards: Enter inserts a newline. Desktop: send.
                  if (!enterSubmitsMessage()) return
                  e.preventDefault()
                  if (busy || !input.trim()) return
                  submitText(input)
                }}
                placeholder={isRecording ? 'Listening…' : `I spent ${sym}12 on coffee...`}
                autoComplete="off"
                rows={1}
                enterKeyHint="enter"
                className="max-h-36 min-h-10 w-full resize-none overflow-y-auto border-0 bg-transparent px-2.5 py-2.5 shadow-none [field-sizing:fixed] focus-visible:border-transparent focus-visible:ring-0"
              />
              <div className="flex items-center justify-end gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={uploadReceipt.isPending || voice.state === 'transcribing' || isRecording}
                  onClick={openScanReceipt}
                  className="size-10 shrink-0 rounded-xl"
                  aria-label="Scan receipt"
                >
                  <Camera className="size-4" weight="fill" />
                </Button>
                <Button
                  type="button"
                  variant={isRecording ? 'destructive' : 'ghost'}
                  size="icon"
                  disabled={voice.state === 'transcribing' || uploadReceipt.isPending}
                  onPointerDown={onMicPointerDown}
                  onPointerMove={onMicPointerMove}
                  onPointerUp={onMicPointerUp}
                  onPointerCancel={onMicPointerCancel}
                  onContextMenu={(e) => e.preventDefault()}
                  onClick={onMicClick}
                  className="size-10 shrink-0 touch-none rounded-xl"
                  aria-label={isRecording ? 'Stop recording' : 'Hold to talk, or tap to record'}
                  aria-pressed={isRecording}
                >
                  {recordMode === 'locked' ? (
                    <Stop className="size-4" weight="fill" />
                  ) : (
                    <Microphone className="size-4" weight="fill" />
                  )}
                </Button>
                <Button
                  type="submit"
                  size="icon"
                  disabled={busy || !input.trim() || uploadReceipt.isPending}
                  className="size-10 shrink-0 rounded-xl"
                  aria-label="Send"
                >
                  <Send className="size-4" />
                </Button>
              </div>
            </div>
            <input
              ref={receiptInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={handleReceiptSelected}
            />
          </form>

          <PaywallSheet
            feature={paywallFeature}
            onOpenChange={(open) => !open && setPaywallFeature(null)}
            onPreviewOnce={openReceiptPicker}
          />

          <TransactionForm
            open={!!overlayTx}
            onOpenChange={(next) => {
              if (!next) setOverlayTx(null)
            }}
            categories={categories}
            currency={currency}
            walletId={walletId}
            accounts={accounts}
            defaultAccountId={defaultAccountId(accounts)}
            transaction={overlayTx}
            onSubmit={saveOverlayTransaction}
            onConfirmItems={isReceiptOverlay ? confirmReceiptAsItems : undefined}
            onDelete={overlayTx ? deleteOverlayTransaction : undefined}
            onOpenInApp={
              overlayTx && !isReceiptOverlay
                ? () => openInApp(listHrefFor('transaction') ?? '/transactions')
                : undefined
            }
            openInAppLabel={listLabelFor('transaction')}
            isSubmitting={
              updateTransaction.isPending ||
              deleteFlow.isPending ||
              confirmReceiptItems.isPending
            }
          />

          <DeleteTransactionDialog
            transaction={deleteFlow.pending?.transaction ?? null}
            linkage={deleteFlow.pending?.linkage ?? null}
            reverseLinked={deleteFlow.reverseLinked}
            onReverseLinkedChange={deleteFlow.setReverseLinked}
            onOpenChange={(open) => !open && deleteFlow.cancel()}
            onConfirm={handleConfirmDeleteOverlayTransaction}
            isPending={deleteFlow.isPending}
          />

          <BudgetForm
            open={!!overlayBudget}
            onOpenChange={(next) => {
              if (!next) setOverlayBudget(null)
            }}
            categories={categories}
            currency={currency}
            budget={overlayBudget}
            onSubmit={saveOverlayBudget}
            onDelete={overlayBudget ? deleteOverlayBudget : undefined}
            onOpenInApp={
              overlayBudget ? () => openInApp(listHrefFor('budget') ?? '/budgets') : undefined
            }
            openInAppLabel={listLabelFor('budget')}
            isSubmitting={updateBudget.isPending || deleteBudget.isPending}
          />

          <DebtForm
            open={!!overlayDebt}
            onOpenChange={(next) => {
              if (!next) setOverlayDebt(null)
            }}
            currency={currency}
            debt={overlayDebt}
            onSubmit={saveOverlayDebt}
            onArchive={overlayDebt ? archiveOverlayDebt : undefined}
            onOpenInApp={
              overlayDebt
                ? () =>
                    openInApp(
                      viewHrefFor('debt', overlayDebt.id) ?? listHrefFor('debt') ?? '/goals?tab=debts',
                    )
                : undefined
            }
            openInAppLabel="View debt"
            isSubmitting={updateDebt.isPending || archiveDebt.isPending}
          />

          {walletId && (
            <GoalForm
              open={!!overlayGoal}
              onOpenChange={(next) => {
                if (!next) setOverlayGoal(null)
              }}
              walletId={walletId}
              currency={currency}
              goal={overlayGoal}
              onSubmit={saveOverlayGoal}
              onArchive={overlayGoal ? archiveOverlayGoal : undefined}
              onOpenInApp={
                overlayGoal ? () => openInApp(listHrefFor('goal') ?? '/goals') : undefined
              }
              openInAppLabel={listLabelFor('goal')}
              isSubmitting={updateGoal.isPending || archiveGoal.isPending}
            />
          )}
        </div>
        </SheetContent>
      </Sheet>

      {!isQuick && (
        <AiSettingsSheet
          open={aiSettingsOpen}
          onOpenChange={setAiSettingsOpen}
          onOpenFullSettings={() => navigateAway('/settings?tab=ai')}
        />
      )}

      {!isQuick && (
        <ChatHistorySheet
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          userId={session?.user.id}
          walletId={walletId}
          activeConversationId={conversationId}
          busy={historyLoading}
          onSelect={loadConversation}
        />
      )}
    </>
  )
}

function renderInline(text: string, keyPrefix: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? (
      <strong key={`${keyPrefix}-${i}`}>{part.slice(2, -2)}</strong>
    ) : (
      <span key={`${keyPrefix}-${i}`}>{part}</span>
    ),
  )
}

// Minimal markdown for the AI's replies, **bold** spans and "- "/"* " bullet
// lists, just enough to read naturally without pulling in a markdown library.
function MessageBody({ text }: { text: string }) {
  const blocks: React.ReactNode[] = []
  let listBuffer: string[] = []

  const flushList = () => {
    if (!listBuffer.length) return
    const items = listBuffer
    blocks.push(
      <ul key={`list-${blocks.length}`} className="list-disc space-y-0.5 pl-4">
        {items.map((item, i) => (
          <li key={i}>{renderInline(item, `li-${blocks.length}-${i}`)}</li>
        ))}
      </ul>,
    )
    listBuffer = []
  }

  text.split('\n').forEach((line, i) => {
    const bullet = line.match(/^[-*]\s+(.*)/)
    if (bullet) {
      listBuffer.push(bullet[1])
      return
    }
    flushList()
    if (line.trim()) blocks.push(<p key={`p-${i}`}>{renderInline(line, `p-${i}`)}</p>)
  })
  flushList()

  return <div className="space-y-1">{blocks}</div>
}

