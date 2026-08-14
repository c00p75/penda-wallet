/**
 * Offline mirrors of chat-message tool schemas. Used as a golden harness so
 * staged / proposed tool args stay valid without calling the model.
 */

export const TOOL_NAMES = [
  'create_transaction',
  'set_balance',
  'create_debt',
  'log_borrowed_or_lent_money',
  'log_debt_payment',
  'create_budget',
  'create_goal',
  'create_category',
  'create_pocket',
  'create_recurring_transaction',
  'create_pact',
  'query_records',
  'get_spending_summary',
  'convert_currency',
  'update_record',
  'delete_record',
  'save_memory',
  'teach_categorization',
] as const

export type ToolName = (typeof TOOL_NAMES)[number]

/** Tools that stage a confirm card instead of applying immediately. */
export const STAGING_TOOLS = new Set<ToolName>([
  'update_record',
  'delete_record',
  'set_balance',
  'create_budget',
  'create_goal',
  'create_debt',
  'create_pocket',
  'create_recurring_transaction',
  'create_pact',
])

/** Tools that run immediately (lookups / memory / creates that may still confirm). */
export const IMMEDIATE_LOOKUP_TOOLS = new Set<ToolName>([
  'query_records',
  'get_spending_summary',
  'convert_currency',
])

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export type ValidationIssue = { path: string; message: string }

export type ValidationResult = { ok: true } | { ok: false; issues: ValidationIssue[] }

function fail(path: string, message: string): ValidationResult {
  return { ok: false, issues: [{ path, message }] }
}

function requireString(args: Record<string, unknown>, key: string): ValidationResult | string {
  const v = args[key]
  if (typeof v !== 'string' || !v.trim()) return fail(key, 'required non-empty string')
  return v
}

function requireNumber(args: Record<string, unknown>, key: string): ValidationResult | number {
  const v = args[key]
  if (typeof v !== 'number' || !Number.isFinite(v)) return fail(key, 'required finite number')
  return v
}

