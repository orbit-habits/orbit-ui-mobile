import { replaceEqualDeep } from '@tanstack/query-core'
import { z } from 'zod'
import { lastKnownFlagsOf, type LastKnownFlags } from '../utils/config'
import { appConfigSchema, DEFAULT_CONFIG, type AppConfig } from '../types/config'

interface ConfigStorage {
  read: () => Promise<string | null>
  write: (value: string) => Promise<void>
  clear: () => Promise<void>
}

export type { LastKnownFlags }

/** A synchronous store of the last known flags, so the first frame of a launch reads them before any request ends. */
export interface FlagStorage {
  read: () => string | null
  write: (value: string) => void
}

export interface ConfigSnapshot {
  accountId: string | null
  generation: number
  config: AppConfig | undefined
  flags: LastKnownFlags | undefined
}

export interface ConfigCache {
  getSnapshot: () => ConfigSnapshot
  getServerSnapshot: () => ConfigSnapshot
  subscribe: (listener: () => void) => () => void
  setAccount: (accountId: string | null) => void
  fetch: (scope: ConfigSnapshot, request: () => Promise<unknown>, signal?: AbortSignal) => Promise<AppConfig>
}

const storedConfigSchema = z.object({ accountId: z.string(), config: appConfigSchema })
const storedFlagsSchema = z.record(z.string(), z.boolean())
const initialSnapshot: ConfigSnapshot = { accountId: null, generation: 0, config: undefined, flags: undefined }

export function createConfigCache(reportError: (error: unknown) => void, storage?: ConfigStorage, flagStorage?: FlagStorage): ConfigCache {
  let snapshot = { ...initialSnapshot, flags: readFlags() }
  let requestSequence = 0
  let storageQueue = Promise.resolve()
  const listeners = new Set<() => void>()
  function readFlags(): LastKnownFlags | undefined {
    try {
      const raw = flagStorage?.read()
      return raw ? storedFlagsSchema.parse(JSON.parse(raw)) : undefined
    } catch (error) {
      reportError(error)
      return undefined
    }
  }
  const publish = (next: ConfigSnapshot) => {
    snapshot = next
    for (const listener of listeners) listener()
  }
  const enqueue = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = storageQueue.then(operation)
    storageQueue = result.then(() => {}, () => {
      // WHY: Each caller reports its own failure, and the queue only has to run the next operation: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise/then
    })
    return result
  }
  const isCurrent = (scope: ConfigSnapshot) => scope.accountId === snapshot.accountId
    && scope.generation === snapshot.generation

  async function restore(scope: ConfigSnapshot): Promise<void> {
    if (!storage || snapshot.config) return
    try {
      const raw = await enqueue(storage.read)
      if (!raw || !isCurrent(scope)) return
      const stored = storedConfigSchema.parse(JSON.parse(raw))
      if (stored.accountId === scope.accountId) publish({ ...snapshot, config: stored.config, flags: lastKnownFlagsOf(stored.config) })
      else await enqueue(storage.clear)
    } catch (error) {
      reportError(error)
      if (isCurrent(scope)) await enqueue(storage.clear).catch(reportError)
    }
  }

  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => initialSnapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    setAccount: (accountId: string | null) => {
      if (snapshot.accountId === accountId) {
        if (storage && accountId === null) void enqueue(storage.clear).catch(reportError)
        return
      }
      const previousAccountId = snapshot.accountId
      publish({ accountId, generation: snapshot.generation + 1, config: undefined, flags: previousAccountId === null ? snapshot.flags : undefined })
      if (storage && previousAccountId !== null) void enqueue(storage.clear).catch(reportError)
    },
    fetch: async (scope: ConfigSnapshot, request: () => Promise<unknown>, signal?: AbortSignal): Promise<AppConfig> => {
      if (!scope.accountId || !isCurrent(scope) || signal?.aborted) return DEFAULT_CONFIG
      const sequence = ++requestSequence
      const canCommit = () => isCurrent(scope) && sequence === requestSequence && !signal?.aborted
      await restore(scope)
      if (!canCommit()) return DEFAULT_CONFIG
      const parsed = appConfigSchema.parse(await request())
      if (!canCommit()) return DEFAULT_CONFIG
      const config = replaceEqualDeep(snapshot.config, parsed)
      const flags = replaceEqualDeep(snapshot.flags, lastKnownFlagsOf(config))
      if (config !== snapshot.config || flags !== snapshot.flags) publish({ ...snapshot, config, flags })
      try {
        flagStorage?.write(JSON.stringify(flags))
      } catch (error) {
        reportError(error)
      }
      if (storage) {
        void enqueue(async () => {
          if (canCommit()) await storage.write(JSON.stringify({ accountId: scope.accountId, config }))
        }).catch(reportError)
      }
      return config
    },
  }
}
