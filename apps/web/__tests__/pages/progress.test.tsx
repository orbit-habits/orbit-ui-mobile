import { progressStreakNow, progressStreakStates } from '@orbit/shared/__tests__/progress-streak-fixtures'
import { deriveStreakFreezeState } from '@orbit/shared/utils/gamification-selectors'
import { personalText } from '@/__tests__/support/personal-text'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { act, fireEvent, render as renderTree, screen, waitFor, within } from '@testing-library/react'
import { createRef, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { habitKeys } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import { createApiClientError } from '@orbit/shared'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { contrastOnSurface, controlContrast } from '@orbit/shared/__tests__/contrast'
import { createMockAchievement, createMockGoal } from '@orbit/shared/__tests__/factories'
import { retrospectiveResponseSchema } from '@orbit/shared/types/gamification'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createTranslator, type NamespaceKeys, type NestedKeyOf } from 'next-intl'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'
import { ShellWide } from '@/components/shell/shell-wide'
import { ShellHeaderHostContext } from '@/components/shell/shell-header'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

const mocks = vi.hoisted(() => ({
  create: { mutateAsync: vi.fn().mockResolvedValue({ id: 'goal-created' }), isPending: false },
  router: { push: vi.fn(), replace: vi.fn() },
  retrospectiveHook: vi.fn(),
  gamificationEnabled: vi.fn(),
  useRealRepair: false,
  repairRequest: vi.fn(),
  repair: { mutate: vi.fn(), isPending: false, isError: false, error: null as unknown },
  reorder: { mutate: vi.fn(), isPending: false, isError: false },
  updateStatus: { mutate: vi.fn(), isPending: false },
  account: {
    profile: { timeZone: 'America/Sao_Paulo', canViewGamification: true, hasProAccess: true, currentStreak: 4, longestStreak: 9, totalXp: 150 },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  },
  goals: {
    data: { allGoals: [] as Record<string, unknown>[] },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  },
  gamification: {
    profile: {
      totalXp: 150,
      level: 2,
      levelTitle: 'Explorer',
      xpForCurrentLevel: 100,
      xpForNextLevel: 200,
      xpToNextLevel: 50,
      achievementsEarned: 0,
      achievementsTotal: 0,
      achievements: [] as Record<string, unknown>[],
      userAchievements: [],
      currentStreak: 4,
      longestStreak: 9,
      lastActiveDate: null,
      isPro: true,
      achievementsLocked: false,
      nextReward: {
        nextLevel: 3,
        nextLevelTitle: 'Navigator',
        xpToNextLevel: 50,
        proTeaser: null,
      },
    },
    xpProgress: 50,
    isLoading: false,
    isError: false,
    error: { status: 500, data: { error: 'Server error', errorCode: 'INTERNAL_SERVER_ERROR' } },
    refetch: vi.fn(),
  },
  retrospective: {
    data: {
      period: 'month',
      metrics: {
        completionRate: 75,
        totalCompletions: 18,
        totalScheduled: 24,
        activeDays: 12,
        periodDays: 30,
        currentStreak: 4,
        bestStreak: 9,
        badHabitSlips: 0,
        weeklyConsistency: [10, 20, 30, 80, 50, 60, 70],
        topHabits: [{ name: 'Read', emoji: null as string | null, completionRate: 90, completedCount: 9, scheduledCount: 10, isOneTime: false, habitId: undefined as string | null | undefined }],
        needsAttention: [],
      },
      narrative: { highlights: '', missed: '', trends: '', suggestion: '' },
      fromCache: false,
    },
    isLoading: false,
    isError: false,
    error: null as { status?: number; data: { errorCode: string } } | null,
    refetch: vi.fn(),
  },
  freeze: {
    streakInfo: {
      currentStreak: 4,
      longestStreak: 9,
      lastActiveDate: null as string | null,
      firstEligibleDate: undefined as string | null | undefined,
      freezesUsedThisMonth: 1,
      freezesAvailable: 2,
      maxFreezesPerMonth: 3,
      isFrozenToday: false,
      recentFreezeDates: [] as string[],
      streakFreezesAccumulated: 2,
      maxStreakFreezesAccumulated: 3,
      daysUntilNextFreeze: 3,
      freezesAvailableToUse: 2,
      canEarnMore: true,
      isRepairAvailable: false,
      repairDate: null as string | null,
      repairableGapDates: undefined as string[] | undefined,
      lastFreezeCoveredDate: null as string | null,
      freezeBankRemaining: null as number | null,
    },
    streakQuery: { isError: false, refetch: vi.fn() },
    isFrozenToday: false,
    freezesAvailable: 2,
    streakFreezesAccumulated: 2,
    maxStreakFreezesAccumulated: 3,
    freezesUsedThisMonth: 1,
    maxFreezesPerMonth: 3,
    daysUntilNextFreeze: 3,
  },
  streakSnapshotZones: null as Set<string> | null,
  isDesktop: false,
  usePortugueseCatalog: false,
  useEnglishCatalog: false,
}))

vi.mock('@/hooks/use-color-scheme', () => ({ useColorScheme: () => ({ currentTheme: 'dark', toggleTheme: vi.fn() }) }))
vi.mock('next-intl', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next-intl')>()),
  useLocale: () => mocks.usePortugueseCatalog ? 'pt-BR' : 'en',
  useTranslations: (namespace?: NamespaceKeys<typeof en, NestedKeyOf<typeof en>>) => mocks.usePortugueseCatalog
    ? createTranslator({ locale: 'pt-BR', messages: ptBR, namespace })
    : mocks.useEnglishCatalog ? createTranslator({ locale: 'en', messages: en, namespace }) : (key: string, values?: Record<string, unknown>) =>
      values ? `${key}:${JSON.stringify(values)}` : key,
}))
vi.mock('next/navigation', () => ({ useRouter: () => mocks.router, usePathname: () => '/progress' }))
vi.mock('@/hooks/use-notification-inbox', () => ({ useNotificationInbox: () => ({ visibleUnreadCount: 0 }) }))
vi.mock('@/hooks/use-flag', () => ({ useFlag: () => false }))
vi.mock('@/components/goals/goal-detail-drawer', () => ({ GoalDetailDrawer: ({ goalId, inline, onOpenChange }: { goalId: string; inline?: boolean; onOpenChange: (open: boolean) => void }) => <div role={inline ? 'region' : 'dialog'} aria-label="goal-detail">{goalId}<button onClick={() => onOpenChange(false)}>Back to goals</button></div> }))
vi.mock('@/components/ui/pro-badge', () => ({ ProBadge: () => <span>PRO</span> }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => mocks.account }))
vi.mock('@/hooks/use-goals', () => ({
  useCreateGoal: () => mocks.create,
  useGoals: () => mocks.goals,
  useReorderGoals: () => mocks.reorder,
  useUpdateGoalStatus: () => mocks.updateStatus,
}))
vi.mock('@/lib/actions/gamification', () => ({ repairStreakGap: (...args: unknown[]) => mocks.repairRequest(...args) }))
vi.mock('@/hooks/use-gamification', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/use-gamification')>()
  return {
    useGamificationProfile: (enabled?: boolean) => {
      mocks.gamificationEnabled(enabled)
      return mocks.gamification
    },
    useRepairStreak: (timeZone: string | null) => mocks.useRealRepair ? actual.useRepairStreak(timeZone) : mocks.repair,
    useStreakFreeze: (profile: { streakFreezesAvailable?: number }, timeZone: unknown, enabled = true) => {
      if (!enabled) return { ...mocks.freeze, streakInfo: null, streakFreezesAccumulated: profile.streakFreezesAvailable ?? 0 }
      if (!mocks.streakSnapshotZones || typeof timeZone !== 'string') return mocks.freeze
      if (mocks.streakSnapshotZones.has(timeZone)) return mocks.freeze
      return {
        ...mocks.freeze,
        streakInfo: null,
        isFrozenToday: false,
        streakQuery: { ...mocks.freeze.streakQuery, isError: false },
      }
    },
  }
})
vi.mock('@/hooks/use-retrospective', () => ({
  useProgressRetrospective: () => {
    mocks.retrospectiveHook()
    return mocks.retrospective
  },
}))
vi.mock('@/hooks/use-is-desktop', () => ({
  useIsWideDesktop: () => false, useIsDesktop: () => mocks.isDesktop }))

import ProgressPage from '@/app/(app)/progress/(overview)/page'
import StreakPage from '@/app/(app)/progress/streak/page'
import GoalsPage from '@/app/(app)/progress/goals/page'
import AchievementsPage from '@/app/(app)/progress/achievements/page'
import { ProgressContent } from '@/app/(app)/progress/_components/progress-content'
import { holdAccount, replaceAccountWith } from '@/__tests__/support/account-change'

let pageQueries: QueryClient
const withQueries = ({ children }: { children: ReactNode }) => <QueryClientProvider client={pageQueries}>{children}</QueryClientProvider>
const render = (ui: ReactNode) => renderTree(ui, { wrapper: withQueries })

beforeEach(() => {
  pageQueries = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => Promise.resolve(new URL(input instanceof Request ? input.url : String(input), 'http://localhost').pathname === API.habits.list
    ? Response.json({ items: [], page: 1, pageSize: 200, totalCount: 0, totalPages: 0 })
    : Response.json({ error: 'Not stubbed' }, { status: 404 })))
})
afterEach(() => { pageQueries.clear(); vi.unstubAllGlobals() })

function captureGoalCardRendering(card: HTMLElement) {
  const elements = [card, ...card.querySelectorAll<HTMLElement>('*')]
  return {
    structure: card.outerHTML,
    styles: elements.map((element) => {
      const style = getComputedStyle(element)
      return Object.fromEntries(Array.from(style).sort((left, right) => left.localeCompare(right))
        .map((property) => [property, style.getPropertyValue(property)]))
    }),
  }
}

function getGoalCard(title: string): HTMLElement {
  return screen.getByRole('button', { name: (accessibleName) => accessibleName.includes(title) })
}

function getGoalCards(): HTMLElement[] {
  return screen.getAllByRole('button').filter((button) => button.hasAttribute('data-goal-id'))
}

function getStreakStatus(): HTMLElement {
  return screen.getByTestId('streak-frozen-status')
}

function renderStreakDetails() {
  const view = render(<StreakPage />)
  fireEvent.click(screen.getByRole('button', { name: /^progressScreen\.streak\.freezes/ }))
  return view
}

