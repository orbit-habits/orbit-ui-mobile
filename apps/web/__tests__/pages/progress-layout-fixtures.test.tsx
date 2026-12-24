import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { createMockAchievement, createMockGoal } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { gamificationProfileFixture } from '../../test-support/hermetic/mock-api/fixtures/gamification'
import {
  matchesProgressGoalsRequest, progressGoalsEmptyGamification, progressGoalsEmptyPage,
  progressGoalsEmptyProfile, progressGoalsEmptyStreak,
} from '../../e2e/layout/progress-goals-empty-fixtures'
import { LAYOUT_ORIGIN } from '../../e2e/support/env'
import { fetchJson } from '@/lib/api-fetch'
import { PreloadedProfileContext } from '@/hooks/use-profile'
import GoalsPage from '@/app/(app)/progress/goals/page'
import AchievementsPage from '@/app/(app)/progress/achievements/page'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { expectLabelsFit, markRequiredLabels } from '../../e2e/layout/label-fit-contract'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/progress' }))
vi.mock('@/lib/api-fetch', () => ({ fetchJson: vi.fn() }))
vi.mock('@/hooks/use-color-scheme', () => ({ useColorScheme: () => ({ syncThemeFromProfile: vi.fn(), detectAndSaveThemeIfNeeded: vi.fn() }) }))
vi.mock('@/hooks/use-notification-inbox', () => ({ useNotificationInbox: () => ({ visibleUnreadCount: 0 }) }))
vi.mock('@/hooks/use-retrospective', () => ({ useProgressRetrospective: () => ({ isLoading: true }) }))
vi.mock('@/components/goals/goal-page-overlay', () => ({ GoalPageOverlay: () => null }))

const clients: QueryClient[] = []
afterEach(() => { for (const client of clients.splice(0)) client.clear() })

function renderLayoutProgress(locale: 'en' | 'pt-BR', fullyEmpty = false, destination: 'goals' | 'achievements' = 'goals', achievementCount = 0) {
  const withAchievements = achievementCount > 0
  const profile = { ...progressGoalsEmptyProfile, language: locale,
    ...(fullyEmpty ? { currentStreak: 0, longestStreak: 0, totalXp: 0 } : {}) }
  const gamification = withAchievements ? {
    ...progressGoalsEmptyGamification,
    achievements: ['first_orbit', 'liftoff', 'mission_control'].slice(0, achievementCount).map((id, index) => createMockAchievement({ id, isEarned: index === 0 })),
    achievementsEarned: 1,
    achievementsTotal: achievementCount,
  } : fullyEmpty ? gamificationProfileFixture : progressGoalsEmptyGamification
  vi.mocked(fetchJson).mockImplementation(async (path) => {
    if (path === API.profile.get) return profile
    if (path === API.gamification.profile) return gamification
    if (path === API.gamification.streak) return progressGoalsEmptyStreak
    if (matchesProgressGoalsRequest(new URL(path, LAYOUT_ORIGIN))) return withAchievements ? { ...progressGoalsEmptyPage, items: [createMockGoal({ id: 'goal-1' }), createMockGoal({ id: 'goal-2' })], totalCount: 2 } : progressGoalsEmptyPage
    throw new Error(`Unexpected Progress request: ${path}`)
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  clients.push(client)
  document.cookie = `i18n_locale=${locale}`
  const catalog = locale === 'en' ? en : ptBR
  const firstOrbit = catalog.gamification.achievements.first_orbit
  const messages = withAchievements ? { ...catalog, gamification: { ...catalog.gamification, achievements: {
    ...catalog.gamification.achievements,
    first_orbit: { ...firstOrbit, name: Array(4).fill(firstOrbit.name).join(' '), description: Array(4).fill(firstOrbit.description).join(' ') },
  } } } : catalog
  return render(<QueryClientProvider client={client}>
    <PreloadedProfileContext.Provider value={profile}>
      <NextIntlClientProvider locale={locale} messages={messages}>
        {destination === 'goals' ? <GoalsPage /> : <AchievementsPage />}
      </NextIntlClientProvider>
    </PreloadedProfileContext.Provider>
  </QueryClientProvider>)
}

const sameWords = (text: string) => (name: string) => name.replace(/\s/g, '') === text.replace(/\s/g, '')

describe('Progress layout fixtures through the real page and query hooks', () => {

  it.each(['en', 'pt-BR'] as const)('reaches goal creation through its route and real query hook in %s', async (locale) => {
    const words = locale === 'en' ? en : ptBR
    renderLayoutProgress(locale)
    await screen.findByRole('heading', { name: sameWords(words.progressScreen.goals.empty) })
    expect(screen.getByRole('button', { name: words.progressScreen.goals.createAction })).toBeInTheDocument()
    await waitFor(() => expect(fetchJson).toHaveBeenCalledWith(`${API.goals.list}?pageSize=100`))
    expect(fetchJson).not.toHaveBeenCalledWith(API.gamification.streak, expect.anything())
  })

  it('keeps the invitation to a first goal when both profile producers have no progress', async () => {
    expect(profileFixture.currentStreak).toBe(0)
    expect(gamificationProfileFixture.currentStreak).toBe(0)
    renderLayoutProgress('en', true)
    await screen.findByRole('heading', { name: sameWords(en.progressScreen.goals.empty) })
    expect(screen.getByRole('button', { name: en.progressScreen.goals.createAction })).toBeInTheDocument()
  })

  it('keeps level and XP above the achievements empty invitation', async () => {
    renderLayoutProgress('en', true, 'achievements')
    await screen.findByText(en.progressScreen.achievements.empty)
    expect(screen.getByRole('progressbar', { name: en.progressScreen.achievements.xpProgress })).toBeInTheDocument()
  })

  it.each(['', '?pageSize=100', '?pageSize=100&page=2'])('matches the goals request with suffix %s', (suffix) => {
    expect(matchesProgressGoalsRequest(new URL(`${LAYOUT_ORIGIN}${API.goals.list}${suffix}`))).toBe(true)
    expect(matchesProgressGoalsRequest(new URL(`${LAYOUT_ORIGIN}${API.goals.list}/another${suffix}`))).toBe(false)
    expect(matchesProgressGoalsRequest(new URL(`https://example.com${API.goals.list}${suffix}`))).toBe(false)
  })
})

describe('Progress empty label geometry from the real page', () => {
  let browser: Browser
  let browserLaunch: BrowserLaunch | undefined
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => {
    browserLaunch = launch
    browser = await launch
  })
  beforeAll(async () => {
    const source = resolve('app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

})
