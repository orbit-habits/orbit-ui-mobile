import type { Ref } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { gamificationKeys } from '@orbit/shared/query'
import { getMilestoneShareAchievementKey } from '@orbit/shared/stores'
import { achievementSchema } from '@orbit/shared/types/gamification'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

import enMessages from '@orbit/shared/i18n/en.json'
import ptBRMessages from '@orbit/shared/i18n/pt-BR.json'

const translations = vi.hoisted(() => ({ locale: 'keys' }))

vi.mock('next-intl', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next-intl')>()
  const en = (await import('@orbit/shared/i18n/en.json')).default
  const ptBR = (await import('@orbit/shared/i18n/pt-BR.json')).default
  return { ...actual, useTranslations: () => translations.locale === 'keys'
    ? (key: string) => key
    : actual.createTranslator({ locale: translations.locale, messages: translations.locale === 'en' ? en : ptBR }) }
})

const queryCache: { gamificationProfile: unknown } = { gamificationProfile: undefined }
const queryClientDouble = {
  getQueryData: (key: readonly unknown[]) =>
    JSON.stringify(key) === JSON.stringify(gamificationKeys.profile()) ? queryCache.gamificationProfile : undefined,
}
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useQueryClient: () => queryClientDouble,
}))

vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

vi.mock('@/components/milestone-share/milestone-share-card', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/milestone-share/milestone-share-card')>()),
  MilestoneShareCard: ({ ref }: { ref?: Ref<HTMLDivElement> }) => {
    return <div ref={ref} data-testid="milestone-share-card" />
  },
}))

const shareCard = vi.hoisted(() => ({ hasError: false, canShareFiles: false }))

vi.mock('@/hooks/use-share-card', () => ({
  useShareCard: () => ({
    captureRef: { current: null },
    isSharing: false,
    hasError: shareCard.hasError,
    canShareFiles: shareCard.canShareFiles,
    share: vi.fn(),
    download: vi.fn(),
    resetFeedback: vi.fn(),
  }),
}))

import { MilestoneSharePrompt } from '@/components/milestone-share/milestone-share-prompt'
import { useUIStore } from '@/stores/ui-store'
import { useEngagementPromptStore } from '@/stores/referral-prompt-store'
import { holdAccount, replaceAccountWith } from '@/__tests__/support/account-change'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { measureMomentWindow, windowProblems, NO_WINDOW_PROBLEMS } from '@/__tests__/support/moment-window'

function resetStores() {
  useEngagementPromptStore.setState({
    promptedMilestoneKeys: [],
    lastPromptedAtIso: null,
    homeEntryDismissed: false,
    armedPrompt: null,
  })
  useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], openOverlayIds: [] })
}

async function armMilestoneShare(milestoneKey: string) {
  await act(async () => {
    useEngagementPromptStore.getState().armMilestoneSharePrompt(milestoneKey)
    await Promise.resolve()
  })
  await waitForLazyContent()
}

