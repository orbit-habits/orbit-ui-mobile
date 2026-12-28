import type { CreationDraftStorage } from '../utils/creation-draft-keys'
import { editDraftStorageKey, readEditDraft, writeEditDraft, type EditDraftFlow, type EditDraftValues } from '../utils/edit-draft-storage'

/** The device storage of the drafts. A store that reads from disk loads the key first. */
export interface EditDraftStoragePort extends CreationDraftStorage {
  load?: (key: string) => Promise<void>
}

interface EditDraftHooks {
  useState: <T>(initial: T | (() => T)) => [T, (value: T | ((current: T) => T)) => void]
  useEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => void
  useRef: <T>(initial: T) => { current: T }
}

export interface EditDraftInput<Values extends EditDraftValues> {
  accountId: string | null
  flow: EditDraftFlow
  entityId: string | null | undefined
  /** The newest stored values, or null while they load. The draft waits for them. */
  stored: Values | null
  /** What the screen holds now, in the same shape as `stored`. */
  current: Values
  /** Puts the fields of a found draft on the screen. */
  restore: (fields: Partial<Values>) => void
}

export interface EditDraft {
  /** A draft came back when the screen opened, and the person has not discarded it. */
  restored: boolean
  /** The search for a stored draft ended, so the screen shows what the person will edit. */
  ready: boolean
  /** Deletes the draft and keeps it deleted while the screen closes, after a save or a confirmed discard. */
  forget: () => void
  /** Deletes the draft that came back. The screen then shows the stored values again. */
  discard: () => void
}

/**
 * Keeps the open edit of a habit, a goal, a progress or the name on the device while a person
 * types, the way GitHub keeps typed fields when a page closes: https://github.com/github/session-resume.
 * The draft belongs to the account and the edited thing, holds only the changed fields, and goes on
 * top of the newest stored values when the same screen opens again.
 */
export function createUseEditDraft({ useState, useEffect, useRef }: EditDraftHooks, storage: EditDraftStoragePort) {
  return function useEditDraft<Values extends EditDraftValues>({ accountId, flow, entityId, stored, current, restore }: EditDraftInput<Values>): EditDraft {
    const key = accountId && entityId ? editDraftStorageKey(accountId, flow, entityId) : null
    const [restored, setRestored] = useState(false)
    const [readyKey, setReadyKey] = useState<string | null>(null)
    const attempted = useRef<string | null>(null)
    const forgotten = useRef(false)
    const latest = useRef({ key, stored, restore })
    useEffect(() => {
      latest.current = { key, stored, restore }
    })
    useEffect(() => {
      if (key) return
      attempted.current = null
      forgotten.current = false
      setRestored(false)
      setReadyKey(null)
    }, [key])
    const hasStored = stored !== null
    useEffect(() => {
      if (!key || !hasStored || attempted.current === key) return
      attempted.current = key
      void (storage.load?.(key) ?? Promise.resolve()).then(() => {
        const { key: currentKey, stored: currentStored, restore: currentRestore } = latest.current
        if (currentKey !== key || !currentStored || forgotten.current) return
        const fields = readEditDraft(storage, key, currentStored)
        if (fields) {
          currentRestore(fields)
          setRestored(true)
        }
        setReadyKey(key)
      })
    }, [hasStored, key])

    const ready = key !== null && readyKey === key
    const storedText = JSON.stringify(stored)
    const currentText = JSON.stringify(current)
    useEffect(() => {
      if (!ready || !key || forgotten.current) return
      const { stored: currentStored } = latest.current
      if (!currentStored) return
      writeEditDraft(storage, key, JSON.parse(storedText) as Values, JSON.parse(currentText) as Values)
    }, [currentText, key, ready, storedText])

    return {
      restored,
      ready: ready || !key,
      forget: () => {
        forgotten.current = true
        setRestored(false)
        if (key) storage.removeItem(key)
      },
      discard: () => {
        setRestored(false)
        if (key) storage.removeItem(key)
      },
    }
  }
}
