import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import { API } from '@orbit/shared/api'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockProfile, createMockRecap } from '@orbit/shared/__tests__/factories'
import { enableTestFlags } from '@orbit/shared/test-support/flag-state'
import { referralDashboardSchema } from '@orbit/shared/types/referral'
import type { RecapSharePeriod } from '@orbit/shared/utils'

const navigation = vi.hoisted(() => ({
  searchParams: new URLSearchParams(),
  router: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() },
}))

vi.mock('next/navigation', () => ({
  useRouter: () => navigation.router,
  useSearchParams: () => navigation.searchParams,
}))

import WrappedPage from '@/app/(app)/wrapped/page'
import { useAppToastStore } from '@/stores/app-toast-store'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'

const referralFixture = referralDashboardSchema.parse({
  code: 'PREVIEW',
  link: 'https://app.useorbit.org/r/PREVIEW',
  stats: {
    referralCode: 'PREVIEW',
    referralLink: 'https://app.useorbit.org/r/PREVIEW',
    successfulReferrals: 0,
    pendingReferrals: 0,
    maxReferrals: 10,
    rewardType: 'pro_days',
    discountPercent: 10,
    proDaysPerReferral: 7,
  },
})

let queryClient: QueryClient
let recapRequests: string[]
let recapStatus: number

function stubApi() {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, 'http://localhost')
    const method = (init?.method ?? 'GET').toUpperCase()
    if (method === 'GET' && url.pathname === API.gamification.recap) {
      recapRequests.push(`${url.pathname}${url.search}`)
      if (recapStatus !== 200) return Promise.resolve(Response.json({ error: 'Recap failed' }, { status: recapStatus }))
      const period = (url.searchParams.get('period') ?? 'week') as RecapSharePeriod
      return Promise.resolve(Response.json(createMockRecap({ period }), { status: 200 }))
    }
    if (method === 'GET' && url.pathname === API.profile.get) {
      return Promise.resolve(Response.json(createMockProfile({ language: 'pt-BR' }), { status: 200 }))
    }
    if (method === 'GET' && url.pathname === API.referral.dashboard) {
      return Promise.resolve(Response.json(referralFixture, { status: 200 }))
    }
    return Promise.reject(new Error(`Unexpected request: ${method} ${url.pathname}${url.search}`))
  })
}

function renderPage() {
  return render(
    <QueryClientProvider client={queryClient}>
      <NextIntlClientProvider locale="pt-BR" messages={ptBR}>
        <WrappedPage />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  navigation.searchParams = new URLSearchParams()
  navigation.router.push.mockReset()
  navigation.router.replace.mockReset()
  navigation.router.back.mockReset()
  navigation.router.prefetch.mockReset()
  recapRequests = []
  recapStatus = 200
  useAppToastStore.setState({ currentToast: null, queue: [] })
  stubApi()
})

afterEach(() => {
  cleanup()
  queryClient.clear()
  vi.unstubAllGlobals()
})

describe('the guided Wrapped route on web', () => {
  it('loads the recap of the closed month from the route query, as the current route does', async () => {
    enableTestFlags('orbit_guided_flows')
    navigation.searchParams = new URLSearchParams('period=month&year=2026&month=10')
    const { container } = renderPage()

    await waitFor(() => expect(container.querySelector('[data-wrapped-cover="guided"]')).toHaveAttribute('data-state', 'ready'))
    expect(recapRequests).toEqual(['/api/gamification/recap?period=month&year=2026&month=10'])
  })

  it('bounds the page to the window so the block scrolls under the app bar and the start action stays pinned', async () => {
    enableTestFlags('orbit_guided_flows')
    const { container } = renderPage()

    await waitFor(() => expect(container.querySelector('[data-wrapped-cover="guided"]')).toHaveAttribute('data-state', 'ready'))
    expect(container.querySelector('main')).toHaveClass('h-dvh')
    expect(container.querySelector('main')).not.toHaveClass('min-h-dvh')
  })

  it('reads the recap again on retry after an error', async () => {
    enableTestFlags('orbit_guided_flows')
    recapStatus = 500
    const { container } = renderPage()

    const retry = await screen.findByRole('button', { name: ptBR.wrapped.retry })
    expect(container.querySelector('[data-wrapped-cover="guided"]')).toHaveAttribute('data-state', 'failed')
    recapStatus = 200
    await act(async () => { fireEvent.click(retry) })
    await waitFor(() => expect(container.querySelector('[data-wrapped-cover="guided"]')).toHaveAttribute('data-state', 'ready'))
    expect(recapRequests).toEqual([
      '/api/gamification/recap?period=week',
      '/api/gamification/recap?period=week',
    ])
  })

  it('reads another period from a quick option and opens the player from the start action', async () => {
    enableTestFlags('orbit_guided_flows')
    const { container } = renderPage()

    await waitFor(() => expect(container.querySelector('[data-wrapped-cover="guided"]')).toHaveAttribute('data-state', 'ready'))
    fireEvent.click(screen.getByRole('button', { name: ptBR.wrapped.periods.year }))
    await waitFor(() => expect(recapRequests).toContain('/api/gamification/recap?period=year'))
    await waitFor(() => expect(container.querySelector('[data-wrapped-cover="guided"]')).toHaveAttribute('data-state', 'ready'))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: ptBR.wrapped.start })) })
    expect(screen.getByRole('dialog', { name: ptBR.wrapped.title })).toBeInTheDocument()
  })

  it('unmounts the cover while the player plays, so the view holds one live Orbit', async () => {
    enableTestFlags('orbit_guided_flows')
    const { container } = renderPage()

    await waitFor(() => expect(container.querySelector('[data-wrapped-cover="guided"]')).toHaveAttribute('data-state', 'ready'))
    expect(container.querySelectorAll('svg[data-asset="orbit-mascot"][data-orbit-loop="running"]')).toHaveLength(1)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: ptBR.wrapped.start })) })
    expect(container.querySelector('[data-wrapped-cover]')).toBeNull()
    expect(container.querySelectorAll('svg[data-asset="orbit-mascot"][data-orbit-loop="running"]')).toHaveLength(1)
    const player = screen.getByRole('dialog', { name: ptBR.wrapped.title })
    expect(within(player).getByText((_, element) => element?.getAttribute('data-asset') === 'orbit-mascot')).toBeInTheDocument()
  })

  it('gives a toast its own slot above the start action, so it does not cover it', async () => {
    enableTestFlags('orbit_guided_flows')
    const { container } = renderPage()

    await waitFor(() => expect(container.querySelector('[data-wrapped-cover="guided"]')).toHaveAttribute('data-state', 'ready'))
    act(() => { useAppToastStore.getState().showError('Recap unavailable') })
    await waitForLazyContent()
    const toast = screen.getByRole('group', { name: 'Recap unavailable' })

    const start = screen.getByRole('button', { name: ptBR.wrapped.start })
    expect(toast.compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(container.querySelector('[data-toast-page-host]')).toBeNull()
  })

  it('keeps the current page frame with the flag off', async () => {
    const { container } = renderPage()

    await waitFor(() => expect(container.querySelector('[data-state="ready"]')).toBeInTheDocument())
    expect(container.querySelector('main')).toHaveClass('min-h-dvh')
    expect(container.querySelector('[data-wrapped-cover="guided"]')).toBeNull()
  })
})