function optionalIsoDate(args: Record<string, unknown>, key: string): ValidationResult | null {
  if (args[key] == null) return null
  const v = args[key]
  if (typeof v !== 'string' || !ISO_DATE.test(v)) return fail(key, 'must be YYYY-MM-DD')
  return null
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

/**
 * Validate tool args against the same shape chat-message advertises to the model.
 * `categories` optionally constrains enum fields when provided.
 */
export function validateToolArgs(
  name: ToolName,
  args: unknown,
  opts: { categories?: string[] } = {},
): ValidationResult {
  if (!isRecord(args)) return fail('', 'args must be an object')
  const categories = opts.categories

  switch (name) {
    case 'create_transaction': {
      if (args.type !== 'expense' && args.type !== 'income') return fail('type', 'expense|income')
      const amount = requireNumber(args, 'amount')
      if (typeof amount !== 'number') return amount
      if (amount <= 0) return fail('amount', 'must be > 0')
      const category = requireString(args, 'category')
      if (typeof category !== 'string') return category
      if (categories && !categories.includes(category)) return fail('category', 'unknown category')
      const date = requireString(args, 'transaction_date')
      if (typeof date !== 'string') return date
      if (!ISO_DATE.test(date)) return fail('transaction_date', 'must be YYYY-MM-DD')
      if (args.account != null && typeof args.account !== 'string') {
        return fail('account', 'must be string')
      }
      return { ok: true }
    }
    case 'create_debt': {
      const n = requireString(args, 'name')
      if (typeof n !== 'string') return n
      if (args.direction !== 'i_owe' && args.direction !== 'owed_to_me') {
        return fail('direction', 'i_owe|owed_to_me')
      }
      const amount = requireNumber(args, 'amount')
      if (typeof amount !== 'number') return amount
      if (amount <= 0) return fail('amount', 'must be > 0')
      const due = optionalIsoDate(args, 'due_date')
      if (due && !due.ok) return due
      return { ok: true }
    }
    case 'log_borrowed_or_lent_money': {
      if (args.direction !== 'i_owe' && args.direction !== 'owed_to_me') {
        return fail('direction', 'i_owe|owed_to_me')
      }
      const amount = requireNumber(args, 'amount')
      if (typeof amount !== 'number') return amount
      if (amount <= 0) return fail('amount', 'must be > 0')
      const n = requireString(args, 'name')
      if (typeof n !== 'string') return n
      if (args.category != null) {
        if (typeof args.category !== 'string') return fail('category', 'must be string')
        if (categories && !categories.includes(args.category)) return fail('category', 'unknown category')
      }
      const due = optionalIsoDate(args, 'due_date')
      if (due && !due.ok) return due
      if (args.transaction_date != null) {
        if (typeof args.transaction_date !== 'string' || !ISO_DATE.test(args.transaction_date)) {
          return fail('transaction_date', 'must be YYYY-MM-DD')
        }
      }
      return { ok: true }
    }
    case 'log_debt_payment': {
      const id = requireString(args, 'id')
      if (typeof id !== 'string') return id
      if (args.amount != null) {
        if (typeof args.amount !== 'number' || !Number.isFinite(args.amount) || args.amount <= 0) {
          return fail('amount', 'must be > 0 when provided')
        }
      }
      const paid = optionalIsoDate(args, 'paid_date')
      if (paid && !paid.ok) return paid
      return { ok: true }
    }
    case 'create_budget': {
      const amount = requireNumber(args, 'amount')
      if (typeof amount !== 'number') return amount
      if (amount <= 0) return fail('amount', 'must be > 0')
      if (args.period !== 'weekly' && args.period !== 'monthly') return fail('period', 'weekly|monthly')
      if (args.category != null) {
        if (typeof args.category !== 'string') return fail('category', 'must be string')
        if (categories && !categories.includes(args.category)) return fail('category', 'unknown category')
      }
      return { ok: true }
    }
    case 'create_goal': {
      const n = requireString(args, 'name')
      if (typeof n !== 'string') return n
      const target = requireNumber(args, 'target_amount')
      if (typeof target !== 'number') return target
      if (target <= 0) return fail('target_amount', 'must be > 0')
      if (args.current_amount != null && typeof args.current_amount !== 'number') {
        return fail('current_amount', 'must be number')
      }
      const due = optionalIsoDate(args, 'target_date')
      if (due && !due.ok) return due
      if (args.icon != null && typeof args.icon !== 'string') {
        return fail('icon', 'must be string')
      }
      if (args.motivation != null && typeof args.motivation !== 'string') {
        return fail('motivation', 'must be string')
      }
      return { ok: true }
    }
    case 'create_category': {
      const n = requireString(args, 'name')
      if (typeof n !== 'string') return n
      return { ok: true }
    }
    case 'create_pocket': {
      const n = requireString(args, 'name')
      if (typeof n !== 'string') return n
      const kind = requireString(args, 'kind')
      if (typeof kind !== 'string') return kind
      if (args.opening_balance != null) {
        if (typeof args.opening_balance !== 'number' || !Number.isFinite(args.opening_balance)) {
          return fail('opening_balance', 'must be number')
        }
        if (args.opening_balance < 0) return fail('opening_balance', 'must be >= 0')
      }
      return { ok: true }
    }
    case 'create_recurring_transaction': {
      const amount = requireNumber(args, 'amount')
      if (typeof amount !== 'number') return amount
      if (amount <= 0) return fail('amount', 'must be > 0')
      if (args.type !== 'expense' && args.type !== 'income') return fail('type', 'expense|income')
      if (
        args.frequency !== 'daily' &&
        args.frequency !== 'weekly' &&
        args.frequency !== 'monthly' &&
        args.frequency !== 'yearly'
      ) {
        return fail('frequency', 'daily|weekly|monthly|yearly')
      }
      const next = requireString(args, 'next_run_date')
      if (typeof next !== 'string') return next
      if (!ISO_DATE.test(next)) return fail('next_run_date', 'must be YYYY-MM-DD')
      if (args.category != null) {
        if (typeof args.category !== 'string') return fail('category', 'must be string')
        if (categories && !categories.includes(args.category)) return fail('category', 'unknown category')
      }
      return { ok: true }
    }
    case 'create_pact': {
      const d = requireString(args, 'description')
      if (typeof d !== 'string') return d
      const end = requireString(args, 'end_date')
      if (typeof end !== 'string') return end
      if (!ISO_DATE.test(end)) return fail('end_date', 'must be YYYY-MM-DD')
      const start = optionalIsoDate(args, 'start_date')
      if (start && !start.ok) return start
      if (args.category != null) {
        if (typeof args.category !== 'string') return fail('category', 'must be string')
        if (categories && !categories.includes(args.category)) return fail('category', 'unknown category')
      }
      return { ok: true }
    }
    case 'query_records': {
      const domains = [
        'transaction',
        'debt',
        'budget',
        'goal',
        'category',
        'recurring',
        'pact',
      ] as const
      if (!domains.includes(args.domain as (typeof domains)[number])) {
        return fail('domain', domains.join('|'))
      }
      if (args.limit != null && (typeof args.limit !== 'number' || args.limit < 1)) {
        return fail('limit', 'must be >= 1')
      }
      for (const key of ['since', 'until'] as const) {
        if (args[key] != null && (typeof args[key] !== 'string' || !ISO_DATE.test(args[key] as string))) {
          return fail(key, 'must be YYYY-MM-DD')
        }
      }
      return { ok: true }
    }
    case 'get_spending_summary': {
      const since = requireString(args, 'since')
      if (typeof since !== 'string') return since
      if (!ISO_DATE.test(since)) return fail('since', 'must be YYYY-MM-DD')
      if (args.until != null && (typeof args.until !== 'string' || !ISO_DATE.test(args.until))) {
        return fail('until', 'must be YYYY-MM-DD')
      }
      return { ok: true }
    }
    case 'convert_currency': {
      const amount = requireNumber(args, 'amount')
      if (typeof amount !== 'number') return amount
      if (amount <= 0) return fail('amount', 'must be > 0')
      const from = requireString(args, 'from_currency')
      if (typeof from !== 'string') return from
      const to = requireString(args, 'to_currency')
      if (typeof to !== 'string') return to
      return { ok: true }
    }
    case 'set_balance': {
      const sourcesRaw = args.sources
      if (sourcesRaw != null) {
        if (!Array.isArray(sourcesRaw) || sourcesRaw.length === 0) {
          return fail('sources', 'non-empty array required')
        }
        for (let i = 0; i < sourcesRaw.length; i++) {
          const item = sourcesRaw[i]
          if (!isRecord(item)) return fail(`sources.${i}`, 'object required')
          if (typeof item.name !== 'string' || !item.name.trim()) {
            return fail(`sources.${i}.name`, 'required non-empty string')
          }
          if (typeof item.amount !== 'number' || !Number.isFinite(item.amount) || item.amount < 0) {
            return fail(`sources.${i}.amount`, 'must be >= 0')
          }
        }
        return { ok: true }
      }
      const amount = requireNumber(args, 'amount')
      if (typeof amount !== 'number') return amount
      if (amount < 0) return fail('amount', 'must be >= 0')
      if (args.account != null && typeof args.account !== 'string') {
        return fail('account', 'must be string')
      }
      return { ok: true }
    }
    case 'update_record': {
      const domains = [
        'transaction',
        'debt',
        'budget',
        'goal',
        'category',
        'wallet',
        'recurring',
        'pact',
      ] as const
      if (!domains.includes(args.domain as (typeof domains)[number])) {
        return fail('domain', domains.join('|'))
      }
      const id = requireString(args, 'id')
      if (typeof id !== 'string') return id
      if (!isRecord(args.changes) || Object.keys(args.changes).length === 0) {
        return fail('changes', 'non-empty object required')
      }
      return { ok: true }
    }
    case 'delete_record': {
      const domains = [
        'transaction',
        'debt',
        'budget',
        'goal',
        'category',
        'recurring',
        'pact',
      ] as const
      if (!domains.includes(args.domain as (typeof domains)[number])) {
        return fail('domain', domains.join('|'))
      }
      const id = requireString(args, 'id')
      if (typeof id !== 'string') return id
      return { ok: true }
    }
    case 'save_memory': {
      const kinds = ['note', 'mood', 'preference', 'fact'] as const
      if (!kinds.includes(args.kind as (typeof kinds)[number])) return fail('kind', kinds.join('|'))
      const content = requireString(args, 'content')
      if (typeof content !== 'string') return content
      return { ok: true }
    }
    case 'teach_categorization': {
      const match = requireString(args, 'match_value')
      if (typeof match !== 'string') return match
      const category = requireString(args, 'category')
      if (typeof category !== 'string') return category
      if (categories && !categories.includes(category)) return fail('category', 'unknown category')
      if (
        args.match_type != null &&
        args.match_type !== 'merchant_contains' &&
        args.match_type !== 'description_contains'
      ) {
        return fail('match_type', 'merchant_contains|description_contains')
      }
      return { ok: true }
    }
    default:
      return fail('', `unknown tool ${(name as string) || '?'}`)
  }
}

/**
 * Mirror of chat-message `toolFailed`: trail rows mark failure from result text.
 */
export function toolResultLooksFailed(result: string, threw = false): boolean {
  if (threw) return true
  return /^(Failed|Tool "|Amount must|Debt amount|Budget amount|Goal target|A category|A memory|I can't|I need|Nothing to|Unknown tool|Deleting )/i.test(
    result,
  )
}

/**
 * Lightweight offline router: maps a user utterance to the tool a well-behaved
 * companion should prefer. Not a model stand-in; documents product intent for
 * goldens. Returns null when the utterance is chat-only / ambiguous.
 */
export function inferPreferredTool(utterance: string): ToolName | null {
  const u = utterance.trim().toLowerCase()
  if (!u) return null

  if (
    /\balways\s+categorize\b/.test(u) ||
    /\bcategorize\s+\w+\s+as\b/.test(u) ||
    /\bteach\s+penda\b/.test(u) ||
    /\bteach\b.*\bcategor/.test(u)
  ) {
    return 'teach_categorization'
  }
  if (
    (/\bremember\b|\bdon'?t\s+forget\b|\bi\s+(prefer|hate|love)\b/.test(u) ||
      /\bstress-buy/.test(u)) &&
    !/\b(spent|paid|bought)\b/.test(u)
  ) {
    return 'save_memory'
  }
  if (
    /\bhow\s+much\s+(did\s+i|have\s+i)\s+spend/.test(u) ||
    /\bspending\s+(this|last)\b/.test(u) ||
    /\btotal\s+spend/.test(u)
  ) {
    return 'get_spending_summary'
  }
  if (
    /\b(convert|exchange\s+rate|fx)\b/.test(u) ||
    (/\b(what('?s|\s+is)|how\s+much\s+is)\b/.test(u) &&
      /\b(dollar|kwacha|euro|pound|usd|zmw|eur|gbp|\$|€|£)\b/.test(u)) ||
    /\b\d+(\.\d+)?\s*(dollars?|usd|euros?|eur|pounds?|gbp|kwacha|zmw)\s+in\b/.test(u)
  ) {
    return 'convert_currency'
  }
  if (
    /\b(find|show|list|look\s+up)\b.*\b(transaction|debt|budget|goal|categor|recurring|pact)/.test(u)
  ) {
    return 'query_records'
  }
  if (
    /\bhow\s+much\b.*\b(recurring\s+budget|budget)/.test(u) ||
    /\btotal\b.*\bbudget/.test(u) ||
    /\bmy\s+budgets?\b/.test(u)
  ) {
    return 'query_records'
  }
  if (
    /\d/.test(u) &&
    !/\b(goal|save for|target)\b/.test(u) &&
    (/\bmy\s+balance\s+is\b/.test(u) ||
      (/\bi\s+have\b/.test(u) &&
        (/\babout\b/.test(u) ||
          /\bin\b/.test(u) ||
          /\bcash\b/.test(u) ||
          /\bbalance\b/.test(u) ||
          /\btotal\b/.test(u) ||
          /\b(airtel|mtn|momo|zanaco|bank|mobile)\b/.test(u))) ||
      /\broughly\b/.test(u) ||
      /\bin\s+total\b/.test(u) ||
      /\bin\s+(airtel|mtn|momo|zanaco|cash|bank|mobile)\b/.test(u))
  ) {
    return 'set_balance'
  }
  if (
    /\bdelete\b|\bremove\b/.test(u) &&
    /\b(transaction|debt|budget|goal|categor|recurring|pact|subscription|bill)\b/.test(u)
  ) {
    return 'delete_record'
  }
  if (
    /\b(rename|change|update|edit|fix|pause)\b/.test(u) &&
    /\b(transaction|debt|budget|goal|categor|wallet|recurring|pact|subscription)\b/.test(u)
  ) {
    return 'update_record'
  }
  // Recategorizing an existing entry ends in an edit even when a new category has
  // to be created along the way, so the terminal tool is update_record. Creating
  // the category alone leaves the entry where it was.
  if (/\b(put|move|file|recategori[sz]e)\b/.test(u) && /\b(categor|under)\b/.test(u)) {
    return 'update_record'
  }

  // Repaying / settling an existing debt → log a payment against it (NOT editing
  // the principal or deleting the debt).
  const repayVerb =
    /\b(settle|settled|settling|repay|repaid|repaying)\b/.test(u) ||
    /\b(pay|paid|paying)\s+\w*\s*off\b/.test(u) ||
    /\bpaid\b[^.]*\b(toward|towards)\b/.test(u) ||
    /\b(log|record|make|add)\b[^.]*\bpayment\b/.test(u) ||
    /\bmark\b[^.]*\b(paid|settled|cleared)\b/.test(u)
  const mentionsDebt = /\b(loan|debt|iou|owe|owed|owing)\b/.test(u)
  if (repayVerb && mentionsDebt) {
    return 'log_debt_payment'
  }

  // Cash actually moved for a loan → atomic borrow/lend tool.
  const loanVerb = /\b(borrowed|lent)\b/.test(u) || /\bas a loan\b|\bloan\b/.test(u)
  const deniesCash = /\bno cash\b|\bcash (has )?not\b|\bnothing (paid|moved|exchanged)\b/.test(u)
  const cashMoved =
    !deniesCash && /\b(gave|got|received|sent|momo|airtel|handed)\b/.test(u)
  if (loanVerb && cashMoved) {
    return 'log_borrowed_or_lent_money'
  }

  // Promise / IOU with no cash movement. Skip "already paid" purchase phrasings.
  if (
    (/\b(iou|debt)\b/.test(u) || /\b(i\s+owe|owes?\s+me)\b/.test(u)) &&
    !cashMoved &&
    !/\balready\s+paid\b/.test(u) &&
    !/\b(spent|bought)\b/.test(u)
  ) {
    return 'create_debt'
  }

  if (
    /\b(every\s+(day|week|month|year)|monthly|weekly|daily|yearly)\b/.test(u) &&
    /\b(rent|netflix|salary|paycheck|subscription|bill|recurring)\b/.test(u)
  ) {
    return 'create_recurring_transaction'
  }
  if (
    /\b(add|create|set\s+up)\b/.test(u) &&
    /\brecurring\b/.test(u) &&
    !/\bbudget\b/.test(u)
  ) {
    return 'create_recurring_transaction'
  }
  if (/\b(pact|commitment|no\s+takeout|hold\s+me\s+to)\b/.test(u)) {
    return 'create_pact'
  }
  if (/\b(budget|cap\s+my|limit\s+my)\b/.test(u) && !/\bhow\s+are\s+my\s+budgets\b/.test(u)) {
    return 'create_budget'
  }
  if (
    /\b(savings?\s+goal|save\s+for|goal\s+for)\b/.test(u) ||
    /\b(move\s+out|buy\s+a\s+car|life\s+milestone|should\s+i\s+be\s+saving\s+for)\b/.test(u) ||
    /\bplan\s+for\s+(a\s+)?(car|house|wedding|trip|business)\b/.test(u)
  ) {
    return 'create_goal'
  }
  if (/\b(new|create|add)\s+(a\s+)?categor/.test(u)) {
    return 'create_category'
  }
  if (
    /\b(spent|paid|bought|received|earned|got\s+paid|income|expense)\b/.test(u) ||
    /\bi\s+spent\b|\blog\b/.test(u)
  ) {
    return 'create_transaction'
  }
  return null
}
