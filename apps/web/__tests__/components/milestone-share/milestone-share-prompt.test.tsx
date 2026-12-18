import type { Ref } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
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

vi.mock('@/components/milestone-share/milestone-share-card', () => ({
  MILESTONE_SHARE_CARD_WIDTH: 360,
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
    expect(screen.queryByTestId('sheet')).toBeNull()
  })

  it('renders nothing when a referral prompt is armed (kind isolation)', async () => {
    render(<MilestoneSharePrompt />)
    await armReferral('level-3')

    await settle()

    expect(screen.queryByTestId('sheet')).toBeNull()
  })

  it('shows the card after the settle delay and marks it prompted', async () => {
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')
    expect(screen.queryByTestId('sheet')).toBeNull()

    await settle()

    expect(screen.getByTestId('sheet')).toBeInTheDocument()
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

    expect(screen.getByTestId('sheet')).toBeInTheDocument()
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

  it('pins Download over Later in the sheet footer, never in the sheet body', async () => {
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')
    await settle()

    expect(sheetSlotButtons('sheet-actions')).toEqual(['milestoneShare.download', 'milestoneShare.later'])
    expectStackedSheetActions()
    expect(sheetActionsUseActionPair()).toBe(true)
    expect(sheetSlotButtons('sheet-body')).toEqual([])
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

    it.each(['en', 'pt-BR'])('stacks all three %s actions at the full width of the footer, centred, at 320px', async (locale) => {
      translations.locale = locale
      shareCard.canShareFiles = true
      render(<MilestoneSharePrompt />)
      await armMilestoneShare('share-streak-7')
      await settle()
      const footer = document.querySelector<HTMLElement>('[data-slot="sheet-actions"]')!
      const copy = (locale === 'en' ? enMessages : ptBRMessages).milestoneShare
      expect(sheetSlotButtons('sheet-actions')).toEqual([copy.share, copy.download, copy.later])
      expectStackedSheetActions()
      vi.useRealTimers()

      const page = await browser.newPage()
      try {
        await page.setContent(`<style>${stylesheet}</style><footer class="orbit-sheet-actions" style="width:320px">${footer.innerHTML}</footer>`)
        await loadAppFonts(page)
        const measured = await page.evaluate(() => {
          const footer = document.querySelector('footer')!
          const bounds = footer.getBoundingClientRect()
          const style = getComputedStyle(footer)
          const left = bounds.left + Number.parseFloat(style.paddingLeft)
          const right = bounds.right - Number.parseFloat(style.paddingRight)
          const buttons = [...footer.querySelectorAll('button')].map((button) => {
            const bounds = button.getBoundingClientRect()
            const hits = [
              [bounds.left - 2, bounds.top + bounds.height / 2],
              [bounds.right + 1.99, bounds.top + bounds.height / 2],
              [bounds.left + bounds.width / 2, bounds.top - 2],
              [bounds.left + bounds.width / 2, bounds.bottom + 1.99],
            ].map(([x, y]) => button.contains(document.elementFromPoint(x!, y!)))
            const label = button.querySelector('span, svg')!.getBoundingClientRect()
            return { left: bounds.left, right: bounds.right, top: bounds.top, width: bounds.width, height: bounds.height, hits, text: button.textContent, labelLeft: label.left, labelRight: label.right }
          })
          return { left, right, buttons }
        })
        expect(measured.buttons).toHaveLength(3)
        for (const button of measured.buttons) {
          expect(button.left).toBeGreaterThanOrEqual(measured.left)
          expect(button.right).toBeLessThanOrEqual(measured.right)
          expect(button.width).toBeCloseTo(measured.right - measured.left, 0)
          expect(button.left - measured.left).toBeCloseTo(measured.right - button.right, 0)
          expect(button.height).toBe(44)
          expect(button.text).not.toBe('')
          expect(button.hits).toEqual([true, true, true, true])
          expect(button.labelLeft).toBeGreaterThan(button.left)
          expect(button.labelRight).toBeLessThan(button.right)
        }
        expect(measured.buttons.map((button) => button.top)).toEqual([...measured.buttons.map((button) => button.top)].sort((a, b) => a - b))
      } finally {
        await page.close()
        vi.useFakeTimers()
      }
    })
  })

  it('shows Orbit in Feliz above the card and offers Share first when files can be shared', async () => {
    shareCard.canShareFiles = true
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')
    await settle()

    const prompt = document.querySelector('[data-prompt-sheet]')!
    expect(prompt).toHaveAttribute('data-orbit-state', 'feliz')
    expect(prompt.querySelector('svg[data-asset="orbit-mascot"][width="96"]')).toHaveAttribute('aria-hidden', 'true')
    expect(sheetSlotButtons('sheet-actions')).toEqual(['milestoneShare.share', 'milestoneShare.download', 'milestoneShare.later'])
    expectStackedSheetActions()
    expect(prompt.querySelector('[data-milestone-card-preview] [data-testid="milestone-share-card"]')).not.toBeNull()
  })

  it('names the sheet by its title and closes it from the close control', async () => {
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')
    await settle()

    expect(screen.getByRole('dialog')).toHaveAccessibleName('milestoneShare.title')
    fireEvent.click(screen.getByRole('button', { name: 'close-overlay' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows a failed share in the slot of the sentence and adds no block', async () => {
    shareCard.hasError = true
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')
    await settle()

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('milestoneShare.shareError')
    expect(alert.closest('[data-prompt-sheet]')).not.toBeNull()
    expect(alert.closest('[data-slot="sheet-actions"]')).toBeNull()
    expect(screen.queryByText('milestoneShare.body')).toBeNull()
  })

  it('gives Later the shared compact press styling and spaces the pills 12 apart', async () => {
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')
    await settle()

    const later = screen.getByRole('button', { name: 'milestoneShare.later' })
    expect(later).toHaveAttribute('data-variant', 'ghost')
    expect(later).toHaveAttribute('data-size', 'sm')
    expect(screen.getByRole('button', { name: 'milestoneShare.download' }).closest('[data-slot="action-row"]')!.getAttribute('style')).toContain('gap: 12px')
  })

  it('stays hidden while a celebration is in flight', async () => {
    useUIStore.getState().enqueueCelebration('streak', { streak: 7 })
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })

    expect(screen.queryByTestId('sheet')).toBeNull()
  })

  it('waits for another sheet to close before offering a milestone', async () => {
    useUIStore.getState().registerOpenOverlay('already-open')
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')
    await settle()
    expect(screen.queryByTestId('sheet')).toBeNull()

    await act(async () => useUIStore.getState().unregisterOpenOverlay('already-open'))
    await settle()
    expect(screen.getByTestId('sheet')).toBeInTheDocument()
  })

  it('stays hidden and clears the arm when the milestone was already prompted', async () => {
    useEngagementPromptStore.setState({ promptedMilestoneKeys: ['share-streak-7'] })
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })

    expect(screen.queryByTestId('sheet')).toBeNull()
    expect(useEngagementPromptStore.getState().armedPrompt).toBeNull()
  })

  it('takes the card off the screen when another account replaces the tab', async () => {
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')
    await settle()
    expect(screen.getByTestId('sheet')).toBeInTheDocument()

    await replaceAccountWith('user-2')

    expect(screen.queryByTestId('sheet')).toBeNull()
  })

  it('does not open under the next account from a timer the previous one armed', async () => {
    render(<MilestoneSharePrompt />)
    await armMilestoneShare('share-streak-7')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200)
    })

    await replaceAccountWith('user-2')
    await settle()

    expect(screen.queryByTestId('sheet')).toBeNull()
  })
})
