const queueClearListeners = new Set<() => void>()

/** Runs `listener` when the offline queue is cleared. It lives apart from the queue so that an import cycle with the auth store cannot reach it before it exists. */
export function subscribeQueueClear(listener: () => void): () => void {
  queueClearListeners.add(listener)
  return () => { queueClearListeners.delete(listener) }
}

export function notifyQueueCleared(): void {
  for (const listener of queueClearListeners) listener()
}
