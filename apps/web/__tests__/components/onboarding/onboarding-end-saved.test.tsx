import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { profileKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import type { Profile } from '@orbit/shared/types/profile'
import en from '@orbit/shared/i18n/en.json'
import { buildAccountScopedStorageKey, ONBOARDING_PRO_PENDING_KEY } from '@orbit/shared/utils'
import { ACCOUNT_A_ACCESS_TOKEN } from '@/__tests__/helpers/auth-token'
import { holdAccount } from '@/__tests__/support/account-change'
import { OnboardingActionsProvider, useLiveOnboardingActions } from '@/components/onboarding/onboarding-actions-context'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { setOnboardingProPending, useOnboardingProPending } from '@/hooks/use-onboarding-pro-pending'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'

const opened = vi.hoisted(() => [] as string[])
vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: (name: string) => name === 'auth_token' ? { value: ACCOUNT_A_ACCESS_TOKEN } : undefined, set: () => {}, delete: () => {} }) }))
vi.mock('next/navigation', async (importOriginal) => ({ ...await importOriginal<typeof import('next/navigation')>(), useRouter: () => ({ push: (to: string) => { opened.push(to) }, replace: () => {} }), useSearchParams: () => new URLSearchParams() }))

const flow = en.onboarding.flow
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
const press = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })) })
const pressOnceShown = async (name: string) => {
  const target = await screen.findByRole('button', { name })
  await act(async () => { fireEvent.click(target) })
}
const firstQuestion = () => screen.queryByLabelText(flow.guided.what.question.replace('|', ' '), { selector: 'textarea' })

beforeEach(() => {
  opened.length = 0
  requests = []
  routes = { [CREATE]: created, [COMPLETE]: saved }
  localStorage.clear()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, 'http://localhost').pathname
    const route = `${(init?.method ?? 'GET').toUpperCase()} ${path}`
    requests.push(route)
    return Promise.resolve((routes[route] ?? (() => Response.json({ error: 'not stubbed' }, { status: 404 })))())
  })
  holdAccount('account-a')
  useOnboardingDraftStore.setState({ introSeen: true, onboardingLocallyDone: false, habits: [] })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function Visit() {
  const actions = useLiveOnboardingActions()
  const pendingPro = useOnboardingProPending()
  return <OnboardingActionsProvider actions={actions} isLive><OnboardingFlow finalStepOnly={pendingPro} /></OnboardingActionsProvider>
}

function mountVisit(plan: 'free' | 'pro', completed = false) {
  const profile = createMockProfile({ hasCompletedOnboarding: completed, plan, hasProAccess: plan === 'pro', isTrialActive: false, isLifetimePro: plan === 'pro', trialEndsAt: null, timeZone: 'UTC' })
  routes[`GET ${API.profile.get}`] = () => Response.json(profile)
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } })
  client.setQueryData(profileKeys.detail(), profile)
  return render(<QueryClientProvider client={client}><NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><Visit /></NextIntlClientProvider></QueryClientProvider>)
}

async function createFirstHabit(plan: 'free' | 'pro') {
  const view = mountVisit(plan)
  fireEvent.change(firstQuestion()!, { target: { value: 'Walk every day at 18:00' } })
  await press(flow.continue)
  expect(sent(COMPLETE)).toBe(0)
  await press(flow.create)
  return view
}

describe('the saved end of the introduction', () => {
  it.each(['free', 'pro'] as const)('reaches the server and the browser as soon as the first habit exists on the %s plan', async (plan) => {
    await createFirstHabit(plan)
    await waitFor(() => expect(sent(COMPLETE)).toBe(1))
    expect(localStorage.getItem(PENDING)).toBe('1')
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(flow.remind.unsupportedTitle))
  })

  it.each(['free', 'pro'] as const)('saves the end on a skip on the %s plan', async (plan) => {
    mountVisit(plan)
    await pressOnceShown(flow.skip)
    await waitFor(() => expect(sent(COMPLETE)).toBe(1))
    expect(sent(CREATE)).toBe(0)
    if (plan === 'free') expect(localStorage.getItem(PENDING)).toBe('1')
  })

  it('saves nothing while the habit does not exist', async () => {
    routes[CREATE] = refused
    await createFirstHabit('free')
    await waitFor(() => expect(sent(CREATE)).toBe(1))
    expect(sent(COMPLETE)).toBe(0)
    expect(localStorage.getItem(PENDING)).toBeNull()
  })

  it.each(['free', 'pro'] as const)('keeps the trial step for the next visit after a refused save on the %s plan', async (plan) => {
    routes[COMPLETE] = refused
    const view = await createFirstHabit(plan)
    await waitFor(() => expect(sent(COMPLETE)).toBe(1))
    view.unmount()
    render(<QueryClientProvider client={new QueryClient()}><NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><Visit /></NextIntlClientProvider></QueryClientProvider>)
    expect(localStorage.getItem(PENDING)).toBe('1')
    expect(firstQuestion()).toBeNull()
  })

  async function expectExitWith(completionRequests: number) {
    await waitFor(() => expect(opened).toEqual(['/']))
    expect(sent(COMPLETE)).toBe(completionRequests)
    expect(client.getQueryData<Profile>(profileKeys.detail())?.hasCompletedOnboarding).toBe(true)
    expect(localStorage.getItem(PENDING)).toBeNull()
  }

  it('leaves with no second request after this visit saved the end', async () => {
    routes[`PUT ${API.habits.update('habit-1')}`] = saved
    await createFirstHabit('pro')
    await waitFor(() => expect(sent(COMPLETE)).toBe(1))
    await pressOnceShown(flow.remind.continue)
    await pressOnceShown(flow.done.seeDay)
    await expectExitWith(1)
  })

  it('leaves with no second request when the account already holds the end', async () => {
    setOnboardingProPending('account-a', true)
    mountVisit('pro', true)
    await expectExitWith(0)
  })

  it('saves again on the exit after a refused save', async () => {
    Object.assign(routes, { [COMPLETE]: refused, [`PUT ${API.habits.update('habit-1')}`]: saved })
    await createFirstHabit('free')
    await waitFor(() => expect(sent(COMPLETE)).toBe(1))
    routes[COMPLETE] = saved
    await pressOnceShown(flow.remind.continue)
    await pressOnceShown(flow.continue)
    const stayFree = await screen.findByRole('link', { name: en.upgrade.convert.stayFree })
    await act(async () => { fireEvent.click(stayFree) })
    await expectExitWith(2)
  })
})
