import * as SQLite from 'expo-sqlite'
import { notifyQueueCleared } from './offline-queue-clear'
import { useAuthStore } from '@/stores/auth-store'
import {
  mutationEntityTypeSchema,
  mutationScopeSchema,
  type MutationEntityType,
  type ParentPromptContinuation,
  type MutationScope,
  type PersistedQueuedMutation,
  type QueuedMutation,
  type QueuedMutationStatus,
} from '@orbit/shared/types/sync'

let db: SQLite.SQLiteDatabase | null = null

interface QueueMetaRow {
  parentPromptContinuation?: ParentPromptContinuation
  scope?: MutationScope
  entityType?: MutationEntityType
  status?: QueuedMutationStatus
  dedupeKey?: string | null
  targetEntityId?: string | null
  clientEntityId?: string | null
  dependsOn?: string[]
  lastError?: string | null
  intent?: 'log' | 'unlog'
  joinKey?: string
}

interface QueueRow {
  id: string
  timestamp: number
  type: string
  endpoint: string
  method: string
  payload: string
  retries: number
  max_retries: number
  meta: string | null
}

type QueueListener = (count: number) => void

const queueListeners = new Set<QueueListener>()
export { subscribeQueueClear } from './offline-queue-clear'

function getDb(): SQLite.SQLiteDatabase {
  if (!db) {
    db = SQLite.openDatabaseSync('orbit_offline.db')
    db.execSync(`
      CREATE TABLE IF NOT EXISTS mutation_queue (
        id TEXT PRIMARY KEY NOT NULL,
        timestamp INTEGER NOT NULL,
        type TEXT NOT NULL,
        endpoint TEXT NOT NULL,
        method TEXT NOT NULL,
        payload TEXT,
        retries INTEGER NOT NULL DEFAULT 0,
        max_retries INTEGER NOT NULL DEFAULT 3,
        meta TEXT,
        account_id TEXT,
        owner_state TEXT NOT NULL DEFAULT 'legacy'
      );
    `)

    const columns = db.getAllSync<{ name: string }>('PRAGMA table_info(mutation_queue)')
    if (!columns.some((column) => column.name === 'sequence')) {
      const database = db
      database.withTransactionSync(() => {
        database.execSync('ALTER TABLE mutation_queue ADD COLUMN sequence INTEGER;')
        database.execSync('UPDATE mutation_queue SET sequence = rowid;')
      })
    }
    if (!columns.some((column) => column.name === 'meta')) {
      db.execSync('ALTER TABLE mutation_queue ADD COLUMN meta TEXT;')
    }
    if (!columns.some((column) => column.name === 'account_id')) {
      db.execSync('ALTER TABLE mutation_queue ADD COLUMN account_id TEXT;')
    }
    if (!columns.some((column) => column.name === 'owner_state')) {
      const database = db
      database.withTransactionSync(() => {
        database.execSync("ALTER TABLE mutation_queue ADD COLUMN owner_state TEXT NOT NULL DEFAULT 'legacy';")
        database.runSync("UPDATE mutation_queue SET owner_state = 'account' WHERE account_id IS NOT NULL")
      })
    }
  }
  return db
}

function emitQueueCount(): void {
  const current = count()
  for (const listener of queueListeners) {
    listener(current)
  }
}

export function subscribeQueueCount(listener: QueueListener): () => void {
  queueListeners.add(listener)
  const unsubscribeAuth = useAuthStore.subscribe((state, previous) => {
    if (state.isAuthenticated !== previous.isAuthenticated || state.user?.userId !== previous.user?.userId) listener(count())
  })
  listener(count())
  return () => {
    unsubscribeAuth()
    queueListeners.delete(listener)
  }
}

function parseJson<T>(value: string | null): T | null {
  if (!value) return null
  try {
    return JSON.parse(value) as T
  } catch {
    return null
  }
}

function buildMeta(mutation: PersistedQueuedMutation): QueueMetaRow {
  return {
    ...(mutation.parentPromptContinuation ? { parentPromptContinuation: mutation.parentPromptContinuation } : {}),
    scope: mutation.scope,
    entityType: mutation.entityType,
    status: mutation.status ?? 'pending',
    dedupeKey: mutation.dedupeKey ?? null,
    targetEntityId: mutation.targetEntityId ?? null,
    clientEntityId: mutation.clientEntityId ?? null,
    dependsOn: mutation.dependsOn ?? [],
    lastError: mutation.lastError ?? null,
    ...(mutation.intent ? { intent: mutation.intent } : {}),
    ...(mutation.joinKey ? { joinKey: mutation.joinKey } : {}),
  }
}

