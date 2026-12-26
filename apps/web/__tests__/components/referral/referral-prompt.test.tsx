import en from '@orbit/shared/i18n/en.json'
import { enableTestFlags } from '@orbit/shared/test-support/flag-state'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { referralCopyCases } from '@orbit/shared/__tests__/referral-copy-fixtures'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

const rewardState = vi.hoisted(() => ({ locale: '', stats: undefined as { rewardType?: string; proDaysPerReferral?: number; discountPercent?: number } | undefined }))
vi.mock('next-intl', async (importActual) => {
  const actual = await importActual<typeof import('next-intl')>()
  return { ...actual, useTranslations: () => (key: string, params?: Record<string, string | number>) => rewardState.locale ? (() => { const translate = actual.createTranslator({ locale: rewardState.locale, messages: rewardState.locale === 'en' ? en : ptBR }); return translate(key as Parameters<typeof translate>[0], params) })() : key }
})

const queryClientDouble = { getQueryData: () => rewardState.stats ? { stats: rewardState.stats } : undefined }
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useQueryClient: () => queryClientDouble,
}))

vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

const { drawerRender } = vi.hoisted(() => ({ drawerRender: vi.fn() }))
vi.mock('@/components/referral/referral-drawer', () => ({
  ReferralDrawer: ({ open }: { open: boolean; onOpenChange?: (open: boolean) => void }) => {
    drawerRender(open)
    return open ? <div data-testid="referral-drawer" /> : null
  },
}))

import { ReferralPrompt } from '@/components/referral/referral-prompt'
import { useUIStore } from '@/stores/ui-store'
import { useEngagementPromptStore } from '@/stores/referral-prompt-store'
import { holdAccount, replaceAccountWith } from '@/__tests__/support/account-change'
import { expectStackedSheetActions, sheetActionsUseActionPair, sheetSlotButtons } from '@/__tests__/support/sheet-slots'

function resetStores() {
  useEngagementPromptStore.setState({
    promptedMilestoneKeys: [],
    lastPromptedAtIso: null,
    homeEntryDismissed: false,
    armedPrompt: null,
  })
  useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], openOverlayIds: [] })
}

async function arm(milestoneKey: string) {
  await act(async () => {
    useEngagementPromptStore.getState().armReferralPrompt(milestoneKey)
    await Promise.resolve()
  })
}

async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500)
  })
}

describe('ReferralPrompt', () => {
  it('does not mount the drawer before the referral action', () => {
    drawerRender.mockClear()
    render(<ReferralPrompt />)
    expect(drawerRender).not.toHaveBeenCalled()
  })
  beforeEach(() => {
    vi.useFakeTimers(); rewardState.locale = ''; rewardState.stats = undefined
    vi.stubGlobal('fetch', vi.fn())
    holdAccount('user-1')
    resetStores()
  })

  afterEach(() => {
    cleanup()
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('renders nothing when no milestone is armed', () => {
    render(<ReferralPrompt />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows the prompt after the settle delay and marks it prompted', async () => {
    render(<ReferralPrompt />)
    await arm('streak-7')
    expect(screen.queryByRole('dialog')).toBeNull()

    await settle()

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(useEngagementPromptStore.getState().promptedMilestoneKeys).toContain(
      'streak-7',
    )
  })

  it('offers its actions in order inside the moment', async () => {
    render(<ReferralPrompt />)
    await arm('streak-7')
    await settle()

    const moment = document.querySelector('[data-prompt-moment]')!
    const expected = ['referral.prompt.cta', 'referral.prompt.later']
    const found = Array.from(moment.querySelectorAll('button')).map((button) => button.textContent).filter((name) => expected.includes(name))
    expect(found).toEqual(expected)
  })

  it('uses a ghost pill for Later', async () => {
    render(<ReferralPrompt />)
    await arm('streak-7')
    await settle()

    expect(screen.getByRole('button', { name: 'referral.prompt.later' })).toHaveAttribute('data-variant', 'ghost')
  })

  it('stays hidden while a celebration is in flight', async () => {
    useUIStore.getState().enqueueCelebration('streak', { streak: 7 })
    render(<ReferralPrompt />)
    await arm('streak-7')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })

    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('waits for another sheet to close before offering a referral', async () => {
    useUIStore.getState().registerOpenOverlay('already-open')
    render(<ReferralPrompt />)
    await arm('streak-7')
    await settle()
    expect(screen.queryByRole('dialog')).toBeNull()

    await act(async () => useUIStore.getState().unregisterOpenOverlay('already-open'))
    await settle()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('stays hidden and clears the arm when the milestone was already prompted', async () => {
    useEngagementPromptStore.setState({ promptedMilestoneKeys: ['streak-7'] })
    render(<ReferralPrompt />)
    await arm('streak-7')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(useEngagementPromptStore.getState().armedPrompt).toBeNull()
  })

  it('does not render when a milestone-share prompt is armed', async () => {
    render(<ReferralPrompt />)
    await act(async () => {
      useEngagementPromptStore.getState().armMilestoneSharePrompt('share-streak-7')
      await Promise.resolve()
    })

    await settle()

    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens the drawer from the CTA', async () => {
    render(<ReferralPrompt />)
    await arm('level-3')
    await settle()

    await act(async () => {
      fireEvent.click(screen.getByText('referral.prompt.cta'))
      await vi.dynamicImportSettled()
    })

    expect(screen.queryByRole('dialog')).toBeNull()
    vi.useRealTimers()
    expect(await screen.findByTestId('referral-drawer')).toBeInTheDocument()
  })

  it('dismisses without opening the drawer from "maybe later"', async () => {
    render(<ReferralPrompt />)
    await arm('streak-100')
    await settle()

    fireEvent.click(screen.getByText('referral.prompt.later'))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByTestId('referral-drawer')).toBeNull()
  })

  it('takes the prompt off the screen when another account replaces the tab', async () => {
    render(<ReferralPrompt />)
    await arm('streak-7')
    await settle()
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    await replaceAccountWith('user-2')

    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('does not open under the next account from a timer the previous one armed', async () => {
    render(<ReferralPrompt />)
    await arm('streak-7')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200)
    })

    await replaceAccountWith('user-2')
    await settle()

    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it.each(referralCopyCases)('uses the cached $locale reward explanation without a new fetch', async ({ locale, stats, explanation }) => {
    rewardState.locale = locale
    rewardState.stats = stats
    render(<ReferralPrompt />)
    await arm('streak-7')
    await settle()
    expect(screen.getByText(explanation)).toBeInTheDocument()
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it('keeps an empty cache neutral after the real scheduling delay', async () => {
    rewardState.locale = 'en'
    render(<ReferralPrompt />)
    await arm('streak-7')
    await settle()
    expect(screen.getByRole('dialog')).toHaveTextContent('Share your link to invite someone to Orbit.')
  })

})