async function armReferral(milestoneKey: string) {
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

describe('MilestoneSharePrompt', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    translations.locale = 'keys'
    shareCard.hasError = false
    shareCard.canShareFiles = false
    queryCache.gamificationProfile = undefined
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
    render(<MilestoneSharePrompt />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('renders nothing when a referral prompt is armed (kind isolation)', async () => {
    render(<MilestoneSharePrompt />)
    await armReferral('level-3')

    await settle()

    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows the card after the settle delay and marks it prompted', async () => {
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')
    expect(screen.queryByRole('dialog')).toBeNull()

    await settle()

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByTestId('milestone-share-card')).toBeInTheDocument()
    expect(useEngagementPromptStore.getState().promptedMilestoneKeys).toContain(
      'share-streak-7',
    )
  })

  it('keeps the open achievement card while a gamification refresh drops the cached achievement', async () => {
    const achievement = achievementSchema.parse({
      id: 'first-week', name: 'First week', description: 'Seven days', category: 'streak', rarity: 'rare',
      xpReward: 50, iconKey: 'flame', isEarned: true, earnedAtUtc: '2026-11-01T00:00:00Z',
    })
    queryCache.gamificationProfile = { achievements: [achievement] }
    const owner = render(<MilestoneSharePrompt />)
    await armMilestoneShare(getMilestoneShareAchievementKey(achievement.id))
    await settle()
    expect(screen.getByTestId('milestone-share-card')).toBeInTheDocument()

    queryCache.gamificationProfile = undefined
    owner.rerender(<MilestoneSharePrompt />)

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByTestId('milestone-share-card')).toBeInTheDocument()
  })

  it('retains its consumed arm and manual lifetime across rerenders', async () => {
    const owner = render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')
    await act(async () => { await vi.advanceTimersByTimeAsync(499) })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(useEngagementPromptStore.getState().promptedMilestoneKeys).toEqual([])
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(useEngagementPromptStore.getState().armedPrompt).toBeNull()
    owner.rerender(<MilestoneSharePrompt />)
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(useEngagementPromptStore.getState().promptedMilestoneKeys).toEqual(['share-streak-7'])
    fireEvent.click(screen.getByRole('button', { name: 'milestoneShare.later' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(useUIStore.getState().openOverlayIds).toEqual([])
  })

  it('cancels an unmounted settle timer without consuming eligibility', async () => {
    const owner = render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')
    owner.unmount()
    await settle()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(useEngagementPromptStore.getState().promptedMilestoneKeys).toEqual([])
    expect(useUIStore.getState().openOverlayIds).toEqual([])
  })

  it('retires an old arm across an account round trip and permits a newly earned arm', async () => {
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')
    await replaceAccountWith('user-2')
    await replaceAccountWith('user-1')
    await settle()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(useEngagementPromptStore.getState().promptedMilestoneKeys).toEqual([])
    await armMilestoneShare('share-streak-7')
    await settle()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('offers its actions in order inside the moment', async () => {
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')
    await settle()

    const moment = document.querySelector('[data-prompt-moment]')!
    const expected = ['milestoneShare.download', 'milestoneShare.later']
    const found = Array.from(moment.querySelectorAll('button')).map((button) => button.textContent).filter((name) => expected.includes(name))
    expect(found).toEqual(expected)
  })

  describe('native-file sharing footer geometry', () => {
    let browserLaunch: BrowserLaunch | undefined
    let browser: Browser
    let stylesheet: string

    registerChromeLaunchHook(beforeAll, async (launch) => {
      browserLaunch = launch
      browser = await launch
    })
    beforeAll(async () => {
      const source = resolve(process.cwd(), 'app/globals.css')
      stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
    })
    afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

    it.each([{ locale: 'en', width: 320, height: 568 }, { locale: 'pt-BR', width: 320, height: 568 }, { locale: 'en', width: 360, height: 640 }, { locale: 'pt-BR', width: 1280, height: 800 }])(
      'keeps the three $locale actions, the card and the words inside the window at $width by $height',
      async ({ locale, width, height }) => {
        translations.locale = locale
        shareCard.canShareFiles = true
        render(<MilestoneSharePrompt />)
        await armMilestoneShare('share-streak-7')
        await settle()
        const copy = (locale === 'en' ? enMessages : ptBRMessages).milestoneShare
        const markup = document.querySelector<HTMLElement>('[data-prompt-moment]')!.outerHTML
        vi.useRealTimers()

        const page = await browser.newPage({ viewport: { width, height } })
        try {
          await page.setContent(`<style>${stylesheet}body{margin:0}</style>${markup}`)
          await loadAppFonts(page)
          const measured = await measureMomentWindow(page)
          expect(windowProblems(measured), JSON.stringify(measured.boxes)).toEqual(NO_WINDOW_PROBLEMS)
          const actions = [copy.share, copy.download, copy.later].map((name) => measured.boxes[name]!)
          expect(actions.every(Boolean), 'the three actions show').toBe(true)
          const reading = [...actions].sort((first, second) => first.top - second.top || first.left - second.left)
          expect(reading, 'Share, then Download, then Later').toEqual(actions)
          for (const [position, action] of actions.entries()) {
            const before = actions[position - 1]
            if (!before || Math.abs(before.top - action.top) > 1) expect(Math.abs(action.left - actions[0]!.left), 'each row of actions starts on the same edge').toBeLessThanOrEqual(1)
            else expect(action.left - before.right, 'the actions on one line are apart').toBeGreaterThanOrEqual(8)
          }
          expect(await page.locator('h1').count()).toBe(1)
        } finally {
          await page.close()
          vi.useFakeTimers()
        }
      },
    )
  })

  it('offers Share first, then Download and Later, when files can be shared, over the card', async () => {
    shareCard.canShareFiles = true
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')
    await settle()

    const prompt = document.querySelector<HTMLElement>('[data-prompt-moment]')!
    expect(within(prompt).getByRole('heading', { level: 1 })).toHaveTextContent('milestoneShare.title')
    expect(within(prompt).getAllByRole('button').map((button) => button.getAttribute('aria-label') ?? button.textContent))
      .toEqual(['common.close', 'milestoneShare.share', 'milestoneShare.download', 'milestoneShare.later'])
    const ways = prompt.querySelector('[data-scene="ways"]')!
    expect(within(ways as HTMLElement).getAllByRole('button').map((button) => button.getAttribute('data-variant'))).toEqual(['primary', 'ghost', 'ghost'])
    expect(prompt.querySelector('[data-scene="sky"]'), 'Orbit has its sky').not.toBeNull()
    expect(prompt.querySelector('[data-milestone-card-preview] [data-testid="milestone-share-card"]')).not.toBeNull()
  })

  it('shows a failed share under the sentence, outside the ways, and keeps the sentence', async () => {
    shareCard.hasError = true
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')
    await settle()

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('milestoneShare.shareError')
    expect(alert.closest('[data-prompt-moment]')).not.toBeNull()
    expect(alert.closest('[data-scene="ways"]')).toBeNull()
    expect(screen.getByText('milestoneShare.body')).toBeInTheDocument()
  })

  it('gives Later the quiet ghost style, last of the ways, and Share the filled one', async () => {
    shareCard.canShareFiles = true
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')
    await settle()

    expect(screen.getByRole('button', { name: 'milestoneShare.later' })).toHaveAttribute('data-variant', 'ghost')
    expect(screen.getByRole('button', { name: 'milestoneShare.share' })).not.toHaveAttribute('data-variant', 'ghost')
    const ways = document.querySelector<HTMLElement>('[data-scene="ways"]')!
    expect(within(ways).getAllByRole('button').at(-1)).toHaveTextContent('milestoneShare.later')
  })

  it('stays hidden while a celebration is in flight', async () => {
    useUIStore.getState().enqueueCelebration('streak', { streak: 7 })
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })

    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('waits for another sheet to close before offering a milestone', async () => {
    useUIStore.getState().registerOpenOverlay('already-open')
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')
    await settle()
    expect(screen.queryByRole('dialog')).toBeNull()

    await act(async () => useUIStore.getState().unregisterOpenOverlay('already-open'))
    await settle()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('stays hidden and clears the arm when the milestone was already prompted', async () => {
    useEngagementPromptStore.setState({ promptedMilestoneKeys: ['share-streak-7'] })
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(useEngagementPromptStore.getState().armedPrompt).toBeNull()
  })

  it('takes the card off the screen when another account replaces the tab', async () => {
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')
    await settle()
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    await replaceAccountWith('user-2')

    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('does not open under the next account from a timer the previous one armed', async () => {
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200)
    })

    await replaceAccountWith('user-2')
    await settle()

    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
