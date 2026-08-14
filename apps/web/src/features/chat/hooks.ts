import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { confirmAiAction, fetchChatConversations, sendChatMessage } from './api'
import type { ChatResponse } from './types'
import type { PageContext } from './pageContext'
import type { UiEdit } from './uiEdits'

export function useChatConversations(
  userId: string | undefined,
  walletId: string | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ['chat-conversations', userId, walletId],
    queryFn: () => fetchChatConversations(userId!, walletId!),
    enabled: enabled && !!userId && !!walletId,
  })
}

/** Shared cache bust after a chat turn creates/updates records. */
export function invalidateAfterChatResponse(
  queryClient: QueryClient,
  walletId: string | undefined,
  data: ChatResponse,
) {
  if (data.transaction) {
    queryClient.invalidateQueries({ queryKey: ['transactions', walletId] })
    queryClient.invalidateQueries({ queryKey: ['insights', walletId] })
  }
  for (const action of data.actions ?? []) {
    if (action.status === 'done') invalidateForDomain(queryClient, action.domain, walletId)
  }
  // Borrow/lend writes a debt + a transaction; if the trail row is missing for any
  // reason, the Debts tab must still refetch or it keeps showing the empty state.
  if (data.transaction) {
    queryClient.invalidateQueries({ queryKey: ['debts', walletId] })
  }
}

/** Broad money-cache bust used after offline queue flush (no per-action payload). */
export function invalidateMoneyCaches(queryClient: QueryClient) {
  for (const key of [
    'transactions',
    'debts',
    'budgets',
    'budget-progress',
    'savings-goals',
    'categories',
    'recurring-transactions',
    'commitment-pacts',
    'insights',
  ]) {
    queryClient.invalidateQueries({ queryKey: [key] })
  }
}

export function useSendChatMessage(walletId: string | undefined) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      message,
      conversationId,
      pageContext,
      uiEdits,
      onboarding,
    }: {
      message: string
      conversationId?: string
      pageContext?: PageContext
      uiEdits?: UiEdit[]
      onboarding?: boolean
    }) => sendChatMessage(walletId!, message, conversationId, pageContext, uiEdits, onboarding),
    onSuccess: (data) => invalidateAfterChatResponse(queryClient, walletId, data),
  })
}

// Which cached queries a confirmed change touches, so the ledger/budgets/etc.
// refetch the moment the user taps Yes.
function invalidateForDomain(queryClient: QueryClient, domain: string, walletId: string | undefined) {
  const keys: unknown[][] = [['insights', walletId]]
  switch (domain) {
    case 'transaction':
      keys.push(['transactions', walletId], ['budget-progress', walletId])
      break
    case 'debt':
      keys.push(['debts', walletId])
      break
    case 'budget':
      keys.push(['budgets', walletId], ['budget-progress', walletId])
      break
    case 'recurring':
      keys.push(['recurring-transactions', walletId], ['transactions', walletId])
      break
    case 'pact':
      keys.push(['commitment-pacts', walletId])
      break
    case 'goal':
      keys.push(['savings-goals', walletId])
      break
    case 'category':
      keys.push(['categories', walletId], ['transactions', walletId])
      break
    case 'reconciliation':
      // Prefix match also busts ['balance-reconciliation', walletId, userId].
      keys.push(
        ['balance-reconciliation', walletId],
        ['transactions', walletId],
        ['budget-progress', walletId],
      )
      break
    case 'wallet':
      keys.push(['wallets'])
      break
  }
  for (const key of keys) queryClient.invalidateQueries({ queryKey: key })
}

export function useConfirmAiAction(walletId: string | undefined) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ actionId, decision }: { actionId: string; decision: 'confirm' | 'cancel' }) =>
      confirmAiAction(actionId, decision),
    onSuccess: (data) => {
      if (data.ok) invalidateForDomain(queryClient, data.domain, walletId)
    },
  })
}
