import { beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { sessionToken } from '@/__tests__/support/session-token'
import { emptyHabitsPageFixture } from '../../test-support/hermetic/mock-api/fixtures/collections'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { notificationsFixture } from '../../test-support/hermetic/mock-api/fixtures/secondary'

const request = vi.hoisted(() => ({
  cookies: {} as Record<string, string>,
  results: new Map<unknown, unknown>(),
}))

// WHY: The server build of React keeps a `cache` result for one request. The client build, which this test loads, passes each call through. https://react.dev/reference/react/cache
vi.mock('react', async (importOriginal) => ({
  ...await importOriginal<typeof import('react')>(),
  cache: (read: () => unknown) => () => {
    if (!request.results.has(read)) request.results.set(read, read())
    return request.results.get(read)
  },
}))
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => name in request.cookies ? { value: request.cookies[name] } : undefined,
    set: () => { throw new Error('Cookies can only be modified in a Server Action or Route Handler.') },
  }),
  headers: async () => new Headers(),
}))
vi.mock('next/font/local', () => ({ default: () => ({ variable: '' }) }))
vi.mock('next-intl/server', () => ({ getLocale: async () => 'en', getMessages: async () => ({}) }))
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }))

const { default: RootLayout } = await import('@/app/layout')
const { default: TodayPage } = await import('@/app/(app)/(today)/page')

const api = vi.fn<(path: string) => Response>()
const readsOf = (path: string) => api.mock.calls.filter(([read]) => read.split('?')[0] === path)

async function renderTodayDocument() {
  const [, page] = await Promise.all([RootLayout({ children: null }), TodayPage({ searchParams: Promise.resolve({}) })])
  return (page as React.ReactElement<{ initialProfile: { name: string } | null; initialHabits: unknown }>).props
}

beforeEach(() => {
  request.results.clear()
  request.cookies = { auth_token: sessionToken(3600), refresh_token: 'refresh-1' }
  api.mockReset()
  api.mockImplementation((path) => {
    if (path === API.profile.get) return Response.json(profileFixture)
    if (path === API.notifications.list) return Response.json(notificationsFixture)
    if (path === API.auth.refresh) return Response.json({ token: sessionToken(3600), refreshToken: 'refresh-2' })
    return Response.json(emptyHabitsPageFixture)
  })
  vi.stubGlobal('fetch', async (url: string) => { const { pathname, search } = new URL(url); return api(pathname + search) })
})

describe('the account reads of one Today document', () => {
  it('asks for the profile one time', async () => {
    const page = await renderTodayDocument()

    expect(readsOf(API.profile.get)).toHaveLength(1)
    expect(page.initialProfile?.name).toBe(profileFixture.name)
  })

  it('shows the account and keeps the refresh token when the access token ends in 30 seconds', async () => {
    request.cookies.auth_token = sessionToken(30)

    const page = await renderTodayDocument()

    expect(readsOf(API.auth.refresh)).toHaveLength(0)
    expect(page.initialProfile?.name).toBe(profileFixture.name)
    expect(page.initialHabits).not.toBeNull()
  })

  it('leaves the account to the browser and keeps the refresh token when the access token expired', async () => {
    request.cookies.auth_token = sessionToken(-60)

    const page = await renderTodayDocument()

    expect(api).not.toHaveBeenCalled()
    expect(page).toMatchObject({ initialProfile: null, initialHabits: null })
  })

  it('leaves the account to the browser and keeps the refresh token when the API rejects the access token', async () => {
    api.mockImplementation(() => Response.json({ error: 'Unauthorized' }, { status: 401 }))

    const page = await renderTodayDocument()

    expect(readsOf(API.auth.refresh)).toHaveLength(0)
    expect(page).toMatchObject({ initialProfile: null, initialHabits: null })
  })
})