function getStreakDetailsScope(locked: boolean, catalog: typeof en | typeof ptBR) {
  if (locked) return screen.getByRole('region', { name: catalog.progressScreen.sections.streak })
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${catalog.progressScreen.streak.freezes}`) }))
  return screen.getByRole('dialog', { name: catalog.progressScreen.streak.freezes })
}

async function selectGoalFilter(view: string) {
  fireEvent.pointerDown(screen.getByRole('button', { name: /^progressScreen.goals.filter:/ }), { button: 0, ctrlKey: false })
  await waitForLazyContent()
  fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: `progressScreen.goals.${view}` }))
  if (vi.isFakeTimers()) await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
  await waitFor(() => expect(screen.getByRole('button', { name: `progressScreen.goals.filter: progressScreen.goals.${view}` })).toBeInTheDocument())
}

describe('ProgressContent', () => {
  let queryClient: QueryClient

  beforeEach(() => {
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    queryClient.setQueryData(habitKeys.list({}), [])
  })
  afterEach(() => queryClient.clear())

  it('offers Share progress from the populated period window', () => {
    render(<ProgressContent />)
    expect(screen.getByRole('button', { name: 'shareCard.entry' })).toBeInTheDocument()
  })

  function renderPortugueseGoals() {
    mocks.usePortugueseCatalog = true
    mocks.goals.data.allGoals = [createMockGoal({ title: 'Ler doze livros' })]
    render(<GoalsPage />)
    return getGoalCard('Ler doze livros')
  }

  it('describes the actual goal keyboard shortcut in Portuguese', () => {
    const card = renderPortugueseGoals()
    const instructions = document.getElementById(card.getAttribute('aria-describedby')!)
    expect(instructions).toHaveTextContent('Alt')
    expect(instructions).toHaveTextContent('seta para cima ou para baixo')
    expect(instructions).not.toHaveTextContent('space bar')
  })

  it('localizes the sortable goal role in Portuguese', () => {
    const card = renderPortugueseGoals()
    expect(card).toHaveAttribute('aria-roledescription', 'item reordenável')
  })

  it('names the goal in Portuguese pointer drag start and end announcements', async () => {
    const card = renderPortugueseGoals()
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 80))
    fireEvent.mouseDown(card, { clientX: 0, clientY: 0, button: 0 })
    fireEvent.mouseMove(document, { clientX: 6, clientY: 0 })
    const live = document.querySelector('[id^="DndLiveRegion"]')!
    await waitFor(() => expect(live).toHaveTextContent('Ler doze livros selecionado para mover.'))
    fireEvent.mouseUp(document)
    await waitFor(() => expect(live).toHaveTextContent('Ler doze livros solto'))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })
  })

  it.each(['en', 'pt-BR'])('announces a pointer return and unchanged drop in %s after an owner render', async (language) => {
    mocks.usePortugueseCatalog = language === 'pt-BR'
    mocks.useEnglishCatalog = language === 'en'
    const first = createMockGoal({ id: 'first', title: 'Ler doze livros', position: 0 })
    const second = createMockGoal({ id: 'second', title: 'Caminhar', position: 1 })
    mocks.goals.data.allGoals = [first, second]
    const { rerender } = render(<GoalsPage />)
    const card = getGoalCard(first.title)
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 80))
    vi.spyOn(getGoalCard(second.title), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 200, 80))
    const live = document.querySelector('[id^="DndLiveRegion"]')!
    fireEvent.mouseDown(card, { clientX: 0, clientY: 0, button: 0 })
    fireEvent.mouseMove(document, { clientX: 6, clientY: 0 })
    await waitFor(() => expect(live).toHaveTextContent(language === 'pt-BR' ? `${first.title} selecionado para mover.` : `${first.title} picked up to move.`))
    fireEvent.mouseMove(document, { clientX: 6, clientY: 100 })
    const previous = language === 'pt-BR' ? `${first.title} movido sobre ${second.title}.` : `${first.title} moved over ${second.title}.`
    await waitFor(() => expect(live).toHaveTextContent(previous))
    mocks.goals.data = { allGoals: [first, second] }
    rerender(<GoalsPage />)
    fireEvent.mouseMove(document, { clientX: 6, clientY: 0 })
    await waitFor(() => expect(live).toHaveTextContent(language === 'pt-BR' ? `${first.title} voltou para a posição inicial.` : `${first.title} is back in its starting position.`))
    expect(live).not.toHaveTextContent(previous)
    fireEvent.mouseUp(document)
    await waitFor(() => expect(live).toHaveTextContent(language === 'pt-BR' ? `${first.title} solto na posição inicial.` : `${first.title} dropped in its starting position.`))
    expect(mocks.reorder.mutate).not.toHaveBeenCalled()
    expect(getGoalCards()).toEqual([card, getGoalCard(second.title)])
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })
  })

  let textStyles: string
  let stylesheet: string
  let browser: Browser
  let browserLaunch: BrowserLaunch | undefined

  registerChromeLaunchHook(beforeAll, async (launch) => {
    browserLaunch = launch
    browser = await launch
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each([412, 840, 1352])('measures the padding contract across Progresso routes at %ipx', async (width) => {
    mocks.goals.data.allGoals = [createMockGoal()]
    mocks.gamification.profile.achievements = [createMockAchievement({ id: 'first_orbit' })]
    const page = await browser.newPage({ viewport: { width, height: 2400 } })
    try {
      for (const destination of ['overview', 'streak', 'goals', 'achievements'] as const) {
        const { container, unmount } = render(<ProgressContent screen={destination} />)
        await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
        const column = page.locator(`[data-progress-screen="${destination}"]`).last()
        const measured = await column.evaluate((element) => {
          const content = element.querySelector(':scope > [data-progress-layer]') ? element.firstElementChild! : element
          const body = content.lastElementChild!
          const bounds = element.getBoundingClientRect()
          const section = body.querySelector('section')!
          return { gutter: section.getBoundingClientRect().left - bounds.left,
            sectionGap: Number.parseFloat(getComputedStyle(body).rowGap) }
        })
        expect(measured, destination).toEqual({ gutter: 16, sectionGap: 32 })
        if (destination === 'overview') {
          const window = page.getByRole('region', { name: 'progressScreen.sections.window' })
          expect(await window.evaluate((element) => {
            const children = Array.from(element.children).filter((child) => child.getBoundingClientRect().height > 1)
            return { titleGap: children[1]!.getBoundingClientRect().top - children[0]!.getBoundingClientRect().bottom,
              sectionGap: element.nextElementSibling!.getBoundingClientRect().top - element.getBoundingClientRect().bottom }
          })).toEqual({ titleGap: 12, sectionGap: 32 })
        } else if (destination === 'goals') {
          const card = page.getByRole('button', { name: /Read 12 Books/ }).first()
          expect(await card.evaluate((element) => {
            const style = getComputedStyle(element.querySelector('[data-slot="goal-card-surface"]')!)
            return { inline: Number.parseFloat(style.paddingLeft), block: Number.parseFloat(style.paddingTop) }
          })).toEqual({ inline: 16, block: 16 })
        } else if (destination === 'achievements') {
          const achievements = page.getByRole('region', { name: 'progressScreen.sections.achievements' })
          expect(await achievements.evaluate((element) => ({
            gap: Number.parseFloat(getComputedStyle(element).rowGap),
            sectionGap: element.getBoundingClientRect().top - element.previousElementSibling!.getBoundingClientRect().bottom,
          }))).toEqual({ gap: 16, sectionGap: 32 })
        }
        unmount()
      }
    } finally { await page.close() }
  })

  it.each([320, 360, 384, 412].flatMap((width) => [false, true].map((locked) => ({ width, locked }))))(
    'keeps drawn streak captions on one line at $width with locked=$locked', async ({ width, locked }) => {
      mocks.account.profile.canViewGamification = !locked
      for (const [catalog, expected] of [[en, 'Longest streak'], [ptBR, 'Maior sequência']] as const) {
        mocks.useEnglishCatalog = catalog === en
        mocks.usePortugueseCatalog = catalog === ptBR
        const { unmount } = render(<StreakPage />)
        const page = await browser.newPage({ viewport: { width, height: 1600 } })
        try {
          const streak = getStreakDetailsScope(locked, catalog)
          expect(within(streak).getByText(expected)).toBeInTheDocument()
          expect(streak.querySelector('[data-component="freeze-bank"]') !== null).toBe(!locked)
          await page.setContent(`<style>${stylesheet}</style>${streak.outerHTML}`)
          await loadAppFonts(page)
          const figures = page.locator('[data-component="freeze-bank"], section')
            .locator('[data-state="default"] > span')
          const geometry = await figures.evaluateAll((elements) => elements.map((element) => {
            const range = document.createRange()
            range.selectNodeContents(element)
            const text = range.getBoundingClientRect()
            const tile = element.parentElement!.getBoundingClientRect()
            const style = getComputedStyle(element)
            return { text: element.textContent, lines: range.getClientRects().length,
              width: text.width, available: tile.width - 32,
              clipped: style.overflow === 'hidden' || style.textOverflow === 'ellipsis',
              inside: text.left >= tile.left + 16 - 0.5 && text.right <= tile.right - 16 + 0.5 }
          }))
          expect(geometry).toHaveLength(4)
          for (const figure of geometry) {
            expect(figure.lines, figure.text!).toBe(1)
            expect(figure.clipped, figure.text!).toBe(false)
            expect(figure.inside, figure.text!).toBe(true)
            expect(figure.width, figure.text!).toBeLessThanOrEqual(figure.available + 0.5)
          }
          if (!locked) {
            const caption = page.getByText(catalog.progressScreen.streak.next, { exact: true })
            for (const scale of [1, 1.3, 2]) {
              await page.evaluate((scale) => { document.documentElement.style.zoom = String(scale) }, scale)
              const bounds = await caption.evaluate((element) => {
                const range = document.createRange()
                range.selectNodeContents(element)
                const style = getComputedStyle(element)
                return { lines: new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size,
                  clipped: element.scrollHeight > element.clientHeight || element.scrollWidth > element.clientWidth,
                  overflow: style.overflow, textOverflow: style.textOverflow }
              })
              if (scale <= 1.3) expect(bounds.lines, JSON.stringify({ width, scale, bounds })).toBe(1)
              expect(bounds.clipped, JSON.stringify({ width, scale, locale: catalog.progressScreen.streak.next, bounds })).toBe(false)
              expect(bounds.overflow).not.toBe('hidden')
              expect(bounds.textOverflow).not.toBe('ellipsis')
            }
          }
        } finally {
          await page.close()
          unmount()
          mocks.useEnglishCatalog = false
          mocks.usePortugueseCatalog = false
        }
      }
    },
  )

  it.each([320, 360, 384, 412])('clamps long goal titles to two lines at %ipx and opens their detail', async (width) => {
    for (const catalog of [en, ptBR]) {
      mocks.useEnglishCatalog = catalog === en
      mocks.usePortugueseCatalog = catalog === ptBR
      const titles = ['Ler os livros que escolhi para aprender uma nova habilidade', 'AprenderUmaNovaHabilidade'.repeat(5)]
      mocks.goals.data.allGoals = titles.map((title, index) => createMockGoal({ id: `long-${index}`, title, position: index }))
      const { container, unmount } = render(<GoalsPage />)
      const page = await browser.newPage({ viewport: { width, height: 1600 } })
      try {
        await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
        await loadAppFonts(page)
        const geometry = await page.locator('[data-goal-id]').evaluateAll((cards) => cards.map((card) => {
          const title = card.querySelector('[data-slot="goal-card-surface"] > span')!.firstElementChild! as HTMLElement
          const metadata = title.nextElementSibling! as HTMLElement
          const style = getComputedStyle(title)
          return { height: title.getBoundingClientRect().height, lineHeight: Number.parseFloat(style.lineHeight),
            clamp: style.webkitLineClamp, overflow: style.overflow,
            clipped: title.scrollHeight > title.clientHeight || title.scrollWidth > title.clientWidth,
            overflowWidth: card.scrollWidth > card.clientWidth,
            metadataBelow: metadata.getBoundingClientRect().top >= title.getBoundingClientRect().bottom }
        }))
        expect(geometry).toHaveLength(2)
        for (const [index, title] of geometry.entries()) {
          expect(title.height).toBeCloseTo(title.lineHeight * (index === 0 ? 2 : 1), 0)
          expect(title.clamp).toBe(index === 0 ? '2' : 'none')
          expect(title.overflow).toBe('hidden')
          expect(title.overflowWidth).toBe(false)
          expect(title.metadataBelow).toBe(true)
        }
        const card = screen.getByRole('button', { name: new RegExp(titles[0]!) })
        expect(card.getAttribute('aria-label')).toContain(titles[0])
        fireEvent.click(card)
        expect(screen.getByLabelText('goal-detail')).toHaveTextContent('long-0')
      } finally {
        await page.close()
        unmount()
        mocks.useEnglishCatalog = false
        mocks.usePortugueseCatalog = false
      }
    }
  })

  it.each([1352, 1100, 840, 412].flatMap((width) => [false, true].map((panelOpen) => ({ width, panelOpen }))))(
    'keeps the content gutter at $width with conversation open=$panelOpen', async ({ width, panelOpen }) => {
      const matchMedia = window.matchMedia
      window.matchMedia = query => {
        const result = matchMedia(query)
        return { ...result, matches: query === '(min-width: 1024px)' ? width >= 1024 : result.matches }
      }
      const page = await browser.newPage({ viewport: { width, height: 900 } })
      try {
        const { container } = render(
          <ShellWide astraRow={{ label: 'Orbit', onOpen: () => {} }} items={[]} activeId="progresso" navLabel="Navigation"
            conversation={<button>Conversation</button>}
            conversationOpen={panelOpen} conversationLabel="Conversation">
            <ProgressPage />
          </ShellWide>,
        )
        await act(async () => {})
        await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
        const bounds = await page.evaluate(() => {
          const scroller = document.querySelector<HTMLElement>('[data-shell-scroller]')!
          const column = scroller.getBoundingClientRect()
          const contentRight = column.left + scroller.clientWidth
          const section = document.querySelector('section')!.getBoundingClientRect()
          const goals = document.querySelector('h2:not(.sr-only)')!.getBoundingClientRect()
          const header = document.querySelector('[data-root-notification-header]')?.getBoundingClientRect()
          const bell = document.querySelector('[data-root-notification-header] button[aria-label="notifications.bell"]')?.getBoundingClientRect()
          return { left: section.left - column.left, right: contentRight - section.right, goalsLeft: goals.left - column.left,
            columnWidth: scroller.clientWidth, topInset: section.top - column.top, headerHeight: header?.height ?? 0,
            trailingInset: bell && bell.width > 0 ? contentRight - bell.right : null }
        })
        const gutter = (bounds.columnWidth - Math.min(bounds.columnWidth, 740)) / 2 + 16
        expect(bounds).toEqual({ left: gutter, right: gutter, goalsLeft: gutter, columnWidth: bounds.columnWidth,
          topInset: width < 1024 ? 88 : 16, headerHeight: width < 1024 ? 72 : 0,
          trailingInset: width < 1024 ? gutter : null })
      } finally {
        window.matchMedia = matchMedia
        await page.close()
      }
    },
  )

  it('uses the display family for the streak and every freeze bank numeral', async () => {
    renderStreakDetails()
    await act(async () => {})
    const page = await browser.newPage()
    try {
      await page.setContent(`<style>${stylesheet}:root { --font-space-grotesk: "Space Grotesk"; --font-geist: Geist; }</style>${document.body.innerHTML}`)
      const families = await page.evaluate(() => {
        const streak = document.querySelector('section p')!
        const bank = document.querySelector('[data-component="freeze-bank"]')!
        const card = bank.children[2]!
        const banked = card.querySelector('p')!
        const used = card.querySelectorAll('p')[2]!
        return [streak, banked, banked.querySelector('span')!, used].map((element) => getComputedStyle(element).fontFamily)
      })
      for (const family of families) expect(family).toContain('Space Grotesk')
    } finally {
      await page.close()
    }
  })

  it.each([
    { count: 0, label: 'dias seguidos' },
    { count: 1, label: 'dia seguido' },
    { count: 2, label: 'dias seguidos' },
  ])('renders the Portuguese streak figure at $count through next-intl', ({ count, label }) => {
    mocks.usePortugueseCatalog = true
    mocks.freeze.streakInfo.currentStreak = count
    try {
      render(<StreakPage />)
      const streak = screen.getByRole('region', { name: ptBR.progressScreen.sections.streak })
      expect(within(streak).getByText(label).previousElementSibling).toHaveTextContent(String(count))
      expect(within(streak).queryByText(count === 1 ? 'dias seguidos' : 'dia seguido')).not.toBeInTheDocument()
    } finally {
      mocks.usePortugueseCatalog = false
    }
  })

  it('opens Progresso with its drawn sections and no Wrapped entry', () => {
    render(<ProgressPage />)
    expect(screen.queryByRole('button', { name: 'profile.wrappedTitle' })).not.toBeInTheDocument()
    expect(screen.queryByText('profile.wrappedHint')).not.toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 2 })[0]).toHaveTextContent('progressScreen.sections.window')
  })

  beforeAll(async () => {
    const source = resolve('app/globals.css')
    const compiled = await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })
    stylesheet = compiled.css
    const rules: string[] = []
    compiled.root.walkRules((rule) => {
      if (rule.selector.startsWith('.text-')) {
        rule.walkDecls('color', (declaration) => { rules.push(`${rule.selector} { color: ${declaration.value}; }`) })
      }
    })
    textStyles = rules.join('\n')
  })

  it.each(['dark', 'light'] as const)('keeps goal metadata legible in every card state in %s', (mode) => {
    mocks.goals.data.allGoals = [createMockGoal()]
    render(<GoalsPage />)
    const stylesheet = document.createElement('style')
    stylesheet.textContent = textStyles
    document.head.append(stylesheet)
    try {
      const card = getGoalCard('Read 12 Books')
      const metadata = within(card).getByText((content) => content.startsWith('progressScreen.goals.progress'))
      const renderedColor = getComputedStyle(metadata).color
      const theme = resolveWebThemeVariables('purple', mode)
      const foreground = theme[renderedColor.slice(4, -1) as `--${string}`]!
      const surfaces = {
        default: [theme['--bg']!, theme['--bg-card']!],
        hover: [theme['--bg']!, theme['--bg-hover']!],
        pressed: [theme['--bg']!, theme['--bg-hover']!],
        dragged: [theme['--bg']!, theme['--bg-hover']!],
      }

      for (const [state, layers] of Object.entries(surfaces)) {
        expect(contrastOnSurface(foreground, layers), state).toBeGreaterThanOrEqual(4.5)
      }
    } finally {
      stylesheet.remove()
    }
  })

  it.each(['on_track', 'at_risk', 'behind', 'no_deadline'])('renders one neutral tracking badge for %s and no extra status or deadline', (trackingStatus) => {
    mocks.goals.data.allGoals = [createMockGoal({ trackingStatus, deadline: '2026-08-01' })]
    render(<GoalsPage />)
    const card = getGoalCard('Read 12 Books')
    expect(within(card).queryByText('goals.status.active')).not.toBeInTheDocument()
    expect(card.querySelectorAll('[data-variant="solid"]')).toHaveLength(1)
    expect(within(card).queryByText(/^progressScreen\.goals\.daysOverdue(?::|$)/)).not.toBeInTheDocument()
    expect(within(card).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25')
  })

  it('describes each goal state, progress and reorder position', () => {
    mocks.goals.data.allGoals = [
      createMockGoal({ id: 'active', title: 'Active goal', trackingStatus: 'on_track', position: 0 }),
      createMockGoal({ id: 'completed', title: 'Completed goal', status: 'Completed', currentValue: 8, targetValue: 10, progressPercentage: 80, position: 1 }),
      createMockGoal({ id: 'abandoned', title: 'Abandoned goal', status: 'Abandoned', position: 2 }),
      createMockGoal({ id: 'reached', title: 'Reached goal', currentValue: 10, targetValue: 10, progressPercentage: 100, position: 3 }),
    ]
    render(<GoalsPage />)

    expect(screen.getByRole('button', { name: /Active goal.*goals\.metrics\.onTrack.*current.*3.*position.*1.*total.*4/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Completed goal.*goals\.status\.completed.*current.*8.*position.*2.*total.*4/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Abandoned goal.*goals\.status\.abandoned.*position.*3.*total.*4/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Reached goal.*progressScreen\.goals\.targetReached.*current.*10.*position.*4.*total.*4/ })).toBeInTheDocument()
  })

  it('retargets an already-mounted goal card ring when progress changes', async () => {
    const goal = createMockGoal({ progressPercentage: 25 })
    mocks.goals.data.allGoals = [goal]
    const { rerender } = render(<GoalsPage />)
    const ring = within(getGoalCard(goal.title)).getByRole('progressbar')
    const sweep = ring.querySelector('circle:last-child')
    await waitFor(() => expect(sweep).toHaveClass('transition-[stroke-dashoffset]'))

    mocks.goals.data.allGoals = [{ ...goal, currentValue: 6, progressPercentage: 50 }]
    rerender(<GoalsPage />)

    const updatedRing = within(getGoalCard(goal.title)).getByRole('progressbar')
    expect(updatedRing).toBe(ring)
    expect(updatedRing).toHaveAttribute('aria-valuenow', '50')
    expect(updatedRing.querySelector('circle:last-child')).toBe(sweep)
    expect(sweep).toHaveClass('transition-[stroke-dashoffset]')
  })

  it('filters the same goal list through all four views', async () => {
    mocks.goals.data.allGoals = [
      createMockGoal({ id: 'active', title: 'Active goal', status: 'Active', position: 0 }),
      createMockGoal({ id: 'completed', title: 'Completed goal', status: 'Completed', position: 1 }),
      createMockGoal({ id: 'abandoned', title: 'Abandoned goal', status: 'Abandoned', position: 2 }),
    ]
    render(<GoalsPage />)

    expect(getGoalCards()).toHaveLength(3)
    for (const [view, visible] of [
      ['active', 'Active goal'],
      ['completed', 'Completed goal'],
      ['abandoned', 'Abandoned goal'],
    ] as const) {
      await selectGoalFilter(view)
      expect(getGoalCard(visible)).toBeInTheDocument()
      expect(getGoalCards()).toHaveLength(1)
    }
    await selectGoalFilter('all')
    expect(getGoalCards()).toHaveLength(3)
  })

  it('ignores goal colour, icon and emoji adornments from an oversized response', () => {
    const goal = createMockGoal()
    mocks.goals.data.allGoals = [goal]
    const { rerender } = render(<GoalsPage />)
    const unadorned = captureGoalCardRendering(getGoalCard(goal.title))
    mocks.goals.data.allGoals = [{ ...goal, color: 'blue', emoji: '🎯', icon: 'target' }]
    rerender(<GoalsPage />)
    const oversized = captureGoalCardRendering(getGoalCard(goal.title))

    expect.soft(oversized.structure).toBe(unadorned.structure)
    expect.soft(oversized.styles).toEqual(unadorned.styles)
  })

  it('keeps reached targets active with a done disc and opens detail from the whole card', () => {
    mocks.goals.data.allGoals = [createMockGoal({ progressPercentage: 100, currentValue: 12, trackingStatus: 'no_deadline' })]
    render(<GoalsPage />)
    const card = getGoalCard('Read 12 Books')
    expect(within(card).queryByRole('progressbar')).not.toBeInTheDocument()
    expect(card.querySelector('[data-status="done"]')).toBeInTheDocument()
    expect(within(card).getByText('progressScreen.goals.targetReached')).toBeInTheDocument()
    expect(screen.queryByText('progressScreen.goals.finish')).not.toBeInTheDocument()
    fireEvent.click(card)
    expect(screen.getByLabelText('goal-detail')).toHaveTextContent('goal-1')
    expect(mocks.updateStatus.mutate).not.toHaveBeenCalled()
  })

  it('shows an abandoned outline badge without progress and clears a distinct empty filter', async () => {
    mocks.goals.data.allGoals = [createMockGoal({ status: 'Abandoned', progressPercentage: 100, trackingStatus: 'behind' })]
    render(<GoalsPage />)
    const card = getGoalCard('Read 12 Books')
    expect(card.querySelector('[data-variant="outline"]')).toHaveTextContent('goals.status.abandoned')
    expect(within(card).queryByRole('progressbar')).not.toBeInTheDocument()
    expect(within(card).queryByText((content) => content.startsWith('progressScreen.goals.progress'))).not.toBeInTheDocument()
    await selectGoalFilter('completed')
    expect(screen.getByText('progressScreen.goals.filterEmpty').parentElement).toHaveAttribute('data-goals-empty')
    expect(screen.queryByText('progressScreen.goals.empty')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'progressScreen.goals.clearFilter' }))
    expect(getGoalCard('Read 12 Books')).toBeInTheDocument()
  })

  it.each(['mouse', 'touch'])('activates %s dragging after the threshold and writes only on release', async (pointerType) => {
    vi.useFakeTimers()
    mocks.goals.data.allGoals = [createMockGoal(), createMockGoal({ id: 'goal-2', title: 'Second', position: 1 })]
    render(<GoalsPage />)
    const card = getGoalCard('Read 12 Books')
    const second = getGoalCard('Second')
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 80))
    vi.spyOn(second, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 200, 80))
    const touch = (clientX: number, clientY: number) => ({ touches: [{ identifier: 1, clientX, clientY }], changedTouches: [{ identifier: 1, clientX, clientY }] })
    if (pointerType === 'touch') {
      fireEvent.touchStart(card, touch(0, 0))
      await act(() => vi.advanceTimersByTime(299))
      expect(card).not.toHaveAttribute('data-dragging', 'true')
      fireEvent.touchMove(card, touch(5, 0))
      await act(() => vi.advanceTimersByTime(1))
      fireEvent.touchMove(card, touch(0, 100))
    } else {
      fireEvent.mouseDown(card, { clientX: 0, clientY: 0, button: 0 })
      fireEvent.mouseMove(document, { clientX: 5, clientY: 0 })
      expect(card).not.toHaveAttribute('data-dragging', 'true')
      fireEvent.mouseMove(document, { clientX: 6, clientY: 0 })
      fireEvent.mouseMove(document, { clientX: 0, clientY: 100 })
    }
    expect(card).toHaveAttribute('data-dragging', 'true')
    expect(mocks.reorder.mutate).not.toHaveBeenCalled()
    if (pointerType === 'touch') fireEvent.touchEnd(card, touch(0, 100))
    else fireEvent.mouseUp(document)
    expect(mocks.reorder.mutate).toHaveBeenCalledExactlyOnceWith(
      [{ id: 'goal-2', position: 0 }, { id: 'goal-1', position: 1 }],
    )
    fireEvent.click(card, { detail: 1 })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await act(() => vi.advanceTimersByTime(50))
  })

  it('cancels touch drift, Escape and filtered reorders', async () => {
    vi.useFakeTimers()
    mocks.goals.data.allGoals = [createMockGoal(), createMockGoal({ id: 'goal-2', title: 'Second', position: 1 })]
    render(<GoalsPage />)
    const card = getGoalCard('Read 12 Books')
    fireEvent.touchStart(card, { touches: [{ clientX: 0, clientY: 0 }] })
    fireEvent.touchMove(card, { touches: [{ clientX: 6, clientY: 0 }] })
    await act(() => vi.advanceTimersByTime(300))
    expect(card).not.toHaveAttribute('data-dragging', 'true')
    fireEvent.touchEnd(card)
    expect(mocks.reorder.mutate).not.toHaveBeenCalled()
    fireEvent.mouseDown(card, { clientX: 0, clientY: 0, button: 0 })
    fireEvent.mouseMove(document, { clientX: 0, clientY: 100 })
    expect(card).toHaveAttribute('data-dragging', 'true')
    fireEvent.keyDown(document, { code: 'Escape' })
    expect(mocks.reorder.mutate).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTime(50))
    vi.useRealTimers()
    await selectGoalFilter('active')
    expect(card).not.toHaveAttribute('aria-roledescription')
    fireEvent.mouseDown(card, { clientX: 0, clientY: 0, button: 0 })
    fireEvent.mouseMove(document, { clientX: 0, clientY: 100 })
    fireEvent.mouseUp(document)
    fireEvent.keyDown(card, { altKey: true, key: 'ArrowDown' })
    expect(mocks.reorder.mutate).not.toHaveBeenCalled()
  })

  it('announces keyboard moves, boundaries and preserves errors and filtered state', async () => {
    vi.useFakeTimers()
    mocks.goals.data.allGoals = [createMockGoal({ title: 'Goal one' }), createMockGoal({ id: 'goal-2', title: 'Goal two', position: 1 })]
    render(<GoalsPage />)
    const statuses = screen.getAllByTestId('goal-reorder-status')
    const firstGoal = screen.getByRole('button', { name: /Goal one/ })
    const secondGoal = screen.getByRole('button', { name: /Goal two/ })

    expect(statuses[0]).toBeEmptyDOMElement()
    expect(statuses[1]).toBeEmptyDOMElement()
    fireEvent.keyDown(firstGoal, { altKey: true, key: 'ArrowUp' })
    expect(statuses[0]).toHaveTextContent('progressScreen.goals.reorderBoundary:{"title":"Goal one","position":1,"total":2}')
    expect(statuses[1]).toBeEmptyDOMElement()
    await act(async () => { await Promise.resolve() })
    fireEvent.keyDown(firstGoal, { altKey: true, key: 'ArrowUp' })
    expect(statuses[0]).toBeEmptyDOMElement()
    expect(statuses[1]).toHaveTextContent('progressScreen.goals.reorderBoundary:{"title":"Goal one","position":1,"total":2}')
    fireEvent.keyDown(secondGoal, { altKey: true, key: 'ArrowDown' })
    expect(statuses[0]).toHaveTextContent('progressScreen.goals.reorderBoundary:{"title":"Goal two","position":2,"total":2}')
    expect(statuses[1]).toBeEmptyDOMElement()
    fireEvent.keyDown(secondGoal, { altKey: true, key: 'ArrowUp' })
    const moveUpOptions = mocks.reorder.mutate.mock.calls.at(-1)?.[1] as { onSuccess: () => void }
    act(() => moveUpOptions.onSuccess())
    expect(statuses[0]).toBeEmptyDOMElement()
    expect(statuses[1]).toHaveTextContent('progressScreen.goals.reorderMoved:{"title":"Goal two","position":1,"total":2}')
    fireEvent.keyDown(firstGoal, { altKey: true, key: 'ArrowDown' })
    const moveDownOptions = mocks.reorder.mutate.mock.calls.at(-1)?.[1] as { onSuccess: () => void }
    act(() => moveDownOptions.onSuccess())
    expect(statuses[0]).toHaveTextContent('progressScreen.goals.reorderMoved:{"title":"Goal one","position":2,"total":2}')
    expect(statuses[1]).toBeEmptyDOMElement()
    expect(screen.getAllByTestId('goal-reorder-status')).toEqual(statuses)

    mocks.reorder.isError = true
    vi.useRealTimers()
    await selectGoalFilter('active')
    expect(screen.getByRole('alert')).toHaveTextContent('progressScreen.goals.reorderError')
    expect(screen.getByRole('button', { name: /Goal one/ })).not.toHaveAttribute('aria-keyshortcuts')
    await selectGoalFilter('all')
  })

  it('replays the same boundary without timing between actions', () => {
    mocks.goals.data.allGoals = [createMockGoal({ title: 'Goal one' }), createMockGoal({ id: 'goal-2', title: 'Goal two', position: 1 })]
    render(<GoalsPage />)
    const statuses = screen.getAllByTestId('goal-reorder-status')
    const firstGoal = screen.getByRole('button', { name: /Goal one/ })

    expect(statuses).toHaveLength(2)
    expect(statuses[0]).toBeEmptyDOMElement()
    expect(statuses[1]).toBeEmptyDOMElement()
    fireEvent.keyDown(firstGoal, { altKey: true, key: 'ArrowUp' })
    expect(statuses[0]).toHaveTextContent('progressScreen.goals.reorderBoundary:{"title":"Goal one","position":1,"total":2}')
    expect(statuses[1]).toBeEmptyDOMElement()
    fireEvent.keyDown(firstGoal, { altKey: true, key: 'ArrowUp' })
    expect(statuses[0]).toBeEmptyDOMElement()
    expect(statuses[1]).toHaveTextContent('progressScreen.goals.reorderBoundary:{"title":"Goal one","position":1,"total":2}')
  })

  afterEach(() => { vi.useRealTimers() })
  beforeEach(() => {
    mocks.useRealRepair = false
    mocks.usePortugueseCatalog = false
    mocks.useEnglishCatalog = false
    useChatStore.setState({ draft: '', contextualSuggestion: null })
    useUIStore.getState().setAstraConversationOpen(false)
    mocks.account.profile.timeZone = 'America/Sao_Paulo'
    vi.clearAllMocks()
    for (const query of [mocks.account, mocks.goals, mocks.gamification]) {
      query.isLoading = false
      query.isError = false
    }
    mocks.gamification.error = {
      status: 500,
      data: { error: 'Server error', errorCode: 'INTERNAL_SERVER_ERROR' },
    }
    Object.assign(mocks.account.profile, { currentStreak: 4, longestStreak: 9, totalXp: 150 })
    Object.assign(mocks.gamification.profile, { currentStreak: 4, longestStreak: 9, totalXp: 150, achievementsEarned: 0 })
    mocks.account.profile.canViewGamification = true
    mocks.account.profile.hasProAccess = true
    mocks.goals.data.allGoals = []
    mocks.gamification.profile.achievements = []
    mocks.freeze.isFrozenToday = false
    Object.assign(mocks.freeze.streakInfo, {
      currentStreak: 4,
      recentFreezeDates: [],
      firstEligibleDate: undefined,
      lastActiveDate: null,
      isRepairAvailable: false,
      repairDate: null,
      repairableGapDates: undefined,
      lastFreezeCoveredDate: null,
      freezeBankRemaining: null,
      streakFreezesAccumulated: 2,
      maxStreakFreezesAccumulated: 3,
      daysUntilNextFreeze: 3,
    })
    delete (mocks.freeze.streakInfo as typeof mocks.freeze.streakInfo & { lastFreezeCoveredOrigin?: string | null }).lastFreezeCoveredOrigin
    mocks.freeze.streakQuery.isError = false
    mocks.freeze.freezesAvailable = 2
    mocks.freeze.streakFreezesAccumulated = 2
    mocks.freeze.maxStreakFreezesAccumulated = 3
    mocks.freeze.daysUntilNextFreeze = 3
    mocks.repair.isError = false
    mocks.repair.error = null
    mocks.reorder.isPending = false
    mocks.reorder.isError = false
    mocks.isDesktop = false
    mocks.streakSnapshotZones = null
    mocks.retrospective.isLoading = false
    mocks.retrospective.isError = false
    mocks.retrospective.error = null
    mocks.retrospective.data.metrics.weeklyConsistency = [10, 20, 30, 80, 50, 60, 70]
    mocks.retrospective.data.metrics.topHabits = [{ name: 'Read', emoji: null as string | null, completionRate: 90, completedCount: 9, scheduledCount: 10, isOneTime: false, habitId: undefined }]
  })

  it.each(['goals', 'streak', 'achievements'] as const)('loads and retries only the owning %s detail', (destination) => {
    const query = destination === 'goals' ? mocks.goals : mocks.gamification
    query.isLoading = true
    const view = render(<ProgressContent screen={destination} />)
    expect(screen.getByRole('progressbar', { name: 'progressScreen.loading' })).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByRole('heading', { level: 1, name: `progressScreen.sections.${destination}` })).toBeInTheDocument()
    query.isLoading = false
    query.isError = true
    view.rerender(<ProgressContent screen={destination} />)
    expect(screen.getByRole('alert')).toHaveTextContent('progressScreen.error')
    fireEvent.click(screen.getByRole('button', { name: 'progressScreen.retry' }))
    expect(query.refetch).toHaveBeenCalledTimes(1)
    if (destination === 'goals') expect(mocks.gamification.refetch).not.toHaveBeenCalled()
    else expect(mocks.goals.refetch).not.toHaveBeenCalled()
    query.isError = false
    view.rerender(<ProgressContent screen={destination} />)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it.each(['goals', 'streak', 'achievements'] as const)('keeps a visible back control on %s', (destination) => {
    mocks.router = { ...mocks.router, replace: vi.fn() }
    render(<ProgressContent screen={destination} />)
    fireEvent.click(screen.getByRole('button', { name: 'progressScreen.back' }))
    expect(mocks.router.replace).toHaveBeenCalledWith('/progress')
  })

  it('keeps unrelated detail failures off the overview', () => {
    mocks.goals.isError = true
    mocks.gamification.isError = true
    mocks.account.isError = true
    render(<ProgressPage />)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByText('75%')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'progressScreen.sections.streak' })).toHaveAttribute('href', '/progress/streak')
  })

  it.each([false, true])('renders one orbital empty invitation for Pro access %s', (hasProAccess) => {
    mocks.account.profile.hasProAccess = hasProAccess
    Object.assign(mocks.account.profile, { currentStreak: 0, longestStreak: 0, totalXp: 0 })
    Object.assign(mocks.gamification.profile, { currentStreak: 0, longestStreak: 0, totalXp: 0 })
    const { container } = render(<QueryClientProvider client={queryClient}><GoalsPage /></QueryClientProvider>)
    expect(screen.getByText('progressScreen.goals.empty')).toBeInTheDocument()
    expect(container.querySelectorAll('[data-empty-state] [data-asset="orbit-mascot"]')).toHaveLength(1)
    const action = screen.getByRole('button', { name: 'progressScreen.goals.createAction' })
    expect(action).toHaveAttribute('data-variant', 'primary')
    expect(action).toHaveTextContent('progressScreen.goals.createAction')
    fireEvent.click(action)
    expect(screen.getByRole('dialog', { name: 'goals.create' })).toBeInTheDocument()
    expect(useUIStore.getState().astraConversationOpen).toBe(false)
    expect(screen.queryByRole('region', { name: 'progressScreen.sections.streak' })).not.toBeInTheDocument()
  })

  it.each([false, true])('renders the drawn global goal pill for desktop=%s', (isDesktop) => {
    mocks.isDesktop = isDesktop
    Object.assign(mocks.account.profile, { currentStreak: 0, longestStreak: 0, totalXp: 0 })
    Object.assign(mocks.gamification.profile, { currentStreak: 0, longestStreak: 0, totalXp: 0 })
    render(<GoalsPage />)

    const action = screen.getByRole('button', { name: 'progressScreen.goals.createAction' })
    expect(action).toHaveAttribute('data-variant', isDesktop ? 'secondary' : 'primary')
    expect(action).toHaveTextContent('progressScreen.goals.createAction')
  })

  it('starts a goal request from the in-section goals-empty action', () => {
    render(<QueryClientProvider client={queryClient}><GoalsPage /></QueryClientProvider>)

    const action = screen.getByRole('button', { name: 'progressScreen.goals.createAction' })
    expect(action).toHaveAttribute('data-variant', 'primary')
    const section = screen.getByRole('heading', { name: 'progressScreen.sections.goals' }).closest<HTMLElement>('[data-progress-screen]')!
    expect(section.querySelector('[data-empty-state-mark]')).not.toBeNull()
    expect(section).toHaveTextContent('progressScreen.goals.empty')
    expect(action.closest('[data-empty-state-action]')).not.toBeNull()
    expect(action).toHaveAttribute('data-size', 'sm')
    expect(within(section).queryByRole('link')).not.toBeInTheDocument()
    fireEvent.click(action)
    expect(screen.getByRole('dialog', { name: 'goals.create' })).toBeInTheDocument()
    expect(useUIStore.getState().astraConversationOpen).toBe(false)
  })

  it('keeps an unsent conversation draft when starting a goal', () => {
    useChatStore.getState().setDraft('Unsent note')
    const { rerender } = render(<QueryClientProvider client={queryClient}><GoalsPage /></QueryClientProvider>)

    fireEvent.click(screen.getByRole('button', { name: 'progressScreen.goals.createAction' }))
    expect(useChatStore.getState().draft).toBe('Unsent note')
    expect(useChatStore.getState().contextualSuggestion).toBeNull()
    expect(screen.getByRole('dialog', { name: 'goals.create' })).toBeInTheDocument()
    expect(useUIStore.getState().astraConversationOpen).toBe(false)
    mocks.goals.data.allGoals = [createMockGoal()]
    rerender(<QueryClientProvider client={queryClient}><GoalsPage /></QueryClientProvider>)
    expect(useChatStore.getState().contextualSuggestion).toBeNull()
  })

  it.each(['page empty', 'section empty', 'populated'] as const)('creates a goal from %s and shows it in Metas', async (entry) => {
    if (entry === 'page empty') {
      Object.assign(mocks.account.profile, { currentStreak: 0, longestStreak: 0, totalXp: 0 })
      Object.assign(mocks.gamification.profile, { currentStreak: 0, longestStreak: 0, totalXp: 0 })
    }
    if (entry === 'populated') mocks.goals.data.allGoals = [createMockGoal()]
    mocks.create.mutateAsync.mockImplementationOnce(async () => {
      mocks.goals.data.allGoals = [...mocks.goals.data.allGoals, createMockGoal({ id: 'goal-created', title: 'Walk 100 km' })]
      return { id: 'goal-created' }
    })
    render(<QueryClientProvider client={queryClient}><GoalsPage /></QueryClientProvider>)
    if (entry === 'populated') await selectGoalFilter('completed')
    fireEvent.click(screen.getByRole('button', { name: entry === 'populated' ? 'goals.create' : 'progressScreen.goals.createAction' }))
    fireEvent.change(screen.getByLabelText('goals.form.title'), { target: { value: 'Walk 100 km' } })
    fireEvent.change(screen.getByLabelText('goals.form.targetValueQuestion'), { target: { value: '100' } })
    fireEvent.change(screen.getByLabelText('goals.form.unitQuestion'), { target: { value: 'km' } })
    fireEvent.click(within(screen.getByRole('dialog', { name: 'goals.create' })).getByRole('button', { name: 'goals.create' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'goals.create' })).not.toBeInTheDocument())
    expect(getGoalCard('Walk 100 km')).toBeInTheDocument()
    expect(getGoalCard('Walk 100 km')).toHaveFocus()
    expect(useUIStore.getState().astraConversationOpen).toBe(false)
  })

  it.each([412, 1352])('aligns goal action paint inside equal 48px targets at %ipx', async (width) => {
    mocks.isDesktop = width >= 1024
    mocks.goals.data.allGoals = [createMockGoal()]
    render(<GoalsPage />)
    await act(async () => {})
    const filter = screen.getByRole('button', { name: /^progressScreen.goals.filter:/ })
    const create = screen.getByRole('button', { name: 'goals.create' })
    expect(create).toHaveAttribute('data-variant', 'ghost')
    expect(filter.parentElement).toBe(create.parentElement)
    expect(filter.parentElement).toHaveAttribute('data-slot', 'action-row')
    expect(filter.parentElement).toHaveStyle({ gap: '12px' })
    for (const action of [filter, create]) {
      expect(action).toHaveAttribute('data-size', 'sm')
      expect(action).toHaveStyle({ minHeight: '44px' })
      expect(action.style.height).toBe('')
    }
  })

  it('keeps the Metas filter when goal creation is cancelled', async () => {
    mocks.goals.data.allGoals = [createMockGoal()]
    render(<QueryClientProvider client={queryClient}><GoalsPage /></QueryClientProvider>)
    await selectGoalFilter('completed')
    fireEvent.click(screen.getByRole('button', { name: 'goals.create' }))
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'goals.create' })).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'progressScreen.goals.filter: progressScreen.goals.completed' })).toBeInTheDocument()
  })

  it.each(['streak', 'achievements'] as const)('keeps %s records reachable after a streak reset', (destination) => {
    Object.assign(mocks.account.profile, { currentStreak: 0 })
    Object.assign(mocks.gamification.profile, { currentStreak: 0 })
    render(<ProgressContent screen={destination} />)
    expect(screen.getByRole('heading', { level: 1, name: `progressScreen.sections.${destination}` })).toBeInTheDocument()
    if (destination === 'streak') {
      fireEvent.click(screen.getByRole('button', { name: /^progressScreen\.streak\.freezes/ }))
      expect(screen.getByText('progressScreen.streak.longest')).toBeInTheDocument()
    }
    else expect(screen.getByTestId('progress-xp-summary')).toBeInTheDocument()
    expect(screen.queryByText('progressScreen.goals.empty')).not.toBeInTheDocument()
  })

  it('names the overview region once and retains its three figures', () => {
    render(<ProgressContent />)
    const headings = screen.getAllByRole('heading', { level: 2 })
    expect(headings.map((heading) => heading.textContent)).toEqual(['progressScreen.sections.window'])
    const regions = screen.getAllByRole('region')
    expect(regions).toHaveLength(1)
    expect(regions[0]).toHaveAttribute('aria-labelledby', headings[0]!.id)
    const windowSection = screen.getByRole('region', { name: 'progressScreen.sections.window' })
    const figures = Array.from(windowSection.querySelectorAll('[data-state]')).map((figure) => figure.textContent)
    expect(figures).toEqual([
      '75%progressScreen.window.completionRate',
      '12progressScreen.window.activeDays',
      'dates.daysAbbreviated.thursdayprogressScreen.window.bestWeekday',
    ])
    for (const value of ['75%', '12', 'dates.daysAbbreviated.thursday']) {
      expect(within(windowSection).getByText(value)).toHaveStyle({ fontSize: 22, whiteSpace: 'nowrap' })
    }
  })

  it.each([320, 360, 384, 412])('keeps the owning Progress figures readable at %ipx with large text', async (width) => {
    for (const catalog of [en, ptBR]) {
      for (const habitId of [undefined, 'a08892c2-9a7c-4dc9-b70f-388be528420e']) {
      mocks.usePortugueseCatalog = catalog === ptBR
      mocks.useEnglishCatalog = catalog === en
      mocks.goals.data.allGoals = [createMockGoal()]
      const habitName = 'Read a very long chapter title before the morning conversation '.repeat(5)
      mocks.retrospective.data.metrics.topHabits[0]!.name = habitName
      mocks.retrospective.data.metrics.topHabits[0]!.emoji = '📚'
      mocks.retrospective.data.metrics.topHabits[0]!.habitId = habitId
      const { container, unmount } = render(<ProgressContent />)
      const page = await browser.newPage({ viewport: { width, height: 1600 } })
      try {
        await page.setContent(`<style>${stylesheet}</style><div style="width:${width}px;padding:0 16px">${container.innerHTML}</div>`)
        await loadAppFonts(page)
        await page.evaluate(() => {
          const elements = Array.from(document.querySelectorAll<HTMLElement>('div, span, p, button'))
          const sizes = elements.map((element) => ({ element, size: parseFloat(getComputedStyle(element).fontSize), line: parseFloat(getComputedStyle(element).lineHeight) }))
          for (const { element, size, line } of sizes) { element.style.fontSize = `${size * 2}px`; if (Number.isFinite(line)) element.style.lineHeight = `${line * 2}px` }
        })
        const geometry = await page.locator('[data-state="default"] > span').evaluateAll((elements) => elements.map((element) => {
          const range = document.createRange()
          range.selectNodeContents(element)
          const bounds = range.getBoundingClientRect()
          const tile = element.parentElement!.getBoundingClientRect()
          return { text: element.textContent, lines: range.getClientRects().length, inside: bounds.left >= tile.left && bounds.right <= tile.right }
        }))
        const habit = await page.locator('[data-testid="progress-top-habit"]').evaluate((element) => {
          const content = element.closest('[data-personal-text-action]') ?? element
          const title = content.querySelector('[title]')!
          const style = getComputedStyle(title)
          const bounds = title.getBoundingClientRect()
          return { full: title.textContent, emoji: title.querySelector('[aria-hidden]')?.textContent, lines: bounds.height / parseFloat(style.lineHeight), title: title.getAttribute('title'), width: bounds.width, rowWidth: element.getBoundingClientRect().width, interactive: element.matches('a'), href: element.getAttribute('href'), labelLines: (() => { const range = document.createRange(); const visible = content.querySelector('[data-personal-text-content]') ?? content; range.selectNodeContents(visible.firstElementChild!.firstElementChild!); return range.getClientRects().length })() }
        })
        expect(habit.full).toContain(habitName)
        expect(habit.emoji).toContain('📚')
        expect(habit.title).toBe(habitName)
        expect(habit.lines).toBeLessThanOrEqual(2.1)
        expect(habit.width).toBe(habit.rowWidth - 32)
        expect(habit.interactive).toBe(!!habitId)
        expect(habit.href).toBe(habitId ? `/habits/${habitId}` : null)
        expect(habit.labelLines).toBe(1)
        expect(geometry).toHaveLength(6)
        for (const figure of geometry) { expect(figure.lines, figure.text!).toBe(1); expect(figure.inside, figure.text!).toBe(true) }
      } finally { await page.close(); unmount(); mocks.usePortugueseCatalog = false; mocks.useEnglishCatalog = false }
      }
    }
  })

  it('opens the top habit using the response id when ranked habits share a title', () => {
    const habitId = 'a08892c2-9a7c-4dc9-b70f-388be528420e'
    const topHabit = mocks.retrospective.data.metrics.topHabits[0]!
    const response = retrospectiveResponseSchema.parse({ ...mocks.retrospective.data,
      metrics: { ...mocks.retrospective.data.metrics, topHabits: [
        { ...topHabit, habitId },
        { ...topHabit, habitId: 'c61da295-ea54-409c-84ec-5e0dca97a73f' },
      ] },
    })
    Object.assign(topHabit, response.metrics.topHabits[0])
    render(<ProgressContent />)
    const row = screen.getByRole('link', { name: /Read/ })
    expect(row).toHaveAttribute('href', `/habits/${habitId}`)
    expect(row).toBe(screen.getByTestId('progress-top-habit'))
    expect(within(row).queryByRole('button')).not.toBeInTheDocument()
  })

  it.each([undefined, null])('keeps a top habit without an id static (%s)', (habitId) => {
    mocks.retrospective.data.metrics.topHabits[0]!.habitId = habitId
    render(<ProgressContent />)
    const row = screen.getByTestId('progress-top-habit')
    expect(row).not.toHaveAttribute('href')
    expect(row).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(row)
    expect(row).toHaveAttribute('aria-expanded', 'true')
    expect(mocks.router.push).not.toHaveBeenCalled()
  })

  it('keeps the freeze legend in one sheet and restores focus to its entry', async () => {
    const view = render(<ProgressContent />)
    const windowSection = screen.getByRole('region', { name: 'progressScreen.sections.window' })
    expect(windowSection.querySelectorAll('[data-state="default"]')).toHaveLength(3)
    expect(within(windowSection).getByText('dates.daysAbbreviated.thursday')).toBeInTheDocument()
    const habit = within(windowSection).getByTestId('progress-top-habit')
    expect(habit).toHaveAccessibleName('progressScreen.window.topHabit, Read')
    expect(habit).toHaveAttribute('aria-expanded', 'false')
    view.rerender(<StreakPage />)
    const entry = screen.getByRole('button', { name: /^progressScreen\.streak\.freezes/ })
    entry.focus()
    fireEvent.click(entry)
    const dialog = screen.getByRole('dialog', { name: 'progressScreen.streak.freezes' })
    const legend = within(dialog).getByRole('group', { name: 'progressScreen.streak.legend' })
    expect(legend).toHaveTextContent('progressScreen.streak.active')
    expect(legend).toHaveTextContent('progressScreen.streak.frozen')
    expect(legend).toHaveTextContent('progressScreen.streak.missed')
    expect(within(dialog).queryByRole('button', { name: 'progressScreen.streak.legend' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(entry).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(within(dialog).getByRole('button', { name: 'common.close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(entry).toHaveFocus()
    expect(entry).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('progress-top-habit')).not.toBeInTheDocument()
  })

  it.each(['overview', 'streak', 'achievements'] as const)('keeps the %s Pro boundary in its own screen', async (destination) => {
    mocks.gamification.isError = true
    mocks.gamification.error = { status: 403, data: { error: 'Pro feature', errorCode: 'PAY_GATE' } }
    mocks.retrospective.isError = true
    mocks.retrospective.error = { status: 403, data: { errorCode: 'PAY_GATE' } }
    const { container } = render(<ProgressContent screen={destination} />)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getAllByTestId('progress-locked-card')).toHaveLength(1)
    const card = screen.getByTestId('progress-locked-card')
    expect(within(card).getAllByRole('link')).toHaveLength(1)
    expect(within(card).getByRole('link')).toHaveAttribute('href', '/upgrade?from=%2Fprogress')
    const page = await browser.newPage()
    try {
      await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      expect(await page.getByTestId('progress-locked-card').evaluate((element) =>
        Number.parseFloat(getComputedStyle(element).paddingLeft),
      )).toBe(16)
    } finally { await page.close() }
  })

  it('keeps the Pro window locked when free gamification succeeds but retrospective returns PAY_GATE', () => {
    mocks.account.profile.canViewGamification = true
    mocks.account.profile.hasProAccess = false
    mocks.retrospective.isError = true
    mocks.retrospective.error = {
      status: 403,
      data: { errorCode: 'PAY_GATE' },
    }

    render(<ProgressContent />)

    expect(screen.getByRole('link', { name: 'progressScreen.sections.goals' })).toBeInTheDocument()
    expect(screen.queryByText('progressScreen.achievements.lockedBody')).not.toBeInTheDocument()
    expect(screen.queryByText('progressScreen.streak.lockedBody')).not.toBeInTheDocument()
    expect(screen.getByText('progressScreen.window.lockedBody')).toBeInTheDocument()
    expect(screen.queryByTestId('progress-xp-summary')).not.toBeInTheDocument()
    expect(screen.queryByText('75%')).not.toBeInTheDocument()
    expect(mocks.gamificationEnabled).not.toHaveBeenCalled()
  })

  it('renders a server-authorized window for a free account', () => {
    mocks.account.profile.hasProAccess = false

    render(<ProgressContent />)

    const windowSection = screen.getByRole('region', { name: 'progressScreen.sections.window' })
    expect(within(windowSection).getByText('75%')).toBeInTheDocument()
    expect(within(windowSection).queryByText('progressScreen.window.lockedBody')).not.toBeInTheDocument()
  })

  it('renders a retryable window error when a free retrospective request fails', () => {
    mocks.account.profile.hasProAccess = false
    mocks.retrospective.isError = true
    mocks.retrospective.error = { status: 500, data: { errorCode: 'INTERNAL_SERVER_ERROR' } }

    render(<ProgressContent />)

    const windowSection = screen.getByRole('region', { name: 'progressScreen.sections.window' })
    expect(within(windowSection).getByRole('alert')).toHaveTextContent('progressScreen.error')
    expect(within(windowSection).queryByText('progressScreen.window.lockedBody')).not.toBeInTheDocument()
    fireEvent.click(within(windowSection).getByRole('button', { name: 'progressScreen.retry' }))
    expect(mocks.retrospective.refetch).toHaveBeenCalledTimes(1)
  })

  it('renders empty weekly and habit figures without substituting unrelated totals', () => {
    mocks.retrospective.data.metrics.weeklyConsistency = []
    mocks.retrospective.data.metrics.topHabits = []

    render(<ProgressContent />)

    const windowSection = screen.getByRole('region', { name: 'progressScreen.sections.window' })
    expect(windowSection.querySelectorAll('[data-state="empty"]')).toHaveLength(1)
    expect(within(windowSection).queryByText('18')).not.toBeInTheDocument()
  })

  it('draws the XP row before grouped achievements and distinguishes earned shapes from progress', () => {
    mocks.gamification.profile.achievements = [
      {
        id: 'first_orbit', name: 'First orbit', description: 'Started', category: 'GettingStarted',
        rarity: 'Common', xpReward: 10, iconKey: 'first_orbit', isEarned: true,
        earnedAtUtc: '2026-08-01T00:00:00Z', progressCurrent: null, progressTarget: null,
      },
      {
        id: 'week_warrior', name: 'Week warrior', description: 'Seven days', category: 'GettingStarted',
        rarity: 'Common', xpReward: 20, iconKey: 'week_warrior', isEarned: false,
        earnedAtUtc: null, progressCurrent: 4, progressTarget: 7,
      },
      {
        id: 'dedicated', name: 'Dedicated', description: 'Keep going', category: 'Consistency',
        rarity: 'Rare', xpReward: 30, iconKey: 'dedicated', isEarned: true,
        earnedAtUtc: '2026-08-02T00:00:00Z', progressCurrent: 30, progressTarget: 30,
      },
      {
        id: 'first_friend', name: 'First friend', description: 'Social', category: 'Social',
        rarity: 'Common', xpReward: 10, iconKey: 'first_friend', isEarned: false,
        earnedAtUtc: null, progressCurrent: 0, progressTarget: 1,
      },
    ]

    render(<AchievementsPage />)

    const xpSummary = screen.getByTestId('progress-xp-summary')
    const achievementsHeading = screen.getAllByRole('heading', { level: 2 })[0]!
    expect(xpSummary.compareDocumentPosition(achievementsHeading) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
    expect(within(xpSummary).getAllByRole('progressbar')).toHaveLength(1)
    expect(screen.queryByText(/^progressScreen\.achievements\.next(?::|$)/)).not.toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
      'gamification.categories.GettingStarted',
      'gamification.categories.Consistency',
    ])

    const earned = document.querySelector('[data-achievement-id="first_orbit"]')
    const progressive = document.querySelector('[data-achievement-id="week_warrior"]')
    const completedProgress = document.querySelector('[data-achievement-id="dedicated"]')
    expect(earned).not.toBeNull()
    expect(progressive).not.toBeNull()
    expect(completedProgress).not.toBeNull()
    expect(within(earned as HTMLElement).queryByRole('progressbar')).not.toBeInTheDocument()
    expect(within(progressive as HTMLElement).getByRole('progressbar')).toBeInTheDocument()
    expect(within(completedProgress as HTMLElement).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '30')
    expect(within(completedProgress as HTMLElement).getByRole('progressbar')).toHaveAttribute('data-complete', 'true')
    const earnedMark = within(earned as HTMLElement).getByRole('img', {
      name: 'progressScreen.achievements.earnedState:{"name":"gamification.achievements.first_orbit.name"}',
    })
    const unearnedMark = within(progressive as HTMLElement).getByRole('img', {
      name: 'progressScreen.achievements.unearnedState:{"name":"gamification.achievements.week_warrior.name"}',
    })
    expect(earnedMark).toHaveAttribute('data-state', 'earned')
    expect(earnedMark).toHaveStyle({ background: 'var(--status-done)' })
    expect(earnedMark.style.boxShadow).toBe('')
    expect(unearnedMark).toHaveAttribute('data-state', 'unearned')
    expect(unearnedMark).toHaveStyle({ boxShadow: 'inset 0 0 0 1.5px var(--hairline-strong)' })
    expect(unearnedMark.style.background).toBe('')
    expect(within(earned as HTMLElement).getByText('progressScreen.achievements.earnedLabel')).toBeInTheDocument()
    expect(screen.queryByText('gamification.achievements.first_friend.name')).not.toBeInTheDocument()
  })

  it('renders a weekly two-occurrence gap without an action after the streak restarts today', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    mocks.freeze.streakInfo.currentStreak = 1
    mocks.freeze.streakInfo.longestStreak = 4
    mocks.freeze.streakInfo.lastActiveDate = '2026-09-10'
    renderStreakDetails()

    expect(screen.getByText('progressScreen.streak.gapUnavailable')).toBeInTheDocument()
    expect(screen.queryByText(/^progressScreen\.streak\.repairAction/)).not.toBeInTheDocument()
    expect(mocks.repair.mutate).not.toHaveBeenCalled()
  })

  it('offers the server-confirmed one-day repair as a neutral small button at wide width', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    mocks.isDesktop = true
    mocks.freeze.streakInfo.currentStreak = 0
    mocks.freeze.streakInfo.isRepairAvailable = true
    mocks.freeze.streakInfo.repairDate = '2026-09-09'

    renderStreakDetails()

    const action = screen.getByText(personalText('progressScreen.streak.repairAction:{"dates":"Wednesday, Sep 9"}')).closest('button')
    expect(action).toHaveAttribute('data-variant', 'secondary')
    expect(action).toHaveAttribute('data-size', 'sm')
    fireEvent.click(action!)
    expect(mocks.repair.mutate).not.toHaveBeenCalled()
    expect(screen.getByText(personalText('progressScreen.streak.repairConfirmTitle:{"dates":"Wednesday, Sep 9"}'))).toBeInTheDocument()
    fireEvent.click(screen.getByText('progressScreen.streak.repairConfirmAction'))
    expect(mocks.repair.mutate).toHaveBeenCalledWith(['2026-09-09'])
  })

  it.each(['pending', 'error'] as const)('retains a real repair mutation across details dismissal while %s', async (state) => {
    vi.setSystemTime(new Date(progressStreakNow))
    mocks.useRealRepair = true
    holdAccount('user-1')
    const streak = structuredClone(progressStreakStates.find(({ name }) => name === 'repair available')!.streak)
    Object.assign(mocks.freeze, deriveStreakFreezeState(streak, mocks.account.profile), { streakInfo: streak })
    let rejectRequest!: (error: Error) => void
    mocks.repairRequest.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectRequest = reject }))
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    const view = render(<QueryClientProvider client={client}><StreakPage /></QueryClientProvider>)
    const openDetails = () => fireEvent.click(screen.getByRole('button', { name: /^progressScreen\.streak\.freezes/ }))
    const repairAction = () => screen.getByRole('button', { name: /^progressScreen\.streak\.repairAction/ })
    const dismissDetails = async () => {
      fireEvent.keyDown(screen.getByRole('dialog', { name: 'progressScreen.streak.freezes' }), { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'progressScreen.streak.freezes' })).not.toBeInTheDocument())
    }
    try {
      openDetails()
      fireEvent.click(repairAction())
      fireEvent.click(screen.getByRole('button', { name: 'progressScreen.streak.repairConfirmAction' }))
      await waitFor(() => expect(mocks.repairRequest).toHaveBeenCalledOnce())
      expect(mocks.repairRequest).toHaveBeenCalledWith(['2026-09-09'], expect.anything())
      await waitFor(() => expect(repairAction()).toBeDisabled())
      expect(repairAction()).toHaveAttribute('aria-busy', 'true')
      await dismissDetails()
      if (state === 'pending') {
        openDetails()
        expect(repairAction()).toBeDisabled()
        expect(repairAction()).toHaveAttribute('aria-busy', 'true')
        expect(mocks.repairRequest).toHaveBeenCalledOnce()
        await dismissDetails()
      }
      await act(async () => rejectRequest(createApiClientError(500, null, 'Repair failed')))
      openDetails()
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('progressScreen.streak.repairError'))
      expect(repairAction()).toBeEnabled()
      expect(mocks.repairRequest).toHaveBeenCalledOnce()
    } finally {
      view.unmount()
      client.clear()
    }
  })

  it('keeps goal creation off the streak detail', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    mocks.freeze.streakInfo.currentStreak = 0
    mocks.freeze.streakInfo.isRepairAvailable = true
    mocks.freeze.streakInfo.repairDate = '2026-09-09'
    renderStreakDetails()

    expect(screen.queryByRole('button', { name: 'progressScreen.goals.createAction' })).not.toBeInTheDocument()
    expect(screen.getByText(personalText('progressScreen.streak.repairAction:{"dates":"Wednesday, Sep 9"}')).closest('button')).toHaveAttribute('data-variant', 'primary')
  })

  it('closes the goal detail when another account replaces the tab', async () => {
    vi.stubGlobal('fetch', vi.fn())
    holdAccount('user-1')
    mocks.goals.data.allGoals = [createMockGoal({})]
    render(<GoalsPage />)
    fireEvent.click(getGoalCard('Read 12 Books'))
    expect(screen.getByLabelText('goal-detail')).toHaveTextContent('goal-1')

    await replaceAccountWith('user-2')

    expect(screen.queryByLabelText('goal-detail')).not.toBeInTheDocument()
    vi.unstubAllGlobals()
  })

  it('drops the repair confirmation when another account replaces the tab', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    vi.stubGlobal('fetch', vi.fn())
    holdAccount('user-1')
    mocks.freeze.streakInfo.currentStreak = 0
    mocks.freeze.streakInfo.isRepairAvailable = true
    mocks.freeze.streakInfo.repairDate = '2026-09-09'

    renderStreakDetails()
    fireEvent.click(
      screen.getByText(personalText('progressScreen.streak.repairAction:{"dates":"Wednesday, Sep 9"}')),
    )
    expect(
      screen.getByText(personalText('progressScreen.streak.repairConfirmTitle:{"dates":"Wednesday, Sep 9"}')),
    ).toBeInTheDocument()

    await replaceAccountWith('user-2')

    expect(
      screen.queryByText(personalText('progressScreen.streak.repairConfirmTitle:{"dates":"Wednesday, Sep 9"}')),
    ).not.toBeInTheDocument()
    expect(mocks.repair.mutate).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('shows the date and remaining bank after a freeze spend', () => {
    mocks.freeze.streakInfo.lastFreezeCoveredDate = '2026-09-15'
    mocks.freeze.streakInfo.freezeBankRemaining = 2

    renderStreakDetails()

    expect(screen.getByText(personalText('progressScreen.streak.covered:{"date":"Tuesday, Sep 15","count":2}'))).toBeInTheDocument()
  })

  it('names automatic coverage, then keeps a confirmed manual repair source-neutral', () => {
    mocks.freeze.streakInfo.lastFreezeCoveredDate = '2026-09-15'
    mocks.freeze.streakInfo.freezeBankRemaining = 2
    Object.assign(mocks.freeze.streakInfo, { lastFreezeCoveredOrigin: 'automatic' })
    const view = renderStreakDetails()
    expect(screen.getByText(personalText('progressScreen.streak.automaticCovered:{"date":"Tuesday, Sep 15","count":2}'))).toBeInTheDocument()

    mocks.freeze.streakInfo.currentStreak = 0
    mocks.freeze.streakInfo.isRepairAvailable = true
    mocks.freeze.streakInfo.repairDate = '2026-09-09'
    mocks.repair.mutate.mockImplementationOnce(() => {
      Object.assign(mocks.freeze.streakInfo, {
        lastFreezeCoveredDate: '2026-09-09',
        freezeBankRemaining: 1,
        lastFreezeCoveredOrigin: 'manual',
        isRepairAvailable: false,
      })
    })
    view.rerender(<StreakPage />)
    fireEvent.click(screen.getByText(personalText('progressScreen.streak.repairAction:{"dates":"Wednesday, Sep 9"}')))
    fireEvent.click(screen.getByText('progressScreen.streak.repairConfirmAction'))
    expect(mocks.repair.mutate).toHaveBeenCalledWith(['2026-09-09'])

    view.rerender(<StreakPage />)
    expect(screen.getByText(personalText('progressScreen.streak.covered:{"date":"Wednesday, Sep 9","count":1}'))).toBeInTheDocument()
    expect(screen.queryByText(/progressScreen\.streak\.automaticCovered/)).not.toBeInTheDocument()
  })

  it('makes no automatic claim when a manual repair returns the same lastFreezeCoveredDate', () => {
    mocks.freeze.streakInfo.lastFreezeCoveredDate = '2026-09-09'
    mocks.freeze.streakInfo.freezeBankRemaining = 1
    mocks.freeze.streakInfo.isRepairAvailable = false
    Object.assign(mocks.freeze.streakInfo, { lastFreezeCoveredOrigin: 'manual' })

    renderStreakDetails()

    expect(screen.getByText(personalText('progressScreen.streak.covered:{"date":"Wednesday, Sep 9","count":1}'))).toBeInTheDocument()
    expect(screen.queryByText(/automaticCovered/)).not.toBeInTheDocument()
  })

  it.each([null, 'unknown'])('keeps %s freeze origin source-neutral', (origin) => {
    Object.assign(mocks.freeze.streakInfo, {
      lastFreezeCoveredDate: '2026-09-09',
      freezeBankRemaining: 1,
      lastFreezeCoveredOrigin: origin,
    })

    renderStreakDetails()

    expect(screen.getByText(personalText('progressScreen.streak.covered:{"date":"Wednesday, Sep 9","count":1}'))).toBeInTheDocument()
    expect(screen.queryByText(/automaticCovered/)).not.toBeInTheDocument()
  })

  it('states coverage without claiming who spent the freeze, in both locales', () => {
    for (const locale of [en, ptBR]) {
      const covered = locale.progressScreen.streak.covered
      expect(covered).toBeTypeOf('string')
      expect(covered).not.toMatch(/automatic|automátic|automatica|automaticamente/i)
    }
    expect(en.progressScreen.streak.covered).toBe(
      'A freeze covered {date}. {count, plural, =0 {None remain.} one {One remains.} other {# remain.}}',
    )
    expect(ptBR.progressScreen.streak.covered).toBe(
      'Um congelamento cobriu {date}. {count, plural, =0 {Não resta nenhum.} one {Resta um.} other {Restam #.}}',
    )
  })

  it('names automatic coverage for the covered date in both locales', () => {
    expect(createTranslator({ locale: 'en', messages: en })('progressScreen.streak.automaticCovered', { date: 'Tuesday, Sep 15', count: 2 }))
      .toBe('Orbit automatically covered Tuesday, Sep 15 with a freeze. 2 remain.')
    expect(createTranslator({ locale: 'pt-BR', messages: ptBR })('progressScreen.streak.automaticCovered', { date: 'terça-feira, 15 de set.', count: 2 }))
      .toBe('O Orbit cobriu terça-feira, 15 de set. automaticamente com um congelamento. Restam 2.')
  })

  it('shows the no-freeze gap without an action or blame', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    mocks.freeze.streakInfo.currentStreak = 0
    mocks.freeze.streakInfo.isRepairAvailable = false
    mocks.freeze.streakInfo.repairDate = null
    mocks.freeze.streakInfo.repairableGapDates = ['2026-09-09']
    mocks.freeze.streakInfo.streakFreezesAccumulated = 0
    mocks.freeze.freezesAvailable = 0
    mocks.freeze.streakFreezesAccumulated = 0

    renderStreakDetails()

    expect(screen.getByText('progressScreen.streak.gapBody:{"count":1}')).toBeInTheDocument()
    expect(screen.getByText('progressScreen.streak.repairEmpty')).toBeInTheDocument()
    expect(screen.queryByText('progressScreen.streak.repairAction:{"count":1}')).not.toBeInTheDocument()
  })

  it('shows a partly funded gap without offering an unaffordable repair', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    mocks.freeze.streakInfo.currentStreak = 0
    mocks.freeze.streakInfo.isRepairAvailable = false
    mocks.freeze.streakInfo.repairDate = null
    mocks.freeze.streakInfo.repairableGapDates = ['2026-09-07', '2026-09-08', '2026-09-09']
    mocks.freeze.streakInfo.streakFreezesAccumulated = 2
    mocks.freeze.freezesAvailable = 2
    mocks.freeze.streakFreezesAccumulated = 2

    renderStreakDetails()

    expect(screen.getByText('progressScreen.streak.gapBody:{"count":3}')).toBeInTheDocument()
    expect(screen.getByText('progressScreen.streak.repairPartial:{"needed":3,"banked":2}')).toBeInTheDocument()
    expect(screen.queryByText('progressScreen.streak.repairAction:{"count":3}')).not.toBeInTheDocument()

    expect(createTranslator({ locale: 'en', messages: en })('progressScreen.streak.repairPartial', { needed: 3, banked: 2 }))
      .toBe('The gap is still open. It needs 3 freezes, but only 2 are banked. This repair offer ends today.')
    expect(createTranslator({ locale: 'pt-BR', messages: ptBR })('progressScreen.streak.repairPartial', { needed: 3, banked: 2 }))
      .toBe('A lacuna continua em aberto. Ela precisa de 3 congelamentos, mas só há 2 guardados. Esta oferta de reparo termina hoje.')
  })

  it('shows an unrepairable capped gap without promising another freeze', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    mocks.freeze.streakInfo.currentStreak = 0
    mocks.freeze.streakInfo.isRepairAvailable = false
    mocks.freeze.streakInfo.repairDate = null
    mocks.freeze.streakInfo.repairableGapDates = ['2026-08-31', '2026-09-01', '2026-09-02', '2026-09-03']
    mocks.freeze.streakInfo.streakFreezesAccumulated = 3
    mocks.freeze.freezesAvailable = 3
    mocks.freeze.streakFreezesAccumulated = 3
    mocks.freeze.maxStreakFreezesAccumulated = 3

    renderStreakDetails()

    expect(screen.getByText('progressScreen.streak.repairCapped:{"needed":4,"banked":3}')).toBeInTheDocument()
    expect(screen.queryByText('progressScreen.streak.repairPartial:{"needed":4,"banked":3}')).not.toBeInTheDocument()
    expect(screen.queryByText('progressScreen.streak.repairAction:{"count":4}')).not.toBeInTheDocument()
  })

  it('shows the neutral bank limit and no next-freeze row', () => {
    mocks.freeze.streakInfo.streakFreezesAccumulated = 3
    mocks.freeze.streakFreezesAccumulated = 3

    renderStreakDetails()

    expect(screen.getByText('progressScreen.streak.bankFull:{"count":3}')).toBeInTheDocument()
    expect(screen.queryByText('progressScreen.streak.next')).not.toBeInTheDocument()
    expect(screen.getByRole('dialog').querySelector('a[href="/upgrade"]')).toBeNull()
  })

  it.each([
    [429, 'progressScreen.streak.repairRateLimited'],
    [500, 'progressScreen.streak.repairError'],
  ])('names repair failure status %i honestly', (status, message) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    mocks.freeze.streakInfo.currentStreak = 0
    mocks.freeze.streakInfo.isRepairAvailable = true
    mocks.freeze.streakInfo.repairDate = '2026-09-09'
    mocks.repair.isError = true
    mocks.repair.error = { status }

    renderStreakDetails()

    expect(screen.getByRole('alert')).toHaveTextContent(message)
  })

  it.each(['dark', 'light'] as const)('keeps the gap repair error legible on its well in %s', (mode) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    mocks.freeze.streakInfo.currentStreak = 0
    mocks.freeze.streakInfo.isRepairAvailable = true
    mocks.freeze.streakInfo.repairDate = '2026-09-09'
    mocks.repair.isError = true
    mocks.repair.error = { status: 500 }
    renderStreakDetails()
    const stylesheet = document.createElement('style')
    stylesheet.textContent = textStyles
    document.head.append(stylesheet)
    try {
      const renderedColor = getComputedStyle(screen.getByRole('alert')).color
      const theme = resolveWebThemeVariables('purple', mode)
      const foreground = theme[renderedColor.slice(4, -1) as `--${string}`]!
      expect(contrastOnSurface(foreground, [theme['--bg']!, theme['--bg-well']!])).toBeGreaterThanOrEqual(4.5)
    } finally {
      stylesheet.remove()
    }
  })

  it('does not render a failure after a repair conflict triggers read-back', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    mocks.freeze.streakInfo.currentStreak = 0
    mocks.freeze.streakInfo.lastActiveDate = '2026-09-07'
    mocks.repair.isError = true
    mocks.repair.error = { status: 409 }

    renderStreakDetails()

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('keeps detail entries beside the no-habits invitation', () => {
    mocks.retrospective.isError = true
    mocks.retrospective.error = { data: { errorCode: 'NO_HABITS_FOR_PERIOD' } }
    render(<ProgressContent />)
    expect(screen.getAllByText('progressScreen.window.empty')).toHaveLength(2)
    expect(screen.getByRole('link', { name: 'progressScreen.sections.goals' })).toHaveAttribute('href', '/progress/goals')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the window empty state when an account with progress has no habits in the period', () => {
    const retrospectiveData = mocks.retrospective.data
    mocks.retrospective.data = null as unknown as typeof mocks.retrospective.data
    mocks.retrospective.isError = true
    mocks.retrospective.error = { data: { errorCode: 'NO_HABITS_FOR_PERIOD' } }

    try {
      render(<ProgressContent />)

      expect(screen.getByRole('link', { name: 'progressScreen.sections.streak' })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'progressScreen.sections.goals' })).toBeInTheDocument()
      expect(screen.getAllByText('progressScreen.window.empty')).toHaveLength(2)
      expect(screen.getByRole('link', { name: 'progressScreen.window.emptyAction' })).toHaveAttribute('data-variant', 'primary')
      expect(screen.queryByText('0%')).not.toBeInTheDocument()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(mocks.retrospectiveHook).toHaveBeenCalledTimes(1)
    } finally {
      mocks.retrospective.data = retrospectiveData
    }
  })

  it('invites a person who already has habits with no log in the period to log one', () => {
    const retrospectiveData = mocks.retrospective.data
    mocks.retrospective.data = {
      ...retrospectiveData,
      metrics: { ...retrospectiveData.metrics, completionRate: 0, totalCompletions: 0, activeDays: 0 },
    }
    mocks.retrospective.isError = false
    mocks.retrospective.error = null

    try {
      render(<ProgressContent />)

      expect(screen.getAllByText('progressScreen.window.quiet')).toHaveLength(2)
      expect(screen.getByRole('link', { name: 'progressScreen.window.quietAction' })).toHaveAttribute('href', '/')
      expect(screen.queryByText('progressScreen.window.emptyAction')).not.toBeInTheDocument()
      expect(screen.queryByText('0%')).not.toBeInTheDocument()
    } finally {
      mocks.retrospective.data = retrospectiveData
    }
  })

  it.each([320, 360, 412, 1352].flatMap((width) => (['en', 'pt-BR'] as const).map((locale) => ({ width, locale }))))('keeps the streak bottom fixed for every freeze state at $width in $locale', async ({ width, locale }) => {
    vi.setSystemTime(new Date(progressStreakNow))
    mocks.usePortugueseCatalog = locale === 'pt-BR'
    mocks.useEnglishCatalog = locale === 'en'
    mocks.isDesktop = width >= 1024
    const words = locale === 'en' ? en : ptBR
    const original = { ...mocks.freeze }
    const page = await browser.newPage({ viewport: { width, height: 1200 } })
    try {
      for (const { name, streak } of progressStreakStates) {
        Object.assign(mocks.freeze, deriveStreakFreezeState(null, mocks.account.profile), { streakInfo: null })
        const { rerender, unmount } = render(<StreakPage />)
        await act(async () => { await Promise.resolve() })
        const section = screen.getByRole('region', { name: words.progressScreen.sections.streak })
        const measure = async () => {
          await page.setContent(`<style>${stylesheet}</style><div style="padding:16px;max-width:740px">${section.outerHTML}<h2 id="following">${words.progressScreen.sections.goals}</h2></div>`)
          await loadAppFonts(page)
          return page.locator('[data-progress-streak-summary]').evaluate((summary) => {
            const entry = summary.querySelector('button')!
            const value = entry.querySelector('[data-slot="list-row-value"]')!
            const range = document.createRange()
            range.selectNodeContents(value)
            return {
              followingTop: summary.nextElementSibling!.getBoundingClientRect().top,
              rowHeight: entry.getBoundingClientRect().height,
              valueLines: new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top))).size,
              valueWidth: range.getBoundingClientRect().width,
              fontFamily: getComputedStyle(value).fontFamily,
              fontSize: getComputedStyle(value).fontSize,
              numericStyle: getComputedStyle(value).fontVariantNumeric,
              valueInside: value.getBoundingClientRect().right <= entry.getBoundingClientRect().right,
            }
          })
        }
        expect(section.querySelector('[data-slot="list-row-value"]')).not.toBeNull()
        expect(within(section).getByRole('button', { name: words.progressScreen.streak.freezes })).toBeDisabled()
        const before = await measure()
        Object.assign(mocks.freeze, deriveStreakFreezeState(streak, mocks.account.profile), { streakInfo: streak })
        rerender(<StreakPage />)
        await act(async () => { await Promise.resolve() })
        const entry = within(section).getByRole('button', { name: new RegExp(`^${words.progressScreen.streak.freezes}`) })
        expect(entry).toHaveAccessibleName(createTranslator({ locale, messages: words })('progressScreen.streak.freezesCount', { banked: streak.streakFreezesAccumulated, ceiling: streak.maxStreakFreezesAccumulated }))
        expect(entry).toHaveTextContent(`${streak.streakFreezesAccumulated} / ${streak.maxStreakFreezesAccumulated}`)
        const after = await measure()
        expect.soft(after, name).toEqual(before)
        expect.soft(after.fontFamily, name).toContain('Geist Mono')
        expect.soft(after.fontSize, name).toBe('12px')
        expect.soft(after.numericStyle, name).toBe('tabular-nums')
        expect.soft(after.valueLines, name).toBe(1)
        expect.soft(after.valueInside, name).toBe(true)
        unmount()
      }
    } finally {
      Object.assign(mocks.freeze, original)
      await page.close()
    }
  })

  it.each(['dark', 'light'] as const)('keeps the disabled freeze chevron above the non-text contrast floor in %s', async (mode) => {
    const previous = mocks.freeze.streakInfo
    mocks.freeze.streakInfo = null as unknown as typeof mocks.freeze.streakInfo
    render(<StreakPage />)
    const section = screen.getByRole('region', { name: 'progressScreen.sections.streak' })
    const tokens = resolveWebThemeVariables('purple', mode)
    const variables = Object.entries(tokens).map(([key, value]) => `${key}:${value}`).join(';')
    const page = await browser.newPage()
    try {
      await page.setContent(`<style>${stylesheet}:root{${variables}}</style>${section.outerHTML}`)
      const rendered = await page.locator('[data-progress-streak-summary] button').evaluate((entry) => {
        const icon = entry.querySelector('svg')!
        let opacity = 1
        for (let node: Element | null = icon; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity)
        return { stroke: getComputedStyle(icon).stroke, opacity, icons: entry.querySelectorAll('svg').length }
      })
      expect(rendered.icons).toBe(1)
      expect(controlContrast(rendered.stroke, 'rgba(0,0,0,0)', [tokens['--bg']!], rendered.opacity).graphic).toBeGreaterThanOrEqual(3)
    } finally {
      mocks.freeze.streakInfo = previous
      await page.close()
    }
  })

  it('keeps the loaded freeze count legible during light focus and hover', async () => {
    render(<StreakPage />)
    const section = screen.getByRole('region', { name: 'progressScreen.sections.streak' })
    const tokens = resolveWebThemeVariables('purple', 'light')
    const variables = Object.entries(tokens).map(([key, value]) => `${key}:${value}`).join(';')
    const page = await browser.newPage()
    try {
      await page.setContent(`<style>${stylesheet}:root{${variables}}</style><div class="light">${section.outerHTML}</div>`)
      const entry = page.locator('[data-progress-streak-summary] button')
      for (const action of [() => entry.focus(), () => entry.hover()]) {
        await action()
        const foreground = await entry.locator('[data-slot="list-row-value"]').evaluate((value) => getComputedStyle(value.firstElementChild ?? value).color)
        expect(contrastOnSurface(foreground, [tokens['--bg']!, tokens['--bg-hover']!])).toBeGreaterThanOrEqual(4.5)
      }
    } finally {
      await page.close()
    }
  })

  it('retains the repair count when existing repair labels exceed the compact trailing slot', async () => {
    mocks.usePortugueseCatalog = true
    render(<StreakPage />)
    const section = screen.getByRole('region', { name: ptBR.progressScreen.sections.streak })
    const page = await browser.newPage({ viewport: { width: 320, height: 900 } })
    try {
      await page.setContent(`<style>${stylesheet}</style><div style="padding:16px">${section.outerHTML}</div>`)
      await loadAppFonts(page)
      const widths = await page.locator('[data-slot="list-row-value"]').evaluate((value, labels) => {
        const entry = value.closest('button')!
        const title = entry.querySelector('[data-slot="list-row-title"]')!
        const canvas = document.createElement('canvas')
        const context = canvas.getContext('2d')!
        context.font = getComputedStyle(value).font
        return { available: entry.getBoundingClientRect().width - title.getBoundingClientRect().width - 24 - 24, labels: labels.map((label) => context.measureText(label).width) }
      }, [ptBR.progressScreen.streak.repairConfirmAction, createTranslator({ locale: 'pt-BR', messages: ptBR })('progressScreen.streak.repairAction', { dates: 'quarta-feira, 9 de set.' })])
      for (const labelWidth of widths.labels) expect(labelWidth).toBeGreaterThan(widths.available)
    } finally {
      await page.close()
    }
  })

  it('masks pending streak history until the returned day labels are available', async () => {
    vi.setSystemTime(new Date('2026-09-10T15:00:00Z'))
    const streakInfo = { ...mocks.freeze.streakInfo, lastActiveDate: '2026-09-08', recentFreezeDates: ['2026-09-07'] }
    mocks.freeze.streakInfo = null as unknown as typeof streakInfo
    const { rerender } = render(<StreakPage />)
    const section = screen.getByRole('region', { name: 'progressScreen.sections.streak' })
    const strip = section.querySelector<HTMLElement>('[data-scope="account"]')!
    const mask = strip.parentElement!
    const wrapper = mask.parentElement!
    const dayLabel = /progressScreen\.streak\.(active|frozen|missed|today)$/
    expect.soft(within(section).queryAllByRole('img', { name: dayLabel })).toHaveLength(0)
    expect.soft(wrapper).toHaveAttribute('aria-busy', 'true')
    expect.soft(wrapper).toHaveAttribute('aria-label', 'progressScreen.loading')
    expect.soft(mask).toHaveAttribute('inert')
    expect.soft(mask).toHaveAttribute('aria-hidden', 'true')
    const page = await browser.newPage({ viewport: { width: 412, height: 900 } })
    try {
      await page.setContent(`<style>${stylesheet}</style>${section.outerHTML}`)
      expect.soft(await page.locator('[data-scope="account"]').evaluate((element) => getComputedStyle(element).visibility)).toBe('hidden')
    } finally {
      await page.close()
    }
    expect.soft(wrapper.querySelector('[data-variant="fill"]')).toHaveAttribute('aria-hidden', 'true')
    expect(strip.querySelectorAll('[data-state]')).toHaveLength(14)
    mocks.freeze.streakInfo = streakInfo
    rerender(<StreakPage />)
    expect(wrapper).toHaveAttribute('aria-busy', 'false')
    expect(wrapper).not.toHaveAttribute('aria-label')
    expect(mask).not.toHaveAttribute('inert')
    expect(mask).not.toHaveAttribute('aria-hidden')
    expect(strip).toBeVisible()
    expect(wrapper.querySelector('[data-variant="fill"]')).toBeNull()
    expect(within(strip).getAllByRole('img', { name: dayLabel })).toHaveLength(14)
    for (const state of ['active', 'frozen', 'missed', 'today']) {
      expect(within(strip).getAllByRole('img', { name: new RegExp(`progressScreen\\.streak\\.${state}$`) }).length).toBeGreaterThan(0)
    }
    expect(within(strip).getByRole('img', { name: 'Sep 7, progressScreen.streak.frozen' })).toBeVisible()
    expect(within(strip).getByRole('img', { name: 'Sep 8, progressScreen.streak.active' })).toBeVisible()
  })

  it('shows streak loading and failure without a false upgrade boundary', () => {
    const streakInfo = mocks.freeze.streakInfo
    mocks.freeze.streakInfo = null as unknown as typeof mocks.freeze.streakInfo

    const { rerender } = render(<StreakPage />)
    expect(screen.getAllByLabelText('progressScreen.loading').length).toBeGreaterThan(0)
    const section = screen.getByRole('region', { name: 'progressScreen.sections.streak' })
    expect(section.querySelector('[data-scope="account"]')?.querySelectorAll('[data-state]')).toHaveLength(14)
    expect(within(section).getByText('4')).toBeInTheDocument()
    expect(section.querySelector('[data-component="freeze-bank"]')).toBeNull()
    expect(section).toHaveAttribute('aria-busy', 'true')
    const blockCount = section.children.length
    mocks.freeze.streakInfo = streakInfo
    rerender(<StreakPage />)
    expect(section.children).toHaveLength(blockCount)
    expect(section).toHaveAttribute('aria-busy', 'false')
    mocks.freeze.streakInfo = null as unknown as typeof streakInfo
    expect(screen.queryByText('progressScreen.streak.lockedBody')).not.toBeInTheDocument()

    mocks.freeze.streakQuery.isError = true
    rerender(<StreakPage />)
    expect(screen.getByText('progressScreen.error')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'progressScreen.retry' }))
    expect(mocks.freeze.streakQuery.refetch).toHaveBeenCalledTimes(1)

    mocks.freeze.streakInfo = streakInfo
  })

  it('keeps pre-habit days neutral in the owning streak page on the account date', () => {
    vi.setSystemTime(new Date('2026-09-26T06:00:00Z'))
    mocks.account.profile.timeZone = 'Pacific/Honolulu'
    Object.assign(mocks.freeze.streakInfo, { currentStreak: 1, lastActiveDate: '2026-09-25', firstEligibleDate: '2026-09-24' })
    const { container } = render(<StreakPage />)
    const cells = [...container.querySelectorAll('[data-scope="account"] [data-state]')]
    expect(cells.map(cell => cell.getAttribute('data-state'))).toEqual([...Array(12).fill('not-scheduled'), 'missed', 'active'])
    expect(cells[0]).toHaveAccessibleName(/calendar.dayCell.notScheduled/)
  })

  it('renders fourteen account days and exposes the bank on the owning page', () => {
    const { container } = renderStreakDetails()
    const strip = container.querySelector('[data-scope="account"]')!
    expect(strip.querySelectorAll('[data-state]')).toHaveLength(14)
    expect(strip.querySelector('[data-state="today"]')).toBeInTheDocument()
    expect(screen.getByText('progressScreen.streak.banked')).toBeInTheDocument()
    expect(screen.getByText('streakDisplay.detail.tierTileLabel')).toBeInTheDocument()
  })

  it('lets all fourteen account days share the visible row', () => {
    const { container } = render(<StreakPage />)
    const strip = container.querySelector('[data-scope="account"]')!
    const cells = strip.querySelectorAll('[data-state]')
    expect(cells).toHaveLength(14)
    expect(cells[13]).toHaveAttribute('aria-current', 'date')
    expect(strip).toHaveStyle({ width: '100%', minWidth: '0px', justifyContent: 'space-between', gap: '4px' })
    for (const cell of cells) expect(cell).toHaveStyle({ flexShrink: '1', minWidth: '0px' })
  })

  it.each([false, true])('stages a stable frozen status region when initially frozen is %s', async (initiallyFrozen) => {
    mocks.freeze.isFrozenToday = initiallyFrozen
    mocks.freeze.streakInfo.recentFreezeDates = ['2026-09-07']
    const { rerender } = renderStreakDetails()
    const region = getStreakStatus()
    expect(region).toBeEmptyDOMElement()
    expect(screen.queryByText('progressScreen.streak.frozenToday')).not.toBeInTheDocument()
    mocks.freeze.isFrozenToday = true
    rerender(<StreakPage />)
    await act(async () => { await Promise.resolve() })
    expect(getStreakStatus()).toBe(region)
    expect(region).toHaveTextContent('progressScreen.streak.frozenToday')
    mocks.freeze.isFrozenToday = false
    rerender(<StreakPage />)
    expect(getStreakStatus()).toBe(region)
    expect(region).toBeEmptyDOMElement()
  })

  it.each([
    ['2026-09-09', '2026-09-08'],
    ['2026-09-08', '2026-09-07'],
  ])('labels the exact account day in history %j after timezone changes', async (...dates) => {
    vi.setSystemTime(new Date('2026-09-09T01:00:00Z'))
    mocks.freeze.isFrozenToday = true
    mocks.freeze.streakInfo.recentFreezeDates = dates
    const { rerender } = renderStreakDetails()
    await act(async () => { await Promise.resolve() })
    expect.soft(screen.getByText('progressScreen.streak.protectedToday').parentElement).toHaveTextContent('Sep 8')
    mocks.account.profile.timeZone = 'Pacific/Kiritimati'
    rerender(<StreakPage />)
    if (dates.includes('2026-09-09')) {
      expect(screen.getByText('progressScreen.streak.protectedToday').parentElement).toHaveTextContent('Sep 9')
    } else {
      expect(screen.queryByText('progressScreen.streak.protectedToday')).not.toBeInTheDocument()
    }
    expect(screen.getByText(personalText('Sep 8'))).toBeInTheDocument()
  })

  it('shows frozen today in freeze protection and includes its protected date', async () => {
    vi.setSystemTime(new Date('2026-09-07T12:00:00Z'))
    mocks.freeze.isFrozenToday = true
    mocks.freeze.streakInfo.recentFreezeDates = ['2026-09-07']
    const { container, rerender } = renderStreakDetails()
    await act(async () => { await Promise.resolve() })
    const banner = getStreakStatus()
    expect(banner).toHaveTextContent('progressScreen.streak.frozenToday')
    const strip = container.querySelector('[data-scope="account"]')!
    expect(screen.getByRole('dialog', { name: 'progressScreen.streak.freezes' })).toContainElement(banner)
    expect(strip.lastElementChild).toHaveAttribute('data-state', 'frozen')
    expect(screen.getByText('progressScreen.streak.protectedToday')).toBeInTheDocument()
    mocks.freeze.isFrozenToday = false
    rerender(<StreakPage />)
    expect(screen.queryByText('progressScreen.streak.frozenToday')).not.toBeInTheDocument()
    expect(strip.lastElementChild).toHaveAttribute('data-state', 'today')
  })

  it('stage 5 opens inline detail and restores the filtered list on back', async () => {
    mocks.goals.data.allGoals = [createMockGoal()]
    render(<GoalsPage />)
    await selectGoalFilter('active')
    fireEvent.click(getGoalCard('Read 12 Books'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'progressScreen.sections.streak' })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'goal-detail' })).toHaveTextContent('goal-1')
    fireEvent.click(screen.getByRole('button', { name: 'Back to goals' }))
    expect(screen.getByRole('button', { name: 'progressScreen.goals.filter: progressScreen.goals.active' })).toBeInTheDocument()
    expect(getGoalCard('Read 12 Books')).toBeInTheDocument()
  })

  it('keeps the frozen banner, strip and protected-today marker on one timezone snapshot', async () => {
    vi.setSystemTime(new Date('2026-09-09T01:00:00Z'))
    mocks.freeze.isFrozenToday = true
    mocks.freeze.streakInfo.recentFreezeDates = ['2026-09-08']
    mocks.streakSnapshotZones = new Set(['America/Sao_Paulo'])
    const { container, rerender } = renderStreakDetails()
    await act(async () => { await Promise.resolve() })

    expect(getStreakStatus()).toHaveTextContent('progressScreen.streak.frozenToday')
    expect(container.querySelector('[data-scope="account"]')?.lastElementChild).toHaveAttribute('data-state', 'frozen')
    expect(screen.getByText('progressScreen.streak.protectedToday').parentElement).toHaveTextContent('Sep 8')

    mocks.account.profile.timeZone = 'Pacific/Kiritimati'
    rerender(<StreakPage />)

    expect(screen.queryByText('progressScreen.streak.frozenToday')).not.toBeInTheDocument()
    expect(container.querySelector('[data-scope="account"]')?.lastElementChild).toHaveAttribute('data-state', 'today')
    expect(screen.queryByText('progressScreen.streak.protectedToday')).not.toBeInTheDocument()

    mocks.freeze.isFrozenToday = false
    mocks.freeze.streakInfo.recentFreezeDates = []
    mocks.streakSnapshotZones.add('Pacific/Kiritimati')
    rerender(<StreakPage />)

    expect(screen.queryByText('progressScreen.streak.frozenToday')).not.toBeInTheDocument()
    expect(container.querySelector('[data-scope="account"]')?.lastElementChild).toHaveAttribute('data-state', 'today')
    expect(screen.queryByText('progressScreen.streak.protectedToday')).not.toBeInTheDocument()
  })

  it.each(['goals', 'achievements'] as const)('names the loaded %s detail only once', (destination) => {
    mocks.goals.data.allGoals = [createMockGoal()]
    render(<ProgressContent screen={destination} />)
    expect(screen.getAllByRole('heading', { name: `progressScreen.sections.${destination}` })).toHaveLength(1)
  })

  it('gives the achievements empty state a next action', () => {
    render(<AchievementsPage />)
    expect(screen.getByRole('link', { name: 'progressScreen.achievements.emptyAction' })).toHaveAttribute('href', '/')
  })

  it('returns keyboard focus to the goal card when its detail closes', async () => {
    mocks.goals.data.allGoals = [createMockGoal()]
    render(<GoalsPage />)
    const card = getGoalCard('Read 12 Books')
    card.focus()
    fireEvent.click(card)
    const back = screen.getByRole('button', { name: 'Back to goals' })
    back.focus()
    fireEvent.click(back)
    await waitFor(() => expect(card).toHaveFocus())
  })

  it('removes the hosted goals header while goal detail owns navigation', () => {
    mocks.goals.data.allGoals = [createMockGoal()]
    const host = createRef<HTMLDivElement>()
    render(<ShellHeaderHostContext.Provider value={host}><div ref={host} /><GoalsPage /></ShellHeaderHostContext.Provider>)
    expect(within(host.current!).getByRole('button', { name: 'progressScreen.back' })).toBeVisible()
    fireEvent.click(getGoalCard('Read 12 Books'))
    expect(screen.queryByRole('button', { name: 'progressScreen.back' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back to goals' }))
    expect(within(host.current!).getByRole('button', { name: 'progressScreen.back' })).toBeVisible()
  })

describe('Progress overview hermetic geometry', () => {
  it.each([320, 412, 840, 1352].flatMap((width) => (['en', 'pt-BR'] as const).map((locale) => ({ width, locale }))))(
    'keeps the chart, figures and navigation inside the centred column at $width in $locale', async ({ width, locale }) => {
      mocks.usePortugueseCatalog = locale === 'pt-BR'
      mocks.useEnglishCatalog = locale === 'en'
      const catalog = locale === 'pt-BR' ? ptBR : en
      Object.assign(mocks.retrospective.data.metrics, {
        completionSeries: { granularity: 'day', points: Array.from({ length: 30 }, (_, index) => ({
          startDate: `2026-09-${String(index + 1).padStart(2, '0')}`,
          endDate: `2026-09-${String(index + 1).padStart(2, '0')}`,
          scheduled: index === 0 ? 0 : 4, completed: index < 2 ? 0 : 2,
          completionRate: index === 0 ? null : index === 1 ? 0 : 50,
        })) },
      })
      const { container } = render(<ProgressPage />)
      expect(screen.getAllByTestId('bar-chart')).toHaveLength(1)
      expect(screen.getAllByRole('radio')).toHaveLength(30)
      const page = await browser.newPage({ viewport: { width, height: 1200 } })
      try {
        await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
        await loadAppFonts(page)
        const geometry = await page.locator('[data-progress-screen="overview"]').evaluate((root) => {
          const column = root.getBoundingClientRect()
          return { left: column.left, right: column.right, width: column.width, overflow: document.documentElement.scrollWidth > window.innerWidth,
            figures: root.querySelectorAll('section [data-state="default"]').length,
            statRows: [...root.querySelectorAll('section [data-state="default"]')].map((tile) => tile.getBoundingClientRect().top),
            labels: [...root.querySelectorAll('[data-slot="list-row-title"], [data-slot="list-row-description"]')].map((label) => {
              const range = document.createRange(); range.selectNodeContents(label)
              const text = range.getBoundingClientRect(); const box = label.getBoundingClientRect()
              return { lines: range.getClientRects().length, inside: text.left >= box.left - 1 && text.right <= box.right + 1 }
            }),
            links: [...root.querySelectorAll('a[href^="/progress/"]')].map((entry) => { const box = entry.getBoundingClientRect(); return { left: box.left, right: box.right, height: box.height } }),
          }
        })
        const columns = await page.getByRole('radio').evaluateAll((radios) => radios.map((radio) => {
          const box = radio.getBoundingClientRect()
          const plot = radio.parentElement!.getBoundingClientRect()
          return { left: box.left - plot.left, right: box.right - plot.left, height: box.height, plotWidth: plot.width }
        }))
        for (const [index, column] of columns.entries()) {
          expect(column.height).toBeGreaterThanOrEqual(48)
          expect(column.left).toBeGreaterThanOrEqual(0)
          expect(column.right).toBeLessThanOrEqual(column.plotWidth + 0.1)
          if (index > 0) expect(column.left).toBeCloseTo(columns[index - 1]!.right, 1)
        }
        expect(columns[0]!.left).toBe(0)
        expect(columns.at(-1)!.right).toBeCloseTo(columns[0]!.plotWidth, 1)
        expect(geometry.width).toBe(Math.min(width, 740))
        expect(geometry.left).toBe((width - geometry.width) / 2)
        expect(geometry.overflow).toBe(false)
        expect(geometry.figures).toBe(3)
        expect(new Set(geometry.statRows).size).toBeLessThan(3)
        expect(geometry.links).toHaveLength(3)
        for (const link of geometry.links) { expect(link.left).toBeGreaterThanOrEqual(geometry.left); expect(link.right).toBeLessThanOrEqual(geometry.right); expect(link.height).toBeGreaterThanOrEqual(48) }
        for (const label of geometry.labels) { expect(label.lines).toBe(1); expect(label.inside).toBe(true) }
        expect(await page.getByRole('link', { name: new RegExp(catalog.progressScreen.sections.achievements) }).count()).toBe(1)
      } finally { await page.close(); Object.assign(mocks.retrospective.data.metrics, { completionSeries: undefined }); mocks.usePortugueseCatalog = false; mocks.useEnglishCatalog = false }
    },
  )
})

})

it('places the Progresso bell in scrolling root content and opens Avisos', () => {
  const { container } = render(<ProgressPage />)
  const row = container.querySelector('[data-root-notification-header]')!
  expect(row.parentElement).toHaveClass('flex-col')
  expect(row.parentElement).not.toHaveClass('sticky', 'fixed')
  fireEvent.click(within(row as HTMLElement).getByRole('button', { name: 'notifications.bell' }))
  expect(mocks.router.push).toHaveBeenCalledWith('/notifications')
})


describe('Progress overview navigation', () => {
  it('keeps the overview to its window and one-tap detail entries', () => {
    render(<ProgressPage />)
    for (const screenId of ['streak', 'goals', 'achievements']) {
      expect(screen.getByRole('link', { name: new RegExp(`^progressScreen.sections.${screenId}`) })).toHaveAttribute('href', `/progress/${screenId}`)
      expect(screen.getByRole('link', { name: new RegExp(`^progressScreen.sections.${screenId}`) }).querySelector('[data-icon] svg')).not.toBeNull()
    }
    expect(screen.queryByRole('region', { name: 'progressScreen.sections.streak' })).not.toBeInTheDocument()
    expect(document.querySelector('[data-goal-id]')).toBeNull()
    expect(screen.queryByTestId('progress-xp-summary')).not.toBeInTheDocument()
  })
})
