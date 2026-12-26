import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import { API } from '@orbit/shared/api'
import { createMockHabitScheduleItem, createMockProfile, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { enableTestFlags } from '@orbit/shared/test-support/flag-state'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { testI18n } from '@/__tests__/support/i18n'
import { renderedText } from '@/__tests__/support/react-test-renderer'
import { ProgressContent } from '@/components/progress/progress-content'

const renderer = require('react-test-renderer') as typeof import('react-test-renderer')

const view = vi.hoisted(() => ({ push: vi.fn() }))

vi.mock('react-i18next', async (original) => ({
  ...await original<typeof import('react-i18next')>(),
  useTranslation: () => ({ t: testI18n.t.bind(testI18n), i18n: testI18n }),
}))
vi.mock('expo-router', async (original) => ({ ...await original<typeof import('expo-router')>(), usePathname: () => '/progress', useRouter: () => ({ push: view.push }) }))

const catalogs = { en, 'pt-BR': ptBR } as const
const sugar = createMockHabitScheduleItem({ id: 'sugar', title: 'Sugar', isBadHabit: true, cleanDays: 10 })
const api = { items: [sugar], status: 200, window: 200, requests: [] as string[] }
const BODIES: Record<string, () => unknown> = {
  [API.profile.get]: () => createMockProfile(),
  [API.notifications.list]: () => ({ items: [], unreadCount: 0 }),
  [API.habits.retrospective]: () => ({ period: 'month', metrics: createMockRetrospectiveMetrics(), narrative: { highlights: '', missed: '', trends: '', suggestion: '' }, fromCache: false }),
}
let queryClient: QueryClient
let tree: ReactTestRenderer

beforeEach(() => {
  view.push.mockReset()
  Object.assign(api, { items: [sugar], status: 200, window: 200, requests: [] })
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url)
    const body = BODIES[url.pathname]
    if (url.pathname === API.habits.retrospective && api.window !== 200) return Promise.resolve(Response.json({ error: 'Pro', errorCode: 'PAY_GATE' }, { status: api.window }))
    if (url.pathname !== API.habits.list) return Promise.resolve(body ? Response.json(body()) : Response.json({ error: 'Not stubbed' }, { status: 404 }))
    api.requests.push(url.pathname + url.search)
    return Promise.resolve(api.status === 200
      ? Response.json({ items: api.items, page: 1, pageSize: 200, totalCount: api.items.length, totalPages: 1 })
      : Response.json({ error: 'Server' }, { status: api.status }))
  })
})
afterEach(async () => {
  await renderer.act(() => { tree.unmount() })
  queryClient.clear()
  vi.unstubAllGlobals()
  await testI18n.changeLanguage('en')
})

const settle = () => renderer.act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })

async function renderIn(locale: keyof typeof catalogs) {
  await testI18n.changeLanguage(locale)
  await renderer.act(() => { tree = renderer.create(<QueryClientProvider client={queryClient}><ProgressContent /></QueryClientProvider>) })
  await vi.waitFor(async () => {
    await settle()
    expect(api.requests.length).toBeGreaterThan(0)
    expect(queryClient.isFetching()).toBe(0)
  })
  await settle()
}

const hosts = () => tree.root.findAll((node) => typeof node.type === 'string')
const texts = () => hosts().filter((node) => String(node.type) === 'Text').map((node) => renderedText(node.props.children))
const pressable = (name: string): ReactTestInstance | undefined => hosts().find((node) => typeof node.props.onPress === 'function' && (node.props.accessibilityLabel ?? renderedText(node.props.children)) === name)
const press = (name: string) => renderer.act(() => { (pressable(name)!.props.onPress as () => void)() })

describe('Progresso root habits to avoid (Android)', () => {
  it.each([['en', true, '10 days without a slip'], ['pt-BR', false, '10 dias sem deslize']] as const)('lists each one with its clean days and its route in %s, guided %s', async (locale, guided, value) => {
    if (guided) enableTestFlags('orbit_guided_flows')
    await renderIn(locale)
    expect(texts()).toContain(catalogs[locale].progressScreen.sections.avoid)
    await press(`Sugar, ${value}`)
    expect(view.push).toHaveBeenCalledWith('/habits/sugar')
    expect(api.requests).toEqual(['/api/habits?pageSize=200'])
  })

  it.each([[403, 'en', '10 days without a slip'], [500, 'pt-BR', '10 dias sem deslize']] as const)('keeps the clean days when the window answers %s, in %s', async (status, locale, value) => {
    api.window = status
    await renderIn(locale)
    await press(`Sugar, ${value}`)
    expect(view.push).toHaveBeenCalledWith('/habits/sugar')
  })

  it('shows no avoid row with no habit to avoid', async () => {
    api.items = [createMockHabitScheduleItem()]
    await renderIn('en')
    expect(texts()).not.toContain(en.progressScreen.sections.avoid)
  })

  it('says that the read failed with a retry, and the retry reads again', async () => {
    api.status = 500
    await renderIn('en')
    expect(texts()).toContain(en.goals.form.habitsError)
    api.status = 200
    await press(en.common.retry)
    await vi.waitFor(async () => {
      await settle()
      expect(pressable('Sugar, 10 days without a slip')).toBeDefined()
    })
  })
  it('says one failure with one retry when the window and the habits both fail, and the retry reads both again', async () => {
    api.status = 500
    api.window = 500
    await renderIn('pt-BR')
    expect(texts().join(' ')).toContain(ptBR.progressSun.errorTitle.replace('|', ' '))
    expect(texts()).not.toContain(ptBR.goals.form.habitsError)
    api.status = 200
    await press(ptBR.progressScreen.retry)
    await vi.waitFor(async () => {
      await settle()
      expect(pressable('Sugar, 10 dias sem deslize')).toBeDefined()
    })
  })
})
