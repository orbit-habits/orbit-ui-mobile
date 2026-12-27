import { vi } from 'vitest'

export interface OfflineQueueMockRow {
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

export function createInMemoryMutationQueueDatabase(rows: Map<string, OfflineQueueMockRow>) {
  return {
    execSync: vi.fn(),
    getAllSync: <T,>(sql: string) => {
      if (sql.startsWith('PRAGMA table_info')) return [{ name: 'meta' }] as T[]
      if (sql.startsWith('SELECT * FROM mutation_queue')) {
        return Array.from(rows.values())
          .sort((first, second) => first.timestamp - second.timestamp) as T[]
      }
      return [] as T[]
    },
    runSync: (sql: string, params: unknown[] = []) => {
      if (sql.startsWith('INSERT OR REPLACE INTO mutation_queue')) {
        const [id, timestamp, type, endpoint, method, payload, retries, maxRetries, meta] = params
        rows.set(String(id), {
          id: String(id),
          timestamp: Number(timestamp),
          type: String(type),
          endpoint: String(endpoint),
          method: String(method),
          payload: String(payload),
          retries: Number(retries),
          max_retries: Number(maxRetries),
          meta: typeof meta === 'string' ? meta : null,
        })
        return
      }
      if (sql === 'DELETE FROM mutation_queue' || sql.startsWith('DELETE FROM mutation_queue WHERE account_id IS ?')) {
        rows.clear()
        return
      }
      if (sql.startsWith('DELETE FROM mutation_queue WHERE id = ?')) {
        rows.delete(String(params[0]))
      }
    },
    getFirstSync: <T,>(sql: string) => (
      sql.startsWith('SELECT COUNT(*) as cnt')
        ? { cnt: rows.size } as T
        : null as T
    ),
    withTransactionSync: (task: () => void) => task(),
  }
}

export function createIdentityOfflineStateMock() {
  return {
    clearOfflineEntity: () => Promise.resolve(),
    getResolvedEntityId: (_entityType: string, id: string) => Promise.resolve(id),
    markOfflineTombstone: () => Promise.resolve(),
    resolveOfflineEntity: () => Promise.resolve(),
    setOfflineEntityStatus: () => Promise.resolve(),
    upsertOfflineEntity: () => Promise.resolve(),
  }
}
