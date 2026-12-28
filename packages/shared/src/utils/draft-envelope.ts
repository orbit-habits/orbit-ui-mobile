import { isRecord } from './is-record'

export const CREATION_DRAFT_TTL_MS = 24 * 60 * 60 * 1000

const DRAFT_STORAGE_VERSION = 1

interface StoredDraftEnvelope<Draft> {
  version: number
  updatedAt: number
  draft: Draft
}

export function serializeCreationDraft<Draft>(draft: Draft, now = Date.now()): string {
  const envelope: StoredDraftEnvelope<Draft> = {
    version: DRAFT_STORAGE_VERSION,
    updatedAt: now,
    draft,
  }
  return JSON.stringify(envelope)
}

/** Reads the stored envelope that every device draft shares: its version, its age and its record. */
export function readDraftEnvelope(raw: string | null, now: number): { status: 'ok'; draft: Record<string, unknown> } | { status: 'empty' | 'expired' | 'invalid' } {
  if (raw === null) return { status: 'empty' }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { status: 'invalid' }
  }
  if (!isRecord(parsed) || parsed.version !== DRAFT_STORAGE_VERSION || typeof parsed.updatedAt !== 'number' || !Number.isFinite(parsed.updatedAt) || !isRecord(parsed.draft)) {
    return { status: 'invalid' }
  }
  if (now - parsed.updatedAt >= CREATION_DRAFT_TTL_MS) {
    return { status: 'expired' }
  }
  return { status: 'ok', draft: parsed.draft }
}
