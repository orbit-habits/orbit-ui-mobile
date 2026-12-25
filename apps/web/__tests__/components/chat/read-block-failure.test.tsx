import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { DaySummaryCard } from '@/components/chat/day-summary-card'
import { GoalListCard } from '@/components/chat/goal-list-card'
import { StreakCard } from '@/components/chat/streak-card'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => '/chat', useSearchParams: () => new URLSearchParams() }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it.each([
  ['the goals', API.goals.list, <GoalListCard key="goals" goalList={{ items: [{ id: 'goal-1', title: 'Ler', current: 4, target: 10, unit: 'livros' }] }} />],
  ['the streak', API.gamification.streak, <StreakCard key="streak" streakCard={{ currentStreak: 1, longestStreak: 1, level: 1, totalXp: 10, xpForNextLevel: 100, lastActiveDate: null, isFrozenToday: false, recentFreezeDates: [], recentAchievements: [], surfaceId: 'progress' }} />],
  ['the day', API.habits.list, <DaySummaryCard key="day" daySummary={{ date: '2026-09-26', due: 3, done: 1, completionRate: 33, overdueCount: 2, currentStreak: 4, surfaceId: 'today' }} />],
] as const)('gives the card of %s a retry beside its failure, and the retry reads again', async (_name, path, card) => {
  const reads: string[] = []
  vi.stubGlobal('fetch', (input: string) => {
    if (input.endsWith(API.profile.get)) return Promise.resolve(Response.json(createMockProfile()))
    reads.push(input)
    return Promise.resolve(Response.json({ error: 'An unexpected error occurred.' }, { status: 500 }))
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><NextIntlClientProvider locale="pt-BR" messages={ptBR} timeZone="UTC">{card}</NextIntlClientProvider></QueryClientProvider>)

  expect(await screen.findByRole('alert')).toHaveTextContent(ptBR.chat.liveBlock.error)
  const count = () => reads.filter((read) => read.includes(path)).length
  const before = count()
  fireEvent.click(screen.getByRole('button', { name: ptBR.common.retry }))
  await waitFor(() => expect(count()).toBeGreaterThan(before))
})
