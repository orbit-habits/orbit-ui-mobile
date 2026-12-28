import type { NormalizedHabit } from '../types/habit'
import type { SkipQuestionItem } from '../utils/skip-question'

/** The open question "What do you want to skip?". `answer` takes the ids to skip, or null when the person closed the window. */
export interface SkipQuestion {
  items: readonly SkipQuestionItem[]
  answer: (ids: readonly string[] | null) => void
}

/** A skip from a place that does not hold the whole day, such as the page of a habit or the search. The host reads the day, asks and writes. */
export interface SkipRequest {
  habit: NormalizedHabit
  date: string
  today: string
  /** Runs before the question opens. */
  onAsk?: () => void
  /** Takes true when the skip is written. */
  done: (written: boolean) => void
}

function createPlace<Item>() {
  let open: Item | null = null
  const listeners = new Set<() => void>()
  return {
    show: (next: Item | null): void => {
      open = next
      for (const listener of listeners) listener()
    },
    store: {
      get: (): Item | null => open,
      getOnServer: (): Item | null => null,
      subscribe: (listener: () => void): (() => void) => {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
    },
  }
}

const questions = createPlace<SkipQuestion>()
const requests = createPlace<SkipRequest>()

/** One window answers for the wheel, the list, the page of a habit and the search, so each app mounts one host. */
export const skipQuestionStore = questions.store
export const skipRequestStore = requests.store

export function askWhatToSkip(items: readonly SkipQuestionItem[]): Promise<readonly string[] | null> {
  questions.store.get()?.answer(null)
  return new Promise((resolve) => {
    const question: SkipQuestion = {
      items,
      answer: (ids) => {
        if (questions.store.get() === question) questions.show(null)
        resolve(ids)
      },
    }
    questions.show(question)
  })
}

export function requestSkip(input: Omit<SkipRequest, 'done'>): Promise<boolean> {
  requests.store.get()?.done(false)
  return new Promise((resolve) => {
    const request: SkipRequest = {
      ...input,
      done: (written) => {
        if (requests.store.get() === request) requests.show(null)
        resolve(written)
      },
    }
    requests.show(request)
  })
}

/** Closes the question and the request with no skip, for example when the account changes. */
export function leaveSkipQuestion(): void {
  questions.store.get()?.answer(null)
  requests.store.get()?.done(false)
}