function mapRow(row: QueueRow): PersistedQueuedMutation {
  const meta = parseJson<QueueMetaRow>(row.meta) ?? {}
  const scope = mutationScopeSchema.safeParse(meta.scope)
  const entityType = mutationEntityTypeSchema.safeParse(meta.entityType)

  return {
    id: row.id,
    timestamp: row.timestamp,
    type: row.type,
    endpoint: row.endpoint,
    method: row.method as 'POST' | 'PUT' | 'DELETE',
    payload: parseJson(row.payload),
    retries: row.retries,
    maxRetries: row.max_retries,
    ...(meta.parentPromptContinuation ? { parentPromptContinuation: meta.parentPromptContinuation } : {}),
    scope: scope.success ? scope.data : undefined,
    entityType: entityType.success ? entityType.data : undefined,
    status: meta.status ?? 'pending',
    dedupeKey: meta.dedupeKey ?? null,
    targetEntityId: meta.targetEntityId ?? null,
    clientEntityId: meta.clientEntityId ?? null,
    dependsOn: meta.dependsOn ?? [],
    lastError: meta.lastError ?? null,
    ...(meta.intent === 'log' || meta.intent === 'unlog' ? { intent: meta.intent } : {}),
    ...(typeof meta.joinKey === 'string' ? { joinKey: meta.joinKey } : {}),
  }
}

function currentAccountId(): string | null {
  const { isAuthenticated, user } = useAuthStore.getState()
  return isAuthenticated ? user?.userId ?? null : null
}

function upsert(database: SQLite.SQLiteDatabase, mutation: PersistedQueuedMutation, accountId: string | null): void {
  database.runSync(
    `INSERT OR REPLACE INTO mutation_queue (id, timestamp, type, endpoint, method, payload, retries, max_retries, meta, account_id, owner_state, sequence)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(
       (SELECT sequence FROM mutation_queue WHERE id = ?),
       (SELECT COALESCE(MAX(sequence), 0) + 1 FROM mutation_queue)))`,
    [
      mutation.id,
      mutation.timestamp,
      mutation.type,
      mutation.endpoint,
      mutation.method,
      JSON.stringify(mutation.payload ?? null),
      mutation.retries,
      mutation.maxRetries,
      JSON.stringify(buildMeta(mutation)),
      accountId,
      accountId === null ? 'anonymous' : 'account',
      mutation.id,
    ],
  )
}

function storeChanges(existing: readonly PersistedQueuedMutation[], next: readonly PersistedQueuedMutation[]): void {
  const database = getDb()
  const accountId = currentAccountId()
  const stored = new Set(existing)
  const retainedIds = new Set(next.map((mutation) => mutation.id))
  database.withTransactionSync(() => {
    for (const { id } of existing) {
      if (!retainedIds.has(id)) database.runSync('DELETE FROM mutation_queue WHERE id = ?', [id])
    }
    if (accountId !== null) claimAnonymous(database, accountId)
    for (const mutation of next) {
      if (!stored.has(mutation)) upsert(database, mutation, accountId)
    }
  })
  emitQueueCount()
}

function claimAnonymous(database: SQLite.SQLiteDatabase, accountId: string): void {
  database.runSync("UPDATE mutation_queue SET account_id = ?, owner_state = 'account' WHERE owner_state = 'anonymous'", [accountId])
}

function isCreateType(type: string): boolean {
  return type === 'createHabit' || type === 'createGoal' || type === 'createTag'
}

const MERGE_INTO_CREATE_TYPES = new Set<string>([
  'updateHabit',
  'updateChecklist',
  'assignTags',
  'updateGoal',
  'updateTag',
])

const DROP_CREATE_TYPES = new Set<string>([
  'deleteHabit',
  'bulkCascadeDeleteHabits',
  'deleteGoal',
  'deleteTag',
])

const LAST_WRITE_WINS_TYPES = new Set<string>([
  'setLanguage',
  'setWeekStartDay',
  'setClockFormat',
  'setColorScheme',
  'setThemePreference',
  'setTimeZone',
  'setAiSummary',
  'setProactiveAi',
  'setMascotMotion',
  'setShowGeneralOnToday',
  'completeOnboarding',
  'dismissCalendarPrompt',
  'reorderHabits',
  'reorderGoals',
  'markAllNotificationsRead',
  'deleteAllNotifications',
])

const FIRST_WRITE_WINS_TYPES = new Set<string>(['logHabit'])

