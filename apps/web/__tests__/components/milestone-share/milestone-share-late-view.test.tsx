import { act, cleanup, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { SETTLE_DELAY_MS } from '@orbit/shared/utils'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'

const MILESTONE = 'share-streak-7'
const reported = vi.fn((event: ErrorEvent) => event.preventDefault())

async function settleArmedPrompt() {
  const { MilestoneSharePrompt } = await import('@/components/milestone-share/milestone-share-prompt')
  const prompts = (await import('@/stores/referral-prompt-store')).useEngagementPromptStore
  const ui = (await import('@/stores/ui-store')).useUIStore
  const account = await import('@/__tests__/support/account-change')
  account.holdAccount('user-1')
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const view = render(<NextIntlClientProvider locale="en" messages={en}><QueryClientProvider client={new QueryClient()}><MilestoneSharePrompt /></QueryClientProvider></NextIntlClientProvider>)
  await act(async () => { prompts.getState().armMilestoneSharePrompt(MILESTONE) })
  await act(async () => { await vi.advanceTimersByTimeAsync(SETTLE_DELAY_MS) })
  const use = () => ({ dialogs: screen.queryAllByRole('dialog').length, overlays: ui.getState().openOverlayIds.length, prompted: prompts.getState().promptedMilestoneKeys })
  return { view, account, prompts, ui, use }
}

const UNUSED = { dialogs: 0, overlays: 0, prompted: [] }

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  reported.mockClear()
  window.addEventListener('error', reported)
  vi.stubGlobal('fetch', vi.fn())
})

afterEach(() => {
  cleanup()
  window.removeEventListener('error', reported)
  vi.doUnmock('@/components/milestone-share/milestone-share-view')
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('reserves the overlay and marks the milestone only after the view loads', async () => {
  const { use } = await settleArmedPrompt()
  expect(use()).toEqual(UNUSED)
  await waitForLazyContent()
  expect(use()).toEqual({ dialogs: 1, overlays: expect.any(Number), prompted: [MILESTONE] })
  expect(use().overlays).toBeGreaterThan(0)
})

it('leaves no open overlay and keeps the milestone armed when the view fails to load', async () => {
  vi.doMock('@/components/milestone-share/milestone-share-view', () => { throw new Error('view chunk unavailable') })
  const { prompts, use } = await settleArmedPrompt()
  await waitForLazyContent()
  expect(use()).toEqual(UNUSED)
  expect(reported).toHaveBeenCalledOnce()
  expect(prompts.getState().armedPrompt).toMatchObject({ milestoneKey: MILESTONE })
})

it.each(['unmount', 'celebration', 'account change'])('shows nothing when the view loads after this event: %s', async (event) => {
  const { view, account, ui, use } = await settleArmedPrompt()
  if (event === 'unmount') view.unmount()
  if (event === 'celebration') act(() => { ui.getState().enqueueCelebration('streak', { streak: 7 }) })
  if (event === 'account change') await account.replaceAccountWith('user-2')
  await waitForLazyContent()
  expect(use()).toEqual(UNUSED)
})
