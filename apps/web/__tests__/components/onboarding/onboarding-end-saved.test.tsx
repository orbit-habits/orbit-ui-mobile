import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { profileKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import type { Profile } from '@orbit/shared/types/profile'
import { buildAccountScopedStorageKey, ONBOARDING_PRO_PENDING_KEY } from '@orbit/shared/utils'
import { ACCOUNT_A_ACCESS_TOKEN } from '@/__tests__/helpers/auth-token'
import { holdAccount } from '@/__tests__/support/account-change'
import { OnboardingActionsProvider, useLiveOnboardingActions } from '@/components/onboarding/onboarding-actions-context'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'

const opened = vi.hoisted(() => [] as string[])
vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: (name: string) => name === 'auth_token' ? { value: ACCOUNT_A_ACCESS_TOKEN } : undefined, set: () => {}, delete: () => {} }) }))
vi.mock('next/navigation', async (importOriginal) => {
  const router = { push: (to: string) => { opened.push(to) }, replace: (to: string) => { opened.push(to) } }
  return { ...await importOriginal<typeof import('next/navigation')>(), useRouter: () => router, useSearchParams: () => new URLSearchParams() }
})

const COMPLETE = `PUT ${API.profile.onboarding}`
const CREATE = `POST ${API.habits.create}`
const PENDING = buildAccountScopedStorageKey(ONBOARDING_PRO_PENDING_KEY, 'account-a')
const created = () => Response.json({ id: 'habit-1' }, { status: 201 })
const refused = () => Response.json({ error: 'refused' }, { status: 400 })
const saved = () => new Response(null, { status: 204 })

let requests: string[]
let routes: Record<string, () => Response>
let client: QueryClient
const sent = (route: string) => requests.filter((request) => request === route).length

beforeEach(() => {
  opened.length = 0
  requests = []
  routes = { [CREATE]: created, [COMPLETE]: saved, [`PUT ${API.habits.update('habit-1')}`]: saved }
  localStorage.clear()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, 'http://localhost').pathname
    const route = `${(init?.method ?? 'GET').toUpperCase()} ${path}`
    requests.push(route)
    const respond = routes[route] ?? (() => Response.json({ error: 'not stubbed' }, { status: 404 }))
    return Promise.resolve(respond())
  })
  holdAccount('account-a')
  useOnboardingDraftStore.setState({ introSeen: true, onboardingLocallyDone: false, habits: [] })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function LiveFlow() {
  const actions = useLiveOnboardingActions()
  return <OnboardingActionsProvider actions={actions} isLive><OnboardingFlow guided /></OnboardingActionsProvider>
}

describe.each([{ locale: 'en', messages: en, phrase: 'Walk every day at 18:00' }, { locale: 'pt-BR', messages: ptBR, phrase: 'Caminhar todo dia às 18:00' }])('the saved end of the introduction in $locale', ({ locale, messages, phrase }) => {
  const flow = messages.onboarding.flow
  const line = flow.remind.unsupportedTitle
  const press = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })) })

  function mount(plan: 'free' | 'pro') {
    const profile = createMockProfile({ hasCompletedOnboarding: false, plan, hasProAccess: plan === 'pro', isTrialActive: false, isLifetimePro: plan === 'pro', trialEndsAt: null, timeZone: 'UTC' })
    routes[`GET ${API.profile.get}`] = () => Response.json(profile)
    client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } })
    client.setQueryData(profileKeys.detail(), profile)
    render(<QueryClientProvider client={client}><NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC"><LiveFlow /></NextIntlClientProvider></QueryClientProvider>)
  }

  async function reachSummary() {
    fireEvent.change(screen.getByLabelText(flow.guided.what.question, { selector: 'textarea' }), { target: { value: phrase } })
    await press(flow.continue)
  }

  it.each([{ plan: 'free', pending: '1' }, { plan: 'pro', pending: null }] as const)('reaches the server as soon as the first habit exists on the $plan plan', async ({ plan, pending }) => {
    mount(plan)
    await reachSummary()
    expect(sent(COMPLETE)).toBe(0)
    await press(flow.create)
    await waitFor(() => expect(screen.getByText(line)).toBeVisible())
    await waitFor(() => expect(sent(COMPLETE)).toBe(1))
    expect(localStorage.getItem(PENDING)).toBe(pending)
  })

  it('leaves with no second request', async () => {
    mount('pro')
    await reachSummary()
    await press(flow.create)
    await waitFor(() => expect(screen.getByText(line)).toBeVisible())
    await press(flow.continue)
    await waitFor(() => press(flow.done.seeDay))
    await waitFor(() => expect(opened).toEqual(['/']))
    expect(sent(COMPLETE)).toBe(1)
    expect(client.getQueryData<Profile>(profileKeys.detail())?.hasCompletedOnboarding).toBe(true)
  })

  it('saves nothing while the habit is not created, and keeps the trial step for the next visit after a refused save', async () => {
    Object.assign(routes, { [CREATE]: refused, [COMPLETE]: refused })
    mount('free')
    await reachSummary()
    await press(flow.create)
    await waitFor(() => expect(sent(CREATE)).toBe(1))
    expect(sent(COMPLETE)).toBe(0)
    expect(localStorage.getItem(PENDING)).toBeNull()
    routes[CREATE] = created
    await waitFor(() => press(flow.retry))
    await waitFor(() => expect(screen.getByText(line)).toBeVisible())
    await waitFor(() => expect(sent(COMPLETE)).toBeGreaterThan(0))
    expect(localStorage.getItem(PENDING)).toBe('1')
  })
})