/** A change with no answer for this long shows "Sending 1 change." A normal answer comes before it and shows no notice. */
export const TAP_SEND_NOTICE_MS = 5_000
const tapSends = new Map<string, { startedAt: number; timer: ReturnType<typeof setTimeout>; done: Promise<void>; finished: () => void }>()
export const ACCOUNT_TIMEZONE_DEPENDENCY = 'offline-account-timezone'

export function accountTimezoneDependency(timezoneMutationId: string): string {
  return `${ACCOUNT_TIMEZONE_DEPENDENCY}:${timezoneMutationId}`
}

export function findUnfinalizedFirstWrite(
  mutation: Pick<QueuedMutation, 'type' | 'dedupeKey'>,
): PersistedQueuedMutation | null {
  return findFirstWrite(getAll(), mutation)
}

function findFirstWrite(
  queued: PersistedQueuedMutation[],
  mutation: Pick<QueuedMutation, 'type' | 'dedupeKey'>,
): PersistedQueuedMutation | null {
  if (!mutation.dedupeKey || !FIRST_WRITE_WINS_TYPES.has(mutation.type)) return null

  // WHY: a row that its tap sends now is no queued write yet, so an undo right after a check goes out at once, https://github.com/orbit-habits/orbit-tickets/issues/3167
  return queued.find(
    (queuedMutation) =>
      !tapSends.has(queuedMutation.id) &&
      queuedMutation.type === mutation.type &&
      queuedMutation.dedupeKey === mutation.dedupeKey,
  ) ?? null
}

export function waitForFirstWriteFinalization(
  mutation: Pick<QueuedMutation, 'type' | 'dedupeKey'>,
): Promise<void> {
  if (!findUnfinalizedFirstWrite(mutation)) return Promise.resolve()

  return new Promise((resolve) => {
    const unsubscribe = subscribeQueueCount(() => {
      if (findUnfinalizedFirstWrite(mutation)) return
      unsubscribe()
      resolve()
    })
  })
}

function mergePayload(existing: unknown, incoming: unknown): unknown {
  if (
    existing &&
    incoming &&
    typeof existing === 'object' &&
    typeof incoming === 'object' &&
    !Array.isArray(existing) &&
    !Array.isArray(incoming)
  ) {
    return {
      ...(existing as Record<string, unknown>),
      ...(incoming as Record<string, unknown>),
    }
  }

  return incoming
}

function compactQueuedMutations(
  existing: PersistedQueuedMutation[],
  incoming: PersistedQueuedMutation,
): { mutations: PersistedQueuedMutation[]; compactedCreate: PersistedQueuedMutation | null } {
  let next = [...existing]

  if (incoming.dedupeKey && LAST_WRITE_WINS_TYPES.has(incoming.type)) {
    next = next.filter((mutation) => mutation.dedupeKey !== incoming.dedupeKey)
  }

  const entityKey = incoming.clientEntityId ?? incoming.targetEntityId
  if (entityKey) {
    const createIndex = next.findIndex(
      (mutation) =>
        isCreateType(mutation.type) &&
        (mutation.clientEntityId ?? mutation.targetEntityId) === entityKey,
    )
    const createMutation = createIndex >= 0 ? next[createIndex] : undefined
    const hasInterveningUpdate = next.some((mutation, index) =>
      index > createIndex && MERGE_INTO_CREATE_TYPES.has(mutation.type) &&
      (mutation.clientEntityId ?? mutation.targetEntityId) === entityKey,
    )

    if (
      createMutation &&
      createMutation.status === 'pending' &&
      createMutation.retries === 0 &&
      !hasInterveningUpdate &&
      MERGE_INTO_CREATE_TYPES.has(incoming.type) &&
      !(incoming.type === 'updateHabit' && incoming.payload && typeof incoming.payload === 'object' &&
        ('parentId' in incoming.payload || 'clearParent' in incoming.payload))
    ) {
      next[createIndex] = {
        ...createMutation,
        payload: mergePayload(createMutation.payload, incoming.payload),
      }
      return { mutations: next, compactedCreate: null }
    }

    if (
      createMutation &&
      createMutation.status === 'pending' &&
      createMutation.retries === 0 &&
      DROP_CREATE_TYPES.has(incoming.type)
    ) {
      next.splice(createIndex, 1)
      return { mutations: next, compactedCreate: createMutation }
    }
  }

  next.push(incoming)
  return { mutations: next, compactedCreate: null }
}

