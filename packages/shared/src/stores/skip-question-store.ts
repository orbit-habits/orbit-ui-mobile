import type { SkipQuestionItem } from '../utils/skip-question'

/** The open question "What do you want to skip?". `answer` takes the ids to skip, or null when the person closed the window. */
export interface SkipQuestion {
  items: readonly SkipQuestionItem[]
  answer: (ids: readonly string[] | null) => void
}

let open: SkipQuestion | null = null
const listeners = new Set<() => void>()

function show(next: SkipQuestion | null) {
  open = next
  for (const listener of listeners) listener()
}

/** One window answers for the wheel, the list, the page of a habit and the search, so each app mounts one host. */
export const skipQuestionStore = {
  get: () => open,
  getOnServer: (): SkipQuestion | null => null,
  subscribe: (listener: () => void) => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  },
}

export function askWhatToSkip(items: readonly SkipQuestionItem[]): Promise<readonly string[] | null> {
  open?.answer(null)
  return new Promise((resolve) => {
    const question: SkipQuestion = {
      items,
      answer: (ids) => {
        if (open === question) show(null)
        resolve(ids)
      },
    }
    show(question)
  })
}
