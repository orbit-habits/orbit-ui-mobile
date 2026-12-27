export type ConversationEntry = 'open' | 'proactive'

const PARAM = 'orbit'

function isConversationEntry(value: string | null): value is ConversationEntry {
  return value === 'open' || value === 'proactive'
}

export function readConversationEntry(params: Pick<URLSearchParams, 'get'>): ConversationEntry | null {
  const entry = params.get(PARAM)
  return isConversationEntry(entry) ? entry : null
}

export function buildConversationEntryHref(entry: ConversationEntry): string {
  return `/?${PARAM}=${entry}`
}