function replaceValue(value: unknown, oldId: string, newId: string): unknown {
  if (value === oldId) return newId

  if (Array.isArray(value)) {
    return value.map((entry) => replaceValue(entry, oldId, newId))
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
        key,
        replaceValue(entry, oldId, newId),
      ]),
    )
  }

  if (typeof value === 'string' && value.includes(oldId)) {
    return value.split(oldId).join(newId)
  }

  return value
}

export function enqueue(
  mutation: Omit<QueuedMutation, 'retries' | 'maxRetries'> & {
    retries?: number
    maxRetries?: number
  },
): string {
  return enqueueWithCompaction(mutation).id
}

/**
 * Stores a change before its tap sends it, so a closed app or a request with no answer loses nothing: the next start sends the row alone
 * with its own id as the Idempotency-Key. The row counts in the notice only after `TAP_SEND_NOTICE_MS`, and a flush skips it while this
 * process sends it. https://developer.android.com/topic/architecture/data-layer/offline-first
 */
export function storeBeforeSend(mutation: QueuedMutation): void {
  const timer = setTimeout(emitQueueCount, TAP_SEND_NOTICE_MS)
  let finished!: () => void
  const done = new Promise<void>((resolve) => { finished = resolve })
  tapSends.set(mutation.id, { startedAt: Date.now(), timer, done, finished })
  upsert(getDb(), { ...mutation, dependsOn: mutation.dependsOn ?? [] }, currentAccountId())
  emitQueueCount()
}

export function endTapSend(id: string): void {
  const send = tapSends.get(id)
  if (!send) return
  clearTimeout(send.timer)
  tapSends.delete(id)
  send.finished()
  emitQueueCount()
}

export function isTapSending(id: string): boolean {
  return tapSends.has(id)
}

/** Ends when the tap that sends `id` has its answer or its failure, or at once when no tap sends it. */
export function tapSendEnd(id: string): Promise<void> | null {
  return tapSends.get(id)?.done ?? null
}

export interface QueueCounts {
  /** Every row, also one that its tap sends now: the question of the sign-out counts it (#3164). */
  all: number
  /** The rows of the notice: a row that its tap sends counts after `TAP_SEND_NOTICE_MS`. */
  notice: number
  /** The rows that its tap sends for `TAP_SEND_NOTICE_MS` or more. */
  sending: number
  /** The rows that a flush can send now. */
  replayable: number
}

export function queueCounts(all = count(), now = Date.now()): QueueCounts {
  if (all === 0 || tapSends.size === 0) return { all, notice: all, sending: 0, replayable: all }
  const ids = new Set(getAll().map((mutation) => mutation.id))
  let young = 0
  let sending = 0
  for (const [id, send] of tapSends) {
    if (!ids.has(id)) continue
    if (now - send.startedAt < TAP_SEND_NOTICE_MS) young += 1
    else sending += 1
  }
  return { all, notice: all - young, sending, replayable: all - young - sending }
}

function keptTimezoneWrite(existing: PersistedQueuedMutation[], normalized: QueuedMutation): string | null {
  if (normalized.type !== 'setTimeZone' || normalized.dedupeKey !== 'profile-timezone-auto') return null
  const pendingTimezone = existing.find((queued) =>
    queued.type === normalized.type && queued.dedupeKey === normalized.dedupeKey)
  if (!pendingTimezone) return null
  const hasDependentHabit = existing.some((queued) =>
    queued.dependsOn?.includes(accountTimezoneDependency(pendingTimezone.id)))
  const samePayload = JSON.stringify(pendingTimezone.payload) === JSON.stringify(normalized.payload)
  if (!hasDependentHabit && !samePayload) return null
  const droppedDependency = accountTimezoneDependency(normalized.id)
  const retainedDependency = accountTimezoneDependency(pendingTimezone.id)
  if (samePayload && droppedDependency !== retainedDependency && existing.some((queued) => queued.dependsOn?.includes(droppedDependency))) {
    storeChanges(existing, existing.map((queued) => queued.dependsOn?.includes(droppedDependency) ? {
      ...queued,
      dependsOn: queued.dependsOn.map((dependency) => dependency === droppedDependency ? retainedDependency : dependency),
    } : queued))
  }
  return pendingTimezone.id
}

