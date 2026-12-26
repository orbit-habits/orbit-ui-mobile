import type { ReactNode } from 'react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { proactiveApiResponses } from '@orbit/shared/__tests__/factories'
import { API } from '@orbit/shared/api'
import { proactiveKeys } from '@orbit/shared/query'
import { proactiveItemSchema } from '@orbit/shared/types'
import { useProactiveAction } from '@/hooks/use-proactive-action'
import { useProactiveItem } from '@/hooks/use-proactive-item'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useAuthStore } from '@/stores/auth-store'

vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: undefined }) }))

const item = proactiveItemSchema.parse(proactiveApiResponses[0])
const current = { poll: 'current item', path: API.proactive.current, queryKey: proactiveKeys.current(), usePoll: () => { useProactiveItem() } }
const status = { poll: 'item status', path: API.proactive.status(item.id), queryKey: proactiveKeys.status(item.id), usePoll: () => { useProactiveAction(item, false, true, async () => {}) } }
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
const reload = vi.fn()

function startPoll({ queryKey, usePoll }: typeof current | typeof status) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) =>
    <NextIntlClientProvider locale="en"><QueryClientProvider client={client}>{children}</QueryClientProvider></NextIntlClientProvider>
  renderHook(usePoll, { wrapper })
  return () => client.getQueryState(queryKey)
}

beforeEach(() => {
  fetchMock.mockReset()
  reload.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('location', { href: '/', pathname: '/', reload })
  document.cookie = 'i18n_locale=pt-BR'
  useAuthStore.setState({ isAuthenticated: true })
  useAppToastStore.setState(useAppToastStore.getInitialState())
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.cookie = 'i18n_locale=; max-age=0'
  useAuthStore.setState(useAuthStore.getInitialState())
})

describe.each([current, status])('the $poll poll', (poll) => {
  it('is a GET that names no server action', async () => {
    fetchMock.mockImplementation(async () => Response.json(poll === current ? item : { id: item.id, status: 'active' }))
    const read = startPoll(poll)

    await waitFor(() => expect(read()?.status).toBe('success'))
    expect(fetchMock).toHaveBeenCalledOnce()
    const [url, init] = fetchMock.mock.calls[0]!
    const headers = new Headers(init?.headers)
    expect(new URL(url, 'https://app.example.test').pathname).toBe(poll.path)
    expect(init?.method ?? 'GET').toBe('GET')
    expect(headers.has('next-action')).toBe(false)
    expect(headers.get('api-version')).toBe('2.0')
    expect(headers.get('accept-language')).toBe('pt-BR')
  })

  it.each([
    [409, 'CONFLICT'],
    [500, 'INTERNAL_SERVER_ERROR'],
    [403, 'PAY_GATE'],
  ])('leaves the page and its toasts alone on a %i', async (statusCode, errorCode) => {
    fetchMock.mockImplementation(async () => Response.json({ errorCode, error: 'Refused' }, { status: statusCode }))
    const read = startPoll(poll)

    await waitFor(() => expect(read()?.status).toBe('error'))
    expect(read()?.error).toMatchObject({ status: statusCode })
    expect(useAppToastStore.getState()).toEqual(useAppToastStore.getInitialState())
    expect(reload).not.toHaveBeenCalled()
    expect(globalThis.location.href).toBe('/')
  })
})

describe('the current item response', () => {
  it('sends the chat capabilities and the chosen language', async () => {
    fetchMock.mockImplementation(async () => new Response(null, { status: 204 }))
    const read = startPoll(current)

    await waitFor(() => expect(read()?.status).toBe('success'))
    const { searchParams } = new URL(fetchMock.mock.calls[0]![0], 'https://app.example.test')
    expect(JSON.parse(searchParams.get('clientContext')!)).toMatchObject({
      platform: 'web', locale: 'pt-BR', supportsParts: true,
      partKinds: expect.arrayContaining(['habitList', 'goalList', 'calendar', 'daySummary', 'periodInsight']) as unknown,
      supportsDatedHabitListCard: true,
    })
  })

  it.each(proactiveApiResponses)('accepts serialized $trigger facts', async (response) => {
    fetchMock.mockImplementation(async () => Response.json(response))
    const read = startPoll(current)

    await waitFor(() => expect(read()?.data).toEqual(response))
  })

  it('preserves null facts, and has no item on a 204', async () => {
    const response = { ...proactiveApiResponses[0], facts: null }
    fetchMock.mockImplementationOnce(async () => Response.json(response))
    const withItem = startPoll(current)
    await waitFor(() => expect(withItem()?.data).toEqual(response))

    fetchMock.mockImplementationOnce(async () => new Response(null, { status: 204 }))
    const withoutItem = startPoll(current)
    await waitFor(() => expect(withoutItem()?.status).toBe('success'))
    expect(withoutItem()?.data).toBeNull()
  })

  it.each([1, true, {}, null])('rejects malformed facts trigger %j', async (trigger) => {
    const response = proactiveApiResponses[0]!
    fetchMock.mockImplementation(async () => Response.json({ ...response, facts: { ...response.facts, trigger } }))
    const read = startPoll(current)

    await waitFor(() => expect(read()?.error).toMatchObject({ status: 502, code: 'INVALID_RESPONSE_SCHEMA' }))
  })
})
