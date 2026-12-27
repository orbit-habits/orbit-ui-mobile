import { API } from '../api'

const UNREAD_PHRASE = {
  read: false,
  emoji: null,
  frequencyUnit: null,
  frequencyQuantity: null,
  days: [],
  isFlexible: false,
  flexibleTarget: null,
  dueTime: null,
  subHabits: [],
  checklistItems: [],
}

export const DAILY_AT_SEVEN = {
  read: true,
  emoji: null,
  frequencyUnit: 'Day',
  frequencyQuantity: 1,
  days: [],
  isFlexible: false,
  flexibleTarget: null,
  dueTime: '07:00',
  subHabits: [],
  checklistItems: [],
}

export type GuidedPhraseReadMock = {
  mockReturnValueOnce: (value: Promise<typeof DAILY_AT_SEVEN | null>) => unknown
}

export function createDeferredPhraseRead(read: GuidedPhraseReadMock) {
  let arrive!: (response: typeof DAILY_AT_SEVEN | null) => void
  read.mockReturnValueOnce(new Promise((resolve) => { arrive = resolve }))
  return { arrive: (response: typeof DAILY_AT_SEVEN | null) => arrive(response) }
}

export function createGuidedPhraseApiFetch(handlers: {
  read: (body: unknown) => unknown
  interpret: (body: unknown) => unknown
}) {
  return async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, 'http://localhost').pathname
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    if (path === API.habits.readPhrase) return Response.json((await handlers.read(body)) ?? UNREAD_PHRASE)
    if (path !== API.habits.interpretDate) throw new Error(`Unexpected request: ${path}`)
    try {
      return Response.json(await handlers.interpret(body))
    } catch (error) {
      if (error instanceof Error && 'errorCode' in error && typeof error.errorCode === 'string') {
        return Response.json({ error: error.message, errorCode: error.errorCode }, { status: 429 })
      }
      throw error
    }
  }
}
