import { render as renderWithoutClient, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import { TodayPageClient } from '@/app/(app)/today-page-client'

const state = vi.hoisted(() => ({ isError: false }))

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn(), back: vi.fn() }), useSearchParams: () => new URLSearchParams() }))
vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))
vi.mock('@/hooks/use-profile', () => ({
  PreloadedProfileContext: { Provider: ({ children }: { children: React.ReactNode }) => <>{children}</> },
  useProfile: () => ({ profile: undefined, isError: state.isError, refetch: vi.fn() }),
}))
vi.mock('@/app/(app)/use-today-page', () => ({ useTodayPage: () => { throw new Error('Today content must not mount before the profile arrives') } }))

const render = (ui: React.ReactElement) => renderWithoutClient(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>)

beforeEach(() => { state.isError = false })

it('draws the date header skeleton and the habit list skeleton, and no other skeleton, while the profile is pending', () => {
  const view = render(<TodayPageClient initialToday="2026-09-04" initialHabits={null} />)
  const status = screen.getByRole('progressbar', { name: 'common.loading' })
  expect(status).toHaveAttribute('aria-busy', 'true')
  expect(view.container.querySelector('.k-daytop[aria-hidden="true"]')).not.toBeNull()
  expect(Array.from(status.querySelectorAll('.k-load-day')).map((node) => node.getAttribute('data-for'))).toEqual(['phone', 'small', 'tall', 'wide'])
  expect(view.container.querySelectorAll('[data-variant]:not(button)')).toHaveLength(0)
  expect(status.querySelector('[data-habit-id]')).toBeNull()
})

it('announces the pending Today region once, with no other progress bar or busy region inside it', () => {
  render(<TodayPageClient initialToday="2026-09-04" initialHabits={null} />)
  const bar = screen.getByRole('progressbar', { name: 'common.loading' })
  expect(bar).toHaveAttribute('aria-busy', 'true')
  expect(screen.getAllByRole('progressbar')).toHaveLength(1)
  expect(bar.querySelectorAll('[role="progressbar"], [aria-busy="true"]')).toHaveLength(0)
})