export function enqueueWithCompaction(
  mutation: Omit<QueuedMutation, 'retries' | 'maxRetries'> & {
    retries?: number
    maxRetries?: number
  },
  replacing?: string,
): { id: string; compactedCreate: PersistedQueuedMutation | null } {
  const normalized: QueuedMutation = {
    ...mutation,
    retries: mutation.retries ?? 0,
    maxRetries: mutation.maxRetries ?? 3,
    status: mutation.status ?? 'pending',
    dependsOn: mutation.dependsOn ?? [],
  }

  const stored = getForAccount(currentAccountId())
  const existing = replacing === undefined ? stored : stored.filter((queued) => queued.id !== replacing)
  const existingMutation = findFirstWrite(existing, normalized)

  if (existingMutation) {
    if (existing !== stored) storeChanges(stored, existing)
    return { id: existingMutation.id, compactedCreate: null }
  }

  const keptTimezone = keptTimezoneWrite(existing, normalized)
  if (keptTimezone !== null) {
    if (replacing !== undefined) remove(replacing)
    return { id: keptTimezone, compactedCreate: null }
  }

  const compacted = compactQueuedMutations(existing, normalized)
  storeChanges(stored, compacted.mutations)
  return { id: normalized.id, compactedCreate: compacted.compactedCreate }
}

export function getAll(): PersistedQueuedMutation[] {
  const accountId = currentAccountId()
  return accountId === null ? [] : getForAccount(accountId)
}

function getForAccount(accountId: string | null): PersistedQueuedMutation[] {
  const database = getDb()
  const rows = database.getAllSync<QueueRow>("SELECT * FROM mutation_queue WHERE owner_state != 'legacy' AND (account_id IS ? OR owner_state = 'anonymous') ORDER BY timestamp ASC, sequence ASC", [accountId])
  return rows.map(mapRow)
}

export function getById(id: string): PersistedQueuedMutation | null {
  return getAll().find((mutation) => mutation.id === id) ?? null
}

export function update(id: string, patch: Partial<PersistedQueuedMutation>): void {
  const existing = getById(id)
  if (!existing) return
  upsert(getDb(), { ...existing, ...patch, dependsOn: patch.dependsOn ?? existing.dependsOn }, currentAccountId())
  emitQueueCount()
}

/** Writes the same patch to many queued mutations in one transaction. */
export function updateMany(ids: readonly string[], patch: Partial<PersistedQueuedMutation>): void {
  const wanted = new Set(ids)
  const existing = getAll()
  storeChanges(existing, existing.map((mutation) =>
    wanted.has(mutation.id) ? { ...mutation, ...patch, dependsOn: patch.dependsOn ?? mutation.dependsOn } : mutation))
}

export function remove(id: string): void {
  if (!getById(id)) return
  const database = getDb()
  database.runSync('DELETE FROM mutation_queue WHERE id = ?', [id])
  emitQueueCount()
}

export function replaceEntityReferences(oldId: string, newId: string): void {
  if (currentAccountId() === null) return
  const existing = getAll()
  storeChanges(existing, existing.map((mutation) => JSON.stringify(mutation).includes(oldId) ? {
    ...mutation,
    endpoint: mutation.endpoint.includes(oldId)
      ? mutation.endpoint.split(oldId).join(newId)
      : mutation.endpoint,
    payload: replaceValue(mutation.payload, oldId, newId),
    targetEntityId: mutation.targetEntityId === oldId ? newId : mutation.targetEntityId,
    clientEntityId: mutation.clientEntityId === oldId ? newId : mutation.clientEntityId,
    dependsOn: mutation.dependsOn?.map((id) => (id === oldId ? newId : id)) ?? [],
  } : mutation))
}

export function clear(): void {
  const database = getDb()
  database.runSync('DELETE FROM mutation_queue')
  notifyQueueCleared()
  emitQueueCount()
}

export function count(): number {
  const accountId = currentAccountId()
  if (accountId === null) return 0
  const database = getDb()
  const row = database.getFirstSync<{ cnt: number }>("SELECT COUNT(*) as cnt FROM mutation_queue WHERE owner_state != 'legacy' AND (account_id = ? OR owner_state = 'anonymous')", [accountId])
  return row?.cnt ?? 0
}

export function retainAccount(accountId: string): void {
  const database = getDb()
  database.withTransactionSync(() => {
    database.runSync("DELETE FROM mutation_queue WHERE owner_state = 'legacy' OR (account_id IS NOT NULL AND account_id != ?)", [accountId])
    claimAnonymous(database, accountId)
  })
  emitQueueCount()
}

export function claimLegacyAccount(accountId: string): void {
  getDb().runSync("UPDATE mutation_queue SET account_id = ?, owner_state = 'account' WHERE owner_state = 'legacy'", [accountId])
  emitQueueCount()
}

export function discardLegacy(): void {
  getDb().runSync("DELETE FROM mutation_queue WHERE owner_state = 'legacy'")
  emitQueueCount()
}
